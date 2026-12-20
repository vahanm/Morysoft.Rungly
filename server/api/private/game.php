<?php
// The game service: what each endpoint does with the database (docs/backend.md). Every change runs in one
// transaction that locks the room row first, so two requests for one room never interleave; the rules come from
// rules.php. After a change, publish_room() writes the live views (live.php) and push_notify() sends the push
// notifications (push.php). PHP 7.4 compatible.
declare(strict_types=1);

use function Rungly\Rules\apply_move;
use function Rungly\Rules\clean_cart;
use function Rungly\Rules\power_points_max;
use const Rungly\Rules\POWER_BUDGET;
use const Rungly\Rules\POWER_POINTS_MIN;
use const Rungly\Rules\POWERS;
use function Rungly\Rules\deal;
use function Rungly\Rules\look;
use function Rungly\Rules\end_round as rules_end_round;
use function Rungly\Rules\match_winner;
use function Rungly\Rules\round_scores;

// Crockford base32 (no I, L, O, U): room codes are easy to read aloud and type.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 12;
const MODES = ['classic', 'powerful'];
// Moves that end a turn (rules.php TURN_ENDS), as SQL.
const TURN_TYPES_SQL = "('swap', 'discard', 'shift', 'pile', 'take')";
// What everyone sees during a round; all off unless the room's organizer turns them on (2026-12-16).
const SETTINGS = [
    'show_deck' => false,
    'show_drawn' => false,
    'show_discards' => false,
    'show_racks' => false,
    'show_scores' => false,
];

// A deleted account's uid is replaced in the history by this prefix and a random id (delete_account).
const DELETED_PREFIX = 'deleted-';

// ---- Database helpers ----

function q(string $sql, array $args = []): PDOStatement
{
    $statement = db()->prepare($sql);
    $statement->execute($args);
    return $statement;
}

function one(string $sql, array $args = []): ?array
{
    $row = q($sql, $args)->fetch();
    return $row === false ? null : $row;
}

function rows(string $sql, array $args = []): array
{
    return q($sql, $args)->fetchAll();
}

function transaction(callable $work)
{
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $result = $work();
        $pdo->commit();
        return $result;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

// Row lock for the rest of the transaction (MariaDB); SQLite locks the whole file on the first write anyway.
function for_update(): string
{
    return is_sqlite() ? '' : ' FOR UPDATE';
}

// ---- Input checks ----

// A name typed by a player: trimmed, spaces collapsed, no control characters, 1 to $max characters.
function clean_text($value, int $max, string $reason): string
{
    if (!is_string($value)) {
        throw new ApiError(400, $reason);
    }
    $text = preg_replace('/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/u', '', $value);
    $text = $text === null ? null : trim((string) preg_replace('/\s+/u', ' ', $text));
    if ($text === null || $text === '' || preg_match_all('/./us', $text) > $max) {
        throw new ApiError(400, $reason);
    }
    return $text;
}

function input_bool(array $input, string $key, bool $default): bool
{
    if (!array_key_exists($key, $input)) {
        return $default;
    }
    if (!is_bool($input[$key])) {
        throw new ApiError(400, 'bad_request');
    }
    return $input[$key];
}

function input_int(array $input, string $key, int $default, int $min, int $max): int
{
    if (!array_key_exists($key, $input)) {
        return $default;
    }
    $value = $input[$key];
    if (!is_int($value) || $value < $min || $value > $max) {
        throw new ApiError(400, 'bad_request');
    }
    return $value;
}

function input_code(array $input): string
{
    $code = strtoupper(trim((string) ($input['code'] ?? '')));
    if (strlen($code) !== CODE_LENGTH || strspn($code, CODE_ALPHABET) !== CODE_LENGTH) {
        throw new ApiError(404, 'room_not_found');
    }
    return $code;
}

// ---- Players ----

// Every request makes sure the player has a row; last_seen_at is updated at most once an hour.
function ensure_player(string $uid): array
{
    $player = one('SELECT uid, name, emoji, notify, last_seen_at FROM players WHERE uid = ?', [$uid]);
    if ($player === null) {
        try {
            q('INSERT INTO players (uid, name, emoji, created_at, last_seen_at) VALUES (?, ?, NULL, ?, ?)',
                [$uid, 'Player ' . random_int(1000, 9999), utc_now(), utc_now()]);
        } catch (PDOException $e) {
            // Another request made the row first.
        }
        return one('SELECT uid, name, emoji, notify, last_seen_at FROM players WHERE uid = ?', [$uid]);
    }
    if (strtotime($player['last_seen_at'] . ' UTC') < time() - 3600) {
        q('UPDATE players SET last_seen_at = ? WHERE uid = ?', [utc_now(), $uid]);
    }
    return $player;
}

function profile(string $uid): array
{
    $player = ensure_player($uid);
    return ['uid' => $player['uid'], 'name' => $player['name'], 'emoji' => $player['emoji'],
        'notify' => notify_switches($player['notify'])];
}

function player_name(string $uid): string
{
    $player = one('SELECT name FROM players WHERE uid = ?', [$uid]);
    return $player === null ? 'Player' : $player['name'];
}

// {name?, emoji?, notify?}: emoji null or '' removes it. notify: {turn?, round?, results?, joined?} as true or false,
// the push notification switches (push.php); the ones left out keep their value.
function update_profile(string $uid, array $input): array
{
    ensure_player($uid);
    if (array_key_exists('name', $input)) {
        q('UPDATE players SET name = ? WHERE uid = ?', [clean_text($input['name'], 40, 'bad_name'), $uid]);
    }
    if (array_key_exists('emoji', $input)) {
        $emoji = $input['emoji'];
        if ($emoji === '' || $emoji === null) {
            $emoji = null;
        } elseif (!is_string($emoji) || strlen($emoji) > 16 || preg_match('/^\S+$/u', $emoji) !== 1) {
            throw new ApiError(400, 'bad_emoji');
        }
        q('UPDATE players SET emoji = ? WHERE uid = ?', [$emoji, $uid]);
    }
    if (array_key_exists('notify', $input)) {
        $switches = $input['notify'];
        if (!is_array($switches) || !$switches) {
            throw new ApiError(400, 'bad_request');
        }
        $now = notify_switches(one('SELECT notify FROM players WHERE uid = ?', [$uid])['notify']);
        foreach ($switches as $event => $on) {
            if (!array_key_exists($event, $now) || !is_bool($on)) {
                throw new ApiError(400, 'bad_request');
            }
            $now[$event] = $on;
        }
        q('UPDATE players SET notify = ? WHERE uid = ?', [implode(',', array_keys(array_filter($now))), $uid]);
        if (!array_key_exists('name', $input) && !array_key_exists('emoji', $input)) {
            return profile($uid);
        }
    }
    // The name shows in the seats of every room the player is in.
    foreach (rows('SELECT room_id FROM room_players WHERE uid = ? AND left_at IS NULL', [$uid]) as $row) {
        publish_room((int) $row['room_id']);
    }
    return profile($uid);
}

// ---- Rooms ----

function new_room_code(): string
{
    $bytes = random_bytes(CODE_LENGTH);
    $code = '';
    for ($i = 0; $i < CODE_LENGTH; $i++) {
        $code .= CODE_ALPHABET[ord($bytes[$i]) & 31];
    }
    return $code;
}

function find_room(string $code, bool $lock = false): array
{
    $room = one('SELECT * FROM rooms WHERE code = ?' . ($lock ? for_update() : ''), [$code]);
    if ($room === null) {
        throw new ApiError(404, 'room_not_found');
    }
    return $room;
}

// Active members in seat order, with their names.
function active_members(int $roomId): array
{
    return rows("SELECT rp.uid, rp.seat, COALESCE(p.name, 'Player') AS name, p.emoji
        FROM room_players rp LEFT JOIN players p ON p.uid = rp.uid
        WHERE rp.room_id = ? AND rp.left_at IS NULL ORDER BY rp.seat", [$roomId]);
}

// The member row, or 404 for anyone else (a room's existence is not revealed to non-members).
function require_member(array $room, string $uid, bool $active = true): array
{
    $member = one('SELECT * FROM room_players WHERE room_id = ? AND uid = ?', [(int) $room['id'], $uid]);
    if ($member === null || ($active && $member['left_at'] !== null)) {
        throw new ApiError(404, 'room_not_found');
    }
    return $member;
}

function require_organizer(array $room, string $uid): void
{
    if ($room['organizer_uid'] !== $uid) {
        throw new ApiError(403, 'not_organizer');
    }
}

function require_open(array $room): void
{
    if ($room['closed_at'] !== null) {
        throw new ApiError(409, 'room_closed');
    }
}

// The room's latest round row (in play or finished), or null before the first deal.
function latest_round(array $room): ?array
{
    return $room['current_round_id'] === null ? null
        : one('SELECT * FROM rounds WHERE id = ?', [(int) $room['current_round_id']]);
}

function round_in_play(array $room): bool
{
    $round = latest_round($room);
    return $round !== null && $round['status'] === 'playing';
}

// target_score 0: the match is one round (match_winner with target 0 is the round's highest total).
// {name?, max_players?, target_score?, mode?, show_deck?, show_drawn?, show_discards?, show_racks?, show_scores?}
function create_room(string $uid, array $input): array
{
    $name = clean_text($input['name'] ?? 'Game', 60, 'bad_name');
    $mode = $input['mode'] ?? 'classic';
    if (!in_array($mode, MODES, true)) {
        throw new ApiError(400, 'bad_request');
    }
    $maxPlayers = input_int($input, 'max_players', 4, 2, 4);
    $target = input_int($input, 'target_score', 500, 0, 2000);
    if ($target > 0 && $target < 100) {
        throw new ApiError(400, 'bad_request');
    }
    $settings = [];
    foreach (SETTINGS as $key => $default) {
        // Powerful rooms show nothing extra (2026-12-20): seeing more is for powerups.
        $settings[$key] = $mode === 'classic' && input_bool($input, $key, $default) ? 1 : 0;
    }
    // Powerful: the power points each round and the powerups switched off (at least one stays on).
    $points = POWER_BUDGET;
    $off = [];
    if ($mode === 'powerful') {
        $off = $input['powers_off'] ?? [];
        if (!is_array($off) || count($off) > count(POWERS)) {
            throw new ApiError(400, 'bad_request');
        }
        foreach ($off as $key) {
            if (!is_string($key) || !array_key_exists($key, POWERS)) {
                throw new ApiError(400, 'bad_request');
            }
        }
        $off = array_values(array_unique($off));
        $on = array_diff(array_keys(POWERS), $off);
        if (!$on) {
            throw new ApiError(400, 'bad_request');
        }
        $points = input_int($input, 'power_points', POWER_BUDGET, POWER_POINTS_MIN, power_points_max($off));
    }
    $roomId = transaction(function () use ($uid, $name, $maxPlayers, $target, $settings, $mode, $points, $off): int {
        for ($try = 1; ; $try++) {
            try {
                q('INSERT INTO rooms (code, name, organizer_uid, max_players, show_deck, show_drawn, show_discards,
                    show_racks, show_scores, target_score, mode, power_points, powers_off, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                    new_room_code(), $name, $uid, $maxPlayers, $settings['show_deck'], $settings['show_drawn'],
                    $settings['show_discards'], $settings['show_racks'], $settings['show_scores'], $target, $mode,
                    $points, implode(',', $off), utc_now(),
                ]);
                break;
            } catch (PDOException $e) {
                if ($try >= 5) {
                    throw $e;
                }
            }
        }
        $roomId = (int) db()->lastInsertId();
        q('INSERT INTO room_players (room_id, uid, seat, joined_at) VALUES (?, ?, 0, ?)', [$roomId, $uid, utc_now()]);
        return $roomId;
    });
    publish_room($roomId);
    return room_state($roomId, $uid);
}

// {code}: joins by invite code. Joining again is harmless; a player who left gets their seat back. Joining while a
// round is in play takes a seat that gets a rack from the next round.
function join_room(string $uid, array $input): array
{
    $code = input_code($input);
    $events = [];
    $roomId = transaction(function () use ($uid, $code, &$events): int {
        $room = find_room($code, true);
        $roomId = (int) $room['id'];
        $member = one('SELECT * FROM room_players WHERE room_id = ? AND uid = ?', [$roomId, $uid]);
        if ($member !== null && $member['left_at'] === null) {
            return $roomId;
        }
        require_open($room);
        if (count(active_members($roomId)) >= (int) $room['max_players']) {
            throw new ApiError(409, 'room_full');
        }
        if ($member !== null) {
            q('UPDATE room_players SET left_at = NULL, joined_at = ? WHERE room_id = ? AND uid = ?', [utc_now(), $roomId, $uid]);
        } else {
            $seat = (int) one('SELECT COALESCE(MAX(seat), -1) + 1 AS seat FROM room_players WHERE room_id = ?', [$roomId])['seat'];
            q('INSERT INTO room_players (room_id, uid, seat, joined_at) VALUES (?, ?, ?, ?)', [$roomId, $uid, $seat, utc_now()]);
        }
        // The organizer hears about a new player while waiting to deal, not during a round.
        if (!round_in_play($room)) {
            $events[] = ['joined', [$room['organizer_uid']], ['name' => player_name($uid)]];
        }
        return $roomId;
    });
    publish_room($roomId);
    push_notify($roomId, $uid, $events);
    return room_state($roomId, $uid);
}

// {code}: leaves between rounds, or any time by a player who is not in the round in play. The organizer's role passes to the next seat; the last one out closes the room.
function leave_room(string $uid, array $input): array
{
    $code = input_code($input);
    $roomId = transaction(function () use ($uid, $code): int {
        $room = find_room($code, true);
        require_member($room, $uid);
        if (round_in_play($room) && one('SELECT 1 AS x FROM round_hands WHERE round_id = ? AND uid = ?', [(int) $room['current_round_id'], $uid]) !== null) {
            throw new ApiError(409, 'round_in_play');
        }
        $roomId = (int) $room['id'];
        q('UPDATE room_players SET left_at = ? WHERE room_id = ? AND uid = ?', [utc_now(), $roomId, $uid]);
        $members = active_members($roomId);
        if (!$members) {
            q('UPDATE rooms SET closed_at = ? WHERE id = ?', [utc_now(), $roomId]);
        } elseif ($room['organizer_uid'] === $uid) {
            q('UPDATE rooms SET organizer_uid = ? WHERE id = ?', [$members[0]['uid'], $roomId]);
        }
        return $roomId;
    });
    publish_room($roomId);
    return ['left' => true];
}

// The player's open rooms, newest first.
function my_rooms(string $uid): array
{
    $list = rows("SELECT r.id, r.code, r.name, r.organizer_uid, r.max_players, r.created_at,
            cr.status AS round_status, cr.turn_uid,
            (SELECT COUNT(*) FROM room_players m WHERE m.room_id = r.id AND m.left_at IS NULL) AS players
        FROM rooms r
        JOIN room_players rp ON rp.room_id = r.id AND rp.uid = ? AND rp.left_at IS NULL
        LEFT JOIN rounds cr ON cr.id = r.current_round_id
        WHERE r.closed_at IS NULL ORDER BY r.id DESC LIMIT 100", [$uid]);
    $rooms = [];
    foreach ($list as $row) {
        $rooms[] = [
            'code' => $row['code'],
            'name' => $row['name'],
            'organizer' => $row['organizer_uid'] === $uid,
            'players' => (int) $row['players'],
            'max_players' => (int) $row['max_players'],
            'status' => $row['round_status'] === null ? 'lobby' : ($row['round_status'] === 'playing' ? 'playing' : 'between_rounds'),
            'my_turn' => $row['round_status'] === 'playing' && $row['turn_uid'] === $uid,
            'created_at' => $row['created_at'],
        ];
    }
    return ['rooms' => $rooms];
}

// {code}: the room as the player sees it now, plus its history. Past members can still read the history.
function room_detail(string $uid, array $input): array
{
    $room = find_room(input_code($input));
    require_member($room, $uid, false);
    // The app reads room.php when it opens a room: a good moment to repair a live view that failed to send.
    republish_if_behind($room);
    return room_state((int) $room['id'], $uid) + ['history' => room_history((int) $room['id'])] + cart_view($room, $uid);
}

// A Powerful room's power points each round and the powerups it switched off: [points, [keys]].
function room_powers(array $room): array
{
    $off = (string) ($room['powers_off'] ?? '');
    return [(int) ($room['power_points'] ?? POWER_BUDGET), $off === '' ? [] : explode(',', $off)];
}

// Powerful rooms: the player's picks in the shop ({cart}); nothing for a classic room.
function cart_view(array $room, string $uid): array
{
    if ($room['mode'] !== 'powerful') {
        return [];
    }
    $row = one('SELECT cart FROM room_players WHERE room_id = ? AND uid = ?', [(int) $room['id'], $uid]);
    $cart = $row === null || $row['cart'] === null ? [] : (json_decode($row['cart'], true) ?: []);
    try {
        $cart = clean_cart($cart, (bool) $room['show_racks'], ...room_powers($room));
    } catch (Rungly\Rules\RuleError $e) {
        $cart = clean_cart([]);
    }
    return ['cart' => $cart];
}

// {code, cart}: the player's powerup picks in a Powerful room, bought when the next round is dealt and kept for the
// rounds after. Any time; a round in play keeps what was bought for it.
function set_cart(string $uid, array $input): array
{
    $room = find_room(input_code($input));
    require_member($room, $uid);
    if ($room['mode'] !== 'powerful') {
        throw new ApiError(409, 'not_powerful');
    }
    $cart = clean_cart($input['cart'] ?? null, (bool) $room['show_racks'], ...room_powers($room));
    q('UPDATE room_players SET cart = ? WHERE room_id = ? AND uid = ?', [json_encode($cart), (int) $room['id'], $uid]);
    return ['cart' => $cart];
}

// {code}: Look (Powerful mode): every other rack in the round in play, on my turn (again for free until it ends). Not a move: the move number and the
// live views stay as they are, so nobody's next move goes stale.
function look_racks(string $uid, array $input): array
{
    $code = input_code($input);
    return transaction(function () use ($uid, $code): array {
        $room = find_room($code, true);
        require_member($room, $uid);
        $row = latest_round($room);
        if ($row === null || $row['status'] !== 'playing') {
            throw new ApiError(409, 'no_round');
        }
        $round = load_round((int) $row['id'], true);
        [$next, $racks] = look($round, $uid);
        q('UPDATE round_hands SET powers = ? WHERE round_id = ? AND uid = ?', [json_encode($next['powers'][$uid]), (int) $row['id'], $uid]);
        return ['racks' => $racks, 'powers' => $next['powers'][$uid]];
    });
}

// What the player sees: the table (everyone in the room) and their own hand (live.php).
function room_state(int $roomId, string $uid): array
{
    $data = room_data($roomId);
    return ['table' => table_view($data), 'hand' => hand_view($data, $uid)];
}

// Matches with their rounds' scores, and every player who has been in the room.
function room_history(int $roomId): array
{
    $players = [];
    foreach (rows("SELECT rp.uid, rp.seat, rp.left_at, COALESCE(p.name, 'Player') AS name, p.emoji
            FROM room_players rp LEFT JOIN players p ON p.uid = rp.uid WHERE rp.room_id = ? ORDER BY rp.seat", [$roomId]) as $row) {
        $deleted = strpos($row['uid'], DELETED_PREFIX) === 0;
        $players[$row['uid']] = ['name' => $deleted ? null : $row['name'], 'emoji' => $deleted ? null : $row['emoji'],
            'left' => $row['left_at'] !== null, 'deleted' => $deleted];
    }
    $matches = [];
    foreach (rows('SELECT * FROM matches WHERE room_id = ? ORDER BY number', [$roomId]) as $match) {
        $rounds = [];
        $totals = [];
        foreach (rows('SELECT * FROM rounds WHERE match_id = ? ORDER BY number', [(int) $match['id']]) as $round) {
            $scores = [];
            foreach (rows('SELECT uid, score FROM round_hands WHERE round_id = ? ORDER BY seat', [(int) $round['id']]) as $hand) {
                if ($hand['score'] !== null) {
                    $scores[$hand['uid']] = (int) $hand['score'];
                    $totals[$hand['uid']] = ($totals[$hand['uid']] ?? 0) + (int) $hand['score'];
                }
            }
            $rounds[] = ['number' => (int) $round['number'], 'status' => $round['status'], 'winner' => $round['winner_uid'],
                'scores' => $scores, 'started_at' => $round['started_at'], 'ended_at' => $round['ended_at']];
        }
        $matches[] = ['number' => (int) $match['number'], 'winner' => $match['winner_uid'], 'totals' => $totals,
            'rounds' => $rounds, 'started_at' => $match['started_at'], 'ended_at' => $match['ended_at']];
    }
    return ['players' => $players, 'matches' => $matches];
}

// ---- Rounds ----

// A round row and its hands as a rules.php round, plus the row's own fields under 'row'.
function load_round(int $roundId, bool $lock = false): array
{
    $row = one('SELECT * FROM rounds WHERE id = ?' . ($lock ? for_update() : ''), [$roundId]);
    $racks = [];
    $powers = [];
    $moved = [];
    foreach (rows('SELECT uid, cards, powers, moved FROM round_hands WHERE round_id = ? ORDER BY seat', [$roundId]) as $hand) {
        $racks[$hand['uid']] = json_decode($hand['cards'], true);
        $powers[$hand['uid']] = $hand['powers'] === null ? [] : json_decode($hand['powers'], true);
        $moved[$hand['uid']] = (bool) $hand['moved'];
    }
    $round = [
        'players' => array_keys($racks),
        'seed' => (int) $row['seed'],
        'status' => $row['status'],
        'turn' => $row['turn_uid'],
        'deck' => json_decode($row['deck'], true),
        'discards' => json_decode($row['discards'], true),
        'drawn' => $row['drawn'] === null ? null : (int) $row['drawn'],
        'racks' => $racks,
        'move_no' => (int) $row['move_no'],
        'winner' => $row['winner_uid'],
        'row' => $row,
    ];
    if ($row['mode'] === 'powerful') {
        $round['powers'] = $powers;
        $round['moved'] = $moved;
        $round['redrawn'] = (bool) $row['redrawn'];
    }
    return $round;
}

// Saves the round row and the racks of $uids (every hand's powerups too, in a Powerful round).
function save_round(array $round, array $uids): void
{
    $over = $round['status'] !== 'playing';
    q('UPDATE rounds SET status = ?, turn_uid = ?, move_no = ?, deck = ?, discards = ?, drawn = ?, winner_uid = ?, ended_at = ?,
        redrawn = ? WHERE id = ?', [
        $round['status'], $round['turn'], $round['move_no'], json_encode($round['deck']), json_encode($round['discards']),
        $round['drawn'], $round['winner'], $over ? utc_now() : null, empty($round['redrawn']) ? 0 : 1, (int) $round['row']['id'],
    ]);
    foreach ($uids as $uid) {
        q('UPDATE round_hands SET cards = ? WHERE round_id = ? AND uid = ?', [json_encode($round['racks'][$uid]), (int) $round['row']['id'], $uid]);
    }
    if (isset($round['powers'])) {
        foreach ($round['players'] as $uid) {
            q('UPDATE round_hands SET powers = ?, moved = ? WHERE round_id = ? AND uid = ?',
                [json_encode($round['powers'][$uid]), empty($round['moved'][$uid]) ? 0 : 1, (int) $round['row']['id'], $uid]);
        }
    }
}

// A round is over: store every rack's score, and end the match when a total reaches the target. Returns the push
// events (push.php): the match's end, or the round's, to everyone in the round.
function finish_round(array $round, array $room): array
{
    $roundId = (int) $round['row']['id'];
    foreach (round_scores($round) as $uid => $score) {
        q('UPDATE round_hands SET score = ? WHERE round_id = ? AND uid = ?', [$score, $roundId, (string) $uid]);
    }
    $matchId = (int) $round['row']['match_id'];
    $totals = [];
    foreach (rows('SELECT h.uid, SUM(h.score) AS total FROM round_hands h JOIN rounds r ON r.id = h.round_id
            JOIN room_players rp ON rp.room_id = r.room_id AND rp.uid = h.uid
            WHERE r.match_id = ? AND h.score IS NOT NULL GROUP BY h.uid, rp.seat ORDER BY rp.seat', [$matchId]) as $row) {
        $totals[$row['uid']] = (int) $row['total'];
    }
    $winner = match_winner($totals, (int) $room['target_score']);
    if ($winner !== null) {
        q('UPDATE matches SET ended_at = ?, winner_uid = ? WHERE id = ?', [utc_now(), $winner, $matchId]);
    }
    $everyone = $round['players'];
    $won = $winner ?? $round['winner'];
    if ($won === null) {
        return [['round_over', $everyone, []]];
    }
    $kind = $winner !== null ? 'match_won' : 'round_won';
    return [[$kind . '_you', [$won], []], [$kind, $everyone, ['name' => player_name($won)]]];
}

// The first player of a new round: the one after the last round's winner (or after its first player when it had
// no winner), skipping players who left; the first seat for the room's first round.
function first_player(array $room, array $members): string
{
    $last = latest_round($room);
    $anchor = null;
    if ($last !== null) {
        $anchor = $last['winner_uid'];
        if ($anchor === null) {
            $first = one("SELECT uid FROM moves WHERE round_id = ? AND type IN ('draw', 'swap', 'discard', 'shift', 'pile', 'take')
                ORDER BY move_no LIMIT 1", [(int) $last['id']]);
            $anchor = $first['uid'] ?? null;
        }
    }
    if ($anchor === null) {
        return $members[0]['uid'];
    }
    $seat = one('SELECT seat FROM room_players WHERE room_id = ? AND uid = ?', [(int) $room['id'], $anchor]);
    $after = $seat === null ? -1 : (int) $seat['seat'];
    foreach ($members as $member) {
        if ((int) $member['seat'] > $after) {
            return $member['uid'];
        }
    }
    return $members[0]['uid'];
}

// {code}: deals a round to the members (2 or more). Starts a match when none is open. The organizer deals the
// first round of a match; any member may deal the next one.
function start_round(string $uid, array $input): array
{
    $code = input_code($input);
    $events = [];
    $roomId = transaction(function () use ($uid, $code, &$events): int {
        $room = find_room($code, true);
        require_member($room, $uid);
        require_open($room);
        if (round_in_play($room)) {
            throw new ApiError(409, 'round_in_play');
        }
        $roomId = (int) $room['id'];
        $match = one('SELECT * FROM matches WHERE room_id = ? AND ended_at IS NULL ORDER BY number DESC LIMIT 1', [$roomId]);
        $played = $match !== null && one('SELECT id FROM rounds WHERE match_id = ? LIMIT 1', [(int) $match['id']]) !== null;
        if (!$played) {
            require_organizer($room, $uid);
        }
        $members = active_members($roomId);
        if (count($members) < 2) {
            throw new ApiError(409, 'not_enough_players');
        }
        if ($match === null) {
            $number = (int) one('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM matches WHERE room_id = ?', [$roomId])['n'];
            q('INSERT INTO matches (room_id, number, started_at) VALUES (?, ?, ?)', [$roomId, $number, utc_now()]);
            $matchId = (int) db()->lastInsertId();
        } else {
            $matchId = (int) $match['id'];
        }
        $number = (int) one('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM rounds WHERE match_id = ?', [$matchId])['n'];
        $seed = random_int(1, 0xFFFFFFFF);
        // Powerful: each player's picks are bought for this round (a cart that no longer checks out buys nothing).
        $powers = null;
        if ($room['mode'] === 'powerful') {
            $powers = [];
            foreach ($members as $member) {
                $powers[$member['uid']] = cart_view($room, $member['uid'])['cart'];
            }
        }
        $round = deal(array_column($members, 'uid'), $seed, first_player($room, $members), $powers);
        q('INSERT INTO rounds (match_id, room_id, number, players, deck_size, seed, status, turn_uid, move_no, deck, discards,
            drawn, mode, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, ?)', [
            $matchId, $roomId, $number, count($members), 20 + 10 * count($members), $seed, 'playing', $round['turn'],
            json_encode($round['deck']), json_encode($round['discards']), $room['mode'], utc_now(),
        ]);
        $roundId = (int) db()->lastInsertId();
        foreach ($members as $member) {
            q('INSERT INTO round_hands (round_id, uid, seat, cards, powers) VALUES (?, ?, ?, ?, ?)',
                [$roundId, $member['uid'], (int) $member['seat'], json_encode($round['racks'][$member['uid']]),
                $powers === null ? null : json_encode($round['powers'][$member['uid']])]);
        }
        q('UPDATE rooms SET current_round_id = ? WHERE id = ?', [$roundId, $roomId]);
        $events = [['turn', [$round['turn']], []], ['round_start', array_column($members, 'uid'), []]];
        return $roomId;
    });
    publish_room($roomId);
    push_notify($roomId, $uid, $events);
    return room_state($roomId, $uid);
}

// {code, move_no, type, source?, slot?}: one move. move_no is the number the app last saw; anything else is refused
// as stale (a repeated tap or an old screen), with the current number.
function make_move(string $uid, array $input): array
{
    $code = input_code($input);
    $seen = $input['move_no'] ?? null;
    if (!is_int($seen)) {
        throw new ApiError(400, 'bad_request');
    }
    $move = ['type' => $input['type'] ?? null, 'source' => $input['source'] ?? null, 'slot' => $input['slot'] ?? null,
        'slot2' => $input['slot2'] ?? null, 'index' => $input['index'] ?? null, 'target' => $input['target'] ?? null];
    $events = [];
    $roomId = transaction(function () use ($uid, $code, $seen, $move, &$events): int {
        $room = find_room($code, true);
        require_member($room, $uid);
        $row = latest_round($room);
        if ($row === null || $row['status'] !== 'playing') {
            throw new ApiError(409, 'no_round');
        }
        $round = load_round((int) $row['id'], true);
        if ($seen !== $round['move_no']) {
            throw new ApiError(409, 'stale_move', ['move_no' => $round['move_no']]);
        }
        [$next, $record] = apply_move($round, $uid, $move);
        $next['row'] = $round['row'];
        save_round($next, $record['type'] === 'draw' || $record['type'] === 'discard' || $record['type'] === 'redraw' ? [] : $next['players']);
        q('INSERT INTO moves (round_id, move_no, uid, type, source, slot, card_in, card_out, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            (int) $row['id'], $record['move_no'], $uid, $record['type'], $record['source'], $record['slot'],
            $record['card_in'], $record['card_out'], utc_now(),
        ]);
        if ($next['status'] !== 'playing') {
            $events = finish_round($next, $room);
        } elseif ($next['turn'] !== $round['turn']) {
            $events = [['turn', [$next['turn']], []]];
        }
        return (int) $room['id'];
    });
    publish_room($roomId);
    push_notify($roomId, $uid, $events);
    return room_state($roomId, $uid);
}

// {code}: the organizer stops the round without a winner; every rack is scored as it stands.
function stop_round(string $uid, array $input): array
{
    $code = input_code($input);
    $events = [];
    $roomId = transaction(function () use ($uid, $code, &$events): int {
        $room = find_room($code, true);
        require_member($room, $uid);
        require_organizer($room, $uid);
        $row = latest_round($room);
        if ($row === null || $row['status'] !== 'playing') {
            throw new ApiError(409, 'no_round');
        }
        $round = load_round((int) $row['id'], true);
        $next = rules_end_round($round);
        $next['row'] = $round['row'];
        save_round($next, []);
        $events = finish_round($next, $room);
        return (int) $room['id'];
    });
    publish_room($roomId);
    push_notify($roomId, $uid, $events);
    return room_state($roomId, $uid);
}

// ---- Account deletion (docs/backend.md, Privacy) ----

// Deletes the player: leaves every room (refused while one of them has a round in play, so no round loses a
// player), replaces the uid in the history with a placeholder so other players' totals stay, deletes the profile,
// removes the live entries and deletes the Firebase Auth account (email and password).
function delete_account(string $uid): array
{
    $placeholder = DELETED_PREFIX . bin2hex(random_bytes(6));
    $roomIds = transaction(function () use ($uid, $placeholder): array {
        $roomIds = [];
        foreach (rows('SELECT room_id FROM room_players WHERE uid = ? AND left_at IS NULL', [$uid]) as $row) {
            $room = one('SELECT * FROM rooms WHERE id = ?' . for_update(), [(int) $row['room_id']]);
            if (round_in_play($room)) {
                throw new ApiError(409, 'round_in_play', ['code' => $room['code']]);
            }
            q('UPDATE room_players SET left_at = ? WHERE room_id = ? AND uid = ?', [utc_now(), (int) $room['id'], $uid]);
            $members = active_members((int) $room['id']);
            if (!$members) {
                q('UPDATE rooms SET closed_at = ? WHERE id = ?', [utc_now(), (int) $room['id']]);
            } elseif ($room['organizer_uid'] === $uid) {
                q('UPDATE rooms SET organizer_uid = ? WHERE id = ?', [$members[0]['uid'], (int) $room['id']]);
            }
            $roomIds[] = (int) $room['id'];
        }
        foreach ([
            'UPDATE room_players SET uid = ? WHERE uid = ?',
            'UPDATE round_hands SET uid = ? WHERE uid = ?',
            'UPDATE moves SET uid = ? WHERE uid = ?',
            'UPDATE rounds SET winner_uid = ? WHERE winner_uid = ?',
            'UPDATE rounds SET turn_uid = ? WHERE turn_uid = ?',
            'UPDATE matches SET winner_uid = ? WHERE winner_uid = ?',
            'UPDATE rooms SET organizer_uid = ? WHERE organizer_uid = ?',
        ] as $sql) {
            q($sql, [$placeholder, $uid]);
        }
        q('DELETE FROM players WHERE uid = ?', [$uid]);
        q('DELETE FROM push_tokens WHERE uid = ?', [$uid]);
        return $roomIds;
    });
    foreach ($roomIds as $roomId) {
        publish_room($roomId);
    }
    if (firebase_settings() !== null) {
        try {
            firebase_forget_user($uid);
        } catch (Throwable $e) {
            error_log('rungly live: forgetting a deleted user: ' . $e->getMessage());
        }
        try {
            firebase_delete_user($uid);
        } catch (Throwable $e) {
            // The game data is gone; the app asks again so the login is deleted too.
            error_log('rungly: deleting a Firebase account: ' . $e->getMessage());
            throw new ApiError(502, 'login_not_deleted');
        }
    }
    return ['deleted' => true];
}