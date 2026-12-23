<?php
// Push notifications through Firebase Cloud Messaging (docs/push.md). The app registers each device's FCM token;
// after a change is saved and published, the game service calls push_notify() with what happened, and this file picks
// who gets which message and sends it with the FCM HTTP v1 API. A push is only a nudge: it carries the room code and
// a short text, never cards, and a failed send never fails the change. PHP 7.4 compatible.
declare(strict_types=1);

const PUSH_LANGS = ['en', 'de', 'es', 'it', 'ru', 'hy'];
const PUSH_MAX_TOKENS = 10;
const PUSH_STALE_DAYS = 60;
// All the sends of one request stop after this many seconds, so a move never waits long for Google.
const PUSH_BUDGET_SECONDS = 2.0;
const PUSH_TIMEOUT_SECONDS = 2;

// The player's switches (Settings, Notifications), in order; only 'turn' is on for a new player.
const PUSH_EVENTS = ['turn', 'round', 'results', 'joined'];

// Message kinds: the switch that allows each, seconds a message is kept for a phone that is off, and how fast it
// should come.
const PUSH_KINDS = [
    'turn' => ['event' => 'turn', 'ttl' => 86400, 'urgency' => 'high'],
    'round_start' => ['event' => 'round', 'ttl' => 3600, 'urgency' => 'normal'],
    'round_won' => ['event' => 'results', 'ttl' => 3600, 'urgency' => 'normal'],
    'round_won_you' => ['event' => 'results', 'ttl' => 3600, 'urgency' => 'normal'],
    'round_over' => ['event' => 'results', 'ttl' => 3600, 'urgency' => 'normal'],
    'match_won' => ['event' => 'results', 'ttl' => 3600, 'urgency' => 'normal'],
    'match_won_you' => ['event' => 'results', 'ttl' => 3600, 'urgency' => 'normal'],
    'joined' => ['event' => 'joined', 'ttl' => 3600, 'urgency' => 'normal'],
];

// players.notify ('turn,results') as switches: ['turn' => true, 'round' => false, …].
function notify_switches(?string $stored): array
{
    $on = array_filter(explode(',', (string) $stored));
    $switches = [];
    foreach (PUSH_EVENTS as $event) {
        $switches[$event] = in_array($event, $on, true);
    }
    return $switches;
}

// The notification title is the room's name; these are the bodies, in the app's words (app/src/core/lang).
const PUSH_TEXTS = [
    'en' => [
        'turn' => 'Your turn', 'round_start' => 'New round', 'round_won' => '{name} wins the round',
        'round_won_you' => 'You win the round', 'round_over' => 'Round over', 'match_won' => '{name} wins the match',
        'match_won_you' => 'You win the match', 'joined' => 'New player: {name}',
    ],
    'de' => [
        'turn' => 'Du bist dran', 'round_start' => 'Neue Runde', 'round_won' => '{name} gewinnt die Runde',
        'round_won_you' => 'Du gewinnst die Runde', 'round_over' => 'Runde vorbei', 'match_won' => '{name} gewinnt die Partie',
        'match_won_you' => 'Du gewinnst die Partie', 'joined' => 'Neu dabei: {name}',
    ],
    'es' => [
        'turn' => 'Tu turno', 'round_start' => 'Nueva ronda', 'round_won' => '{name} gana la ronda',
        'round_won_you' => 'Ganas la ronda', 'round_over' => 'Ronda terminada', 'match_won' => '{name} gana la partida',
        'match_won_you' => 'Ganas la partida', 'joined' => 'Nuevo en la sala: {name}',
    ],
    'it' => [
        'turn' => 'Tocca a te', 'round_start' => 'Nuova mano', 'round_won' => '{name} vince la mano',
        'round_won_you' => 'Vinci la mano', 'round_over' => 'Mano finita', 'match_won' => '{name} vince la partita',
        'match_won_you' => 'Vinci la partita', 'joined' => 'Nuovo giocatore: {name}',
    ],
    'ru' => [
        'turn' => 'Ваш ход', 'round_start' => 'Новый раунд', 'round_won' => '{name} выигрывает раунд',
        'round_won_you' => 'Вы выиграли раунд', 'round_over' => 'Раунд окончен', 'match_won' => '{name} выигрывает матч',
        'match_won_you' => 'Вы выиграли матч', 'joined' => 'Новый игрок: {name}',
    ],
    'hy' => [
        'turn' => 'Քո քայլն է', 'round_start' => 'Նոր ռաունդ', 'round_won' => '{name}-ը հաղթում է ռաունդում',
        'round_won_you' => 'Դու հաղթեցիր ռաունդում', 'round_over' => 'Ռաունդն ավարտվեց',
        'match_won' => '{name}-ը հաղթում է մրցախաղում', 'match_won_you' => 'Դու հաղթեցիր մրցախաղում',
        'joined' => 'Նոր խաղացող՝ {name}',
    ],
];

// ---- Tokens (push-register.php, push-unregister.php) ----

function input_push_token(array $input): string
{
    $token = $input['token'] ?? null;
    if (!is_string($token) || $token === '' || strlen($token) > 255 || preg_match('/^[A-Za-z0-9_:\-]+$/', $token) !== 1) {
        throw new ApiError(400, 'bad_request');
    }
    return $token;
}

// {token, lang}: saves the device's token for the caller, or refreshes it. A token another account registered on the
// same device moves to the caller. More than PUSH_MAX_TOKENS drops the oldest; tokens unseen for 60 days go.
function push_register(string $uid, array $input): array
{
    $token = input_push_token($input);
    $lang = in_array($input['lang'] ?? null, PUSH_LANGS, true) ? $input['lang'] : 'en';
    $now = utc_now();
    if (one('SELECT token FROM push_tokens WHERE token = ?', [$token]) === null) {
        try {
            q('INSERT INTO push_tokens (token, uid, lang, created_at, seen_at) VALUES (?, ?, ?, ?, ?)', [$token, $uid, $lang, $now, $now]);
        } catch (PDOException $e) {
            // Registered by a request at the same moment: the update below takes it.
        }
    }
    q('UPDATE push_tokens SET uid = ?, lang = ?, seen_at = ? WHERE token = ?', [$uid, $lang, $now, $token]);
    $extra = array_slice(rows('SELECT token FROM push_tokens WHERE uid = ? ORDER BY seen_at DESC, created_at DESC', [$uid]), PUSH_MAX_TOKENS);
    foreach ($extra as $row) {
        q('DELETE FROM push_tokens WHERE token = ?', [$row['token']]);
    }
    q('DELETE FROM push_tokens WHERE seen_at < ?', [gmdate('Y-m-d H:i:s', time() - PUSH_STALE_DAYS * 86400)]);
    return ['registered' => true];
}

// {token}: forgets the device (push off, sign-out). Only the caller's own token; anything else is ignored.
function push_unregister(string $uid, array $input): array
{
    q('DELETE FROM push_tokens WHERE token = ? AND uid = ?', [input_push_token($input), $uid]);
    return ['registered' => false];
}

// ---- Sending ----

// Who sends a message: fcm_send when Firebase is configured, nothing otherwise. Tests may set their own sender.
// A sender gets (token, message data) and returns 'sent', 'gone' (the token is dead: it is deleted) or 'failed'.
function push_sender(?callable $sender = null, bool $reset = false): ?callable
{
    static $current = null;
    if ($sender !== null || $reset) {
        $current = $sender;
    }
    if ($current !== null) {
        return $current;
    }
    return firebase_settings() !== null ? 'fcm_send' : null;
}

// What happened in a room, from the game service: [kind, recipients (uids), {name?}] for each event. Each player
// gets at most one message per change: the first event that names them and that their switches allow, so the game
// service lists the most important first. $actor (who made the change) never gets one.
function push_notify(int $roomId, ?string $actor, array $events): void
{
    $sender = push_sender();
    if ($sender === null || !$events) {
        return;
    }
    try {
        $room = one('SELECT code, name FROM rooms WHERE id = ?', [$roomId]);
        $named = [];
        foreach ($events as [, $uids]) {
            foreach ($uids as $uid) {
                if ($uid !== $actor) {
                    $named[$uid] = true;
                }
            }
        }
        if (!$named) {
            return;
        }
        $marks = implode(', ', array_fill(0, count($named), '?'));
        $wants = array_fill_keys(array_keys($named), notify_switches('turn'));
        foreach (rows("SELECT uid, notify FROM players WHERE uid IN ($marks)", array_keys($named)) as $row) {
            $wants[$row['uid']] = notify_switches($row['notify']);
        }
        $messages = [];
        foreach ($events as [$kind, $uids, $args]) {
            foreach ($uids as $uid) {
                if (isset($named[$uid]) && !isset($messages[$uid]) && !empty($wants[$uid][PUSH_KINDS[$kind]['event']])) {
                    $messages[$uid] = [$kind, $args];
                }
            }
        }
        if (!$messages) {
            return;
        }
        $marks = implode(', ', array_fill(0, count($messages), '?'));
        $tokens = rows("SELECT token, uid, lang FROM push_tokens WHERE uid IN ($marks) ORDER BY uid, seen_at DESC", array_keys($messages));
        $start = microtime(true);
        foreach ($tokens as $row) {
            [$kind, $args] = $messages[$row['uid']];
            if (microtime(true) - $start > PUSH_BUDGET_SECONDS) {
                error_log('rungly push: room ' . $room['code'] . ': out of time, some messages not sent');
                return;
            }
            $result = $sender($row['token'], push_message($kind, $row['lang'], $room, $args));
            if ($result === 'gone') {
                q('DELETE FROM push_tokens WHERE token = ?', [$row['token']]);
            }
        }
    } catch (Throwable $e) {
        error_log('rungly push: ' . $e->getMessage());
    }
}

// The message's data (all strings, as FCM wants): the service worker shows it (app/sw-template.js).
function push_message(string $kind, string $lang, array $room, array $args): array
{
    $texts = PUSH_TEXTS[$lang] ?? PUSH_TEXTS['en'];
    $name = push_short((string) ($args['name'] ?? ''));
    return [
        'kind' => $kind,
        'code' => $room['code'],
        'title' => push_short($room['name']),
        'body' => str_replace('{name}', $name, $texts[$kind]),
        'ttl' => (string) PUSH_KINDS[$kind]['ttl'],
    ];
}

function push_short(string $text): string
{
    return preg_match_all('/./us', $text) > 40 ? preg_replace('/^(.{39}).*$/us', '$1', $text) . '…' : $text;
}

// One message to one token through the FCM HTTP v1 API. Web: data only, the service worker decides how it looks; the
// Topic header lets the push service keep only the newest message of a room for a phone that is off. Android app
// (android-offline/, 2026-12-21): Android shows the notification itself (one per room, the tag), with the same data
// for the tap. Each kind of token uses only its own part.
function fcm_send(string $token, array $data): string
{
    $settings = firebase_settings();
    $kind = PUSH_KINDS[$data['kind']];
    $url = 'https://fcm.googleapis.com/v1/projects/' . rawurlencode($settings['project']) . '/messages:send';
    $body = ['message' => ['token' => $token, 'webpush' => [
        'headers' => ['TTL' => (string) $kind['ttl'], 'Urgency' => $kind['urgency'], 'Topic' => 'room-' . $data['code']],
        'data' => $data,
    ], 'android' => [
        'ttl' => $kind['ttl'] . 's',
        'priority' => $kind['urgency'] === 'high' ? 'HIGH' : 'NORMAL',
        'collapse_key' => 'room-' . $data['code'],
        'data' => $data,
        'notification' => ['title' => $data['title'], 'body' => $data['body'], 'tag' => 'room-' . $data['code'], 'channel_id' => 'rungly'],
    ]]];
    try {
        [$status, $answer] = (firebase_transport())('POST', $url,
            ['Content-Type: application/json', 'Authorization: Bearer ' . firebase_access_token()],
            json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), PUSH_TIMEOUT_SECONDS);
    } catch (Throwable $e) {
        error_log('rungly push: ' . $e->getMessage());
        return 'failed';
    }
    if ($status === 200) {
        return 'sent';
    }
    // UNREGISTERED (404), a token that is not an FCM token (400) or one from another project (403): never valid again.
    if ($status === 404 || strpos($answer, 'UNREGISTERED') !== false || strpos($answer, 'SENDER_ID_MISMATCH') !== false
        || ($status === 400 && stripos($answer, 'registration token') !== false)) {
        return 'gone';
    }
    error_log("rungly push: FCM answered $status: " . substr($answer, 0, 200));
    return 'failed';
}
