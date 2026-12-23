<?php
// Push notifications (docs/push.md): tokens, who gets which message, and the FCM request. No network: a recording
// sender, or the fake Google of firebase_test.php.
declare(strict_types=1);

require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/firebase_test.php';
require_once __DIR__ . '/game_test.php';

// Records what would be sent: [token, data] for each message.
final class PushRecorder
{
    /** @var array */
    public $sent = [];

    public function __invoke(string $token, array $data): string
    {
        $this->sent[] = [$token, $data];
        return 'sent';
    }

    // token => body, for the messages sent since the last call.
    public function take(): array
    {
        $out = [];
        foreach ($this->sent as [$token, $data]) {
            $out[$token] = $data['body'];
        }
        $this->sent = [];
        return $out;
    }
}

function recording_push(): PushRecorder
{
    $recorder = new PushRecorder();
    push_sender($recorder);
    return $recorder;
}

function token_owner(string $token): ?string
{
    $row = one('SELECT uid FROM push_tokens WHERE token = ?', [$token]);
    return $row === null ? null : $row['uid'];
}

function test_push_tokens_register_move_and_unregister(): void
{
    fresh_db();
    assert_api_error(400, 'bad_request', function () { push_register('ann', ['token' => '']); });
    assert_api_error(400, 'bad_request', function () { push_register('ann', ['token' => 'bad token']); });
    assert_api_error(400, 'bad_request', function () { push_register('ann', ['token' => str_repeat('a', 256)]); });
    assert_same(['registered' => true], push_register('ann', ['token' => 'tok:A-1_x', 'lang' => 'de']));
    assert_same(['ann', 'de'], array_values(one('SELECT uid, lang FROM push_tokens WHERE token = ?', ['tok:A-1_x'])));
    push_register('ann', ['token' => 'tok:A-1_x', 'lang' => 'xx']);
    assert_same('en', one('SELECT lang FROM push_tokens')['lang'], 'an unknown language falls back to English');
    push_register('bob', ['token' => 'tok:A-1_x']);
    assert_same('bob', token_owner('tok:A-1_x'), 'the device now belongs to bob');
    push_unregister('ann', ['token' => 'tok:A-1_x']);
    assert_same('bob', token_owner('tok:A-1_x'), 'ann cannot remove bob\'s token');
    assert_same(['registered' => false], push_unregister('bob', ['token' => 'tok:A-1_x']));
    assert_same(null, token_owner('tok:A-1_x'));
}

function test_push_keeps_ten_tokens_and_drops_stale_ones(): void
{
    fresh_db();
    for ($i = 1; $i <= 11; $i++) {
        push_register('ann', ['token' => "t$i"]);
        q('UPDATE push_tokens SET seen_at = ? WHERE token = ?', [gmdate('Y-m-d H:i:s', time() - 1000 + $i), "t$i"]);
    }
    push_register('ann', ['token' => 't11']);
    assert_same(10, (int) one('SELECT COUNT(*) AS n FROM push_tokens')['n']);
    assert_same(null, token_owner('t1'), 'the oldest went');
    q('UPDATE push_tokens SET seen_at = ? WHERE token = ?', [gmdate('Y-m-d H:i:s', time() - 61 * 86400), 't5']);
    push_register('bob', ['token' => 'b1']);
    assert_same(null, token_owner('t5'), 'unseen for 61 days');
}

function test_push_tells_the_next_player_it_is_their_turn(): void
{
    fresh_db();
    $push = recording_push();
    $code = room_with(['bob', 'cat']);
    push_register('ann', ['token' => 'ann-1']);
    push_register('bob', ['token' => 'bob-1', 'lang' => 'de']);
    push_register('bob', ['token' => 'bob-2']);
    push_register('cat', ['token' => 'cat-1']);
    update_profile('cat', ['notify' => ['round' => true]]);
    start_round('ann', ['code' => $code]);
    assert_same(['cat-1' => 'New round'], $push->take(), 'ann deals and plays first; only cat has New round on');
    move('ann', $code, ['type' => 'draw']);
    assert_same([], $push->take(), 'a draw keeps the turn');
    move('ann', $code, ['type' => 'discard']);
    $sent = $push->sent;
    assert_same(['bob-1' => 'Du bist dran', 'bob-2' => 'Your turn'], $push->take(), 'both of bob\'s devices, each in its language');
    assert_same(['kind' => 'turn', 'code' => $code, 'title' => 'Friday', 'body' => 'Du bist dran', 'ttl' => '86400'], $sent[0][1]);
    assert_true(strpos(json_encode($sent), '"cards"') === false, 'no cards in a push');
}

function test_push_announces_the_end_of_a_round_and_a_match(): void
{
    fresh_db();
    $push = recording_push();
    $code = room_with(['bob', 'cat'], ['target_score' => 100]);
    foreach (['ann', 'bob', 'cat'] as $uid) {
        push_register($uid, ['token' => "$uid-1"]);
        update_profile($uid, ['notify' => ['turn' => true, 'round' => true, 'results' => true, 'joined' => true]]);
    }
    update_profile('bob', ['name' => 'Bob']);
    start_round('ann', ['code' => $code]);
    move('ann', $code, ['type' => 'draw']);
    move('ann', $code, ['type' => 'discard']);
    $push->take();
    rig($code, 'bob', [10, 11, 12, 1, 30, 32, 34, 36, 38, 39], [13]);
    move('bob', $code, ['type' => 'swap', 'source' => 'discard', 'slot' => 3]);
    assert_same(['ann-1' => 'Bob wins the match', 'cat-1' => 'Bob wins the match'], $push->take(),
        'the match ends with the round; bob made the move and gets nothing');
    start_round('ann', ['code' => $code]);
    $push->take();
    stop_round('ann', ['code' => $code]);
    $bodies = $push->take();
    assert_true(isset($bodies['bob-1'], $bodies['cat-1']) && !isset($bodies['ann-1']), 'everyone but the organizer');
}

function test_push_tells_the_organizer_who_joined_while_waiting(): void
{
    fresh_db();
    $push = recording_push();
    $code = room_with([]);
    push_register('ann', ['token' => 'ann-1']);
    update_profile('bob', ['name' => 'Bob']);
    join_room('bob', ['code' => $code]);
    assert_same([], $push->take(), 'ann has only Your turn on');
    update_profile('ann', ['notify' => ['joined' => true]]);
    update_profile('cat', ['name' => 'Cat']);
    join_room('cat', ['code' => $code]);
    assert_same(['ann-1' => 'New player: Cat'], $push->take());
    join_room('cat', ['code' => $code]);
    assert_same([], $push->take(), 'joining again says nothing');
    assert_api_error(400, 'bad_request', function () { update_profile('ann', ['notify' => 'all']); });
    assert_api_error(400, 'bad_request', function () { update_profile('ann', ['notify' => ['sometimes' => true]]); });
    assert_api_error(400, 'bad_request', function () { update_profile('ann', ['notify' => ['turn' => 1]]); });
}

function test_push_sends_through_fcm_and_forgets_dead_tokens(): void
{
    $google = fake_firebase();
    $code = room_with(['bob']);
    push_register('bob', ['token' => 'bob-ok']);
    push_register('bob', ['token' => 'bob-gone']);
    push_register('bob', ['token' => 'bob-busy']);
    push_register('bob', ['token' => 'bob-down']);
    $google->fcm = [
        'bob-gone' => [404, '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}'],
        'bob-busy' => [503, '{"error":{"status":"UNAVAILABLE"}}'],
        'bob-down' => 'throw',
    ];
    start_round('ann', ['code' => $code]);
    move('ann', $code, ['type' => 'draw']);
    $state = move('ann', $code, ['type' => 'discard']);
    assert_same('bob', $state['table']['round']['turn'], 'failed sends never fail the move');
    assert_same(4, $google->count('fcm.googleapis.com'));
    assert_same(null, token_owner('bob-gone'), 'an unregistered token is deleted');
    assert_same('bob', token_owner('bob-busy'), 'a busy FCM keeps the token');
    assert_same('bob', token_owner('bob-down'));
    $request = array_values(array_filter($google->requests, function (array $r): bool {
        return strpos($r['url'], 'fcm.googleapis.com') !== false;
    }))[0];
    assert_same('https://fcm.googleapis.com/v1/projects/rungly-test/messages:send', $request['url']);
    assert_true(in_array('Authorization: Bearer token-1', $request['headers'], true), 'the service account token');
    $message = json_decode($request['body'], true)['message'];
    assert_same(['TTL' => '86400', 'Urgency' => 'high', 'Topic' => "room-$code"], $message['webpush']['headers']);
    assert_same('turn', $message['webpush']['data']['kind']);
    assert_true(!isset($message['notification']) && !isset($message['webpush']['notification']), 'data only');
    assert_same(['HIGH', "room-$code", 'turn'], [$message['android']['priority'], $message['android']['notification']['tag'], $message['android']['data']['kind']], 'Android shows it itself');
}

function test_push_is_off_without_firebase_and_tokens_go_with_the_account(): void
{
    fresh_db();
    assert_same(null, push_sender(), 'no sender without Firebase');
    $code = room_with(['bob']);
    push_register('bob', ['token' => 'bob-1']);
    start_round('ann', ['code' => $code]);
    move('ann', $code, ['type' => 'draw']);
    move('ann', $code, ['type' => 'discard']);
    stop_round('ann', ['code' => $code]);
    delete_account('bob');
    assert_same(null, token_owner('bob-1'));
}

function test_push_texts_exist_for_every_kind_and_language(): void
{
    foreach (PUSH_LANGS as $lang) {
        assert_same(array_keys(PUSH_KINDS), array_keys(PUSH_TEXTS[$lang]), "kinds in $lang");
    }
    assert_same(str_repeat('é', 39) . '…', push_short(str_repeat('é', 50)));
    assert_same('Short', push_short('Short'));
}

function test_push_follows_each_switch(): void
{
    fresh_db();
    $push = recording_push();
    $code = room_with(['bob', 'cat']);
    push_register('bob', ['token' => 'bob-1']);
    push_register('cat', ['token' => 'cat-1']);
    update_profile('bob', ['notify' => ['turn' => false, 'round' => true]]);
    update_profile('cat', ['notify' => ['turn' => false]]);
    assert_same(['turn' => false, 'round' => true, 'results' => false, 'joined' => false], profile('bob')['notify']);
    start_round('ann', ['code' => $code]);
    assert_same(['bob-1' => 'New round'], $push->take(), 'cat has every switch off');
    move('ann', $code, ['type' => 'draw']);
    move('ann', $code, ['type' => 'discard']);
    assert_same([], $push->take(), 'bob turned Your turn off');
    stop_round('ann', ['code' => $code]);
    start_round('ann', ['code' => $code]);
    assert_same(['bob-1' => 'New round'], $push->take(), 'bob plays first now: with Your turn off he still hears of the round');
}
