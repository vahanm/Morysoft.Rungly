<?php
// Powerful mode: Jokers, the shop and the powerups (docs/game-rules.md). Rules first, then the game service.
declare(strict_types=1);

require_once __DIR__ . '/../api/private/rules.php';
require_once __DIR__ . '/helpers.php';

use function Rungly\Rules\apply_move;
use function Rungly\Rules\clean_cart;
use function Rungly\Rules\deal;
use function Rungly\Rules\look;
use function Rungly\Rules\resolve_jokers;
use function Rungly\Rules\score;
use function Rungly\Rules\chain_points;
use function Rungly\Rules\player_score;
use function Rungly\Rules\power_score;
use function Rungly\Rules\round_scores;
use function Rungly\Rules\end_round;
use function Rungly\Rules\in_order;

// A Powerful round with chosen racks; every player has $powers.
function powerful_round(array $racks, array $deck, array $discards, array $powers): array
{
    $round = round_with($racks, $deck, $discards);
    foreach (array_keys($racks) as $uid) {
        $round['powers'][$uid] = clean_cart($powers);
        $round['moved'][$uid] = false;
    }
    $round['redrawn'] = false;
    return $round;
}

function test_a_joker_counts_as_the_number_that_fits_and_carries_a_chain(): void
{
    // 3 players: 19, 20, J, 22 is a chain of 4 in a full rack: 50 + 25 + 25 * 4 = 175.
    $rack = [3, 6, 11, 14, 15, 19, 20, 101, 22, 40];
    assert_same([3, 6, 11, 14, 15, 19, 20, 21, 22, 40], resolve_jokers($rack, 3));
    assert_same(175, score($rack, 3));
    // Two Jokers side by side.
    assert_same([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], resolve_jokers([1, 2, 101, 102, 5, 6, 7, 8, 9, 10], 2));
    // No number fits between 20 and 21: the rack is ordered only up to the Joker.
    assert_same(30, score([2, 5, 9, 14, 20, 102, 21, 30, 35, 40], 3));
    // Classic racks score as before.
    assert_same(75, score(ordered_rack(1), 3));
}

function test_powerful_scoring_counts_every_chain_full_for_the_winner_half_for_the_rest(): void
{
    assert_same([20, 30, 50, 80, 120, 170, 230, 300], array_map('Rungly\\Rules\\chain_points', range(3, 10)));
    assert_same(0, chain_points(2));
    // Winner, 3 players: 50 in order + 20 (chain of 3) + 30 (chain of 4) + 75 (25 x 3).
    assert_same(175, power_score([2, 3, 4, 11, 22, 27, 28, 29, 30, 38], 3, true));
    // The same rack in a 2-player room: the win bonus is 50.
    // A card in order is worth a tenth of the deck: 4 with 2 players (40 + 50 chains + 50), 6 with 4 (60 + 50 + 100).
    assert_same(140, power_score([2, 3, 4, 11, 22, 27, 28, 29, 30, 38], 2, true));
    assert_same(210, power_score([2, 3, 4, 11, 22, 27, 28, 29, 30, 38], 4, true));
    // Not the winner: 6 in order (30) + two chains of 3 at half, one above the first card out of order.
    assert_same(50, power_score([5, 9, 14, 15, 16, 31, 26, 40, 41, 42], 3, false));
    assert_same(55, power_score([3, 8, 11, 19, 20, 21, 27, 35, 44, 40], 3, false));
    assert_same(5, power_score([40, 1, 20, 3, 30, 5, 10, 7, 25, 9], 3, false));
    // A Joker counts as the number that scores best: 21 makes 19-22 a chain of 4 (45 + 15).
    assert_same(60, power_score([3, 6, 11, 101, 15, 19, 20, 102, 22, 18], 3, false));
}

function test_a_powerful_round_scores_the_winner_in_full_and_shows_the_rest_at_half_while_playing(): void
{
    $round = powerful_round([
        'ann' => [2, 3, 4, 11, 22, 27, 28, 29, 30, 38],
        'bob' => [5, 9, 14, 15, 16, 31, 26, 40, 41, 42],
        'cat' => [3, 12, 20, 33, 17, 24, 45, 8, 50, 39],
    ], [1, 6, 7], [10], []);
    // Still playing: everyone's points if someone else won now.
    assert_same(75, player_score($round, 'ann'));
    $round['status'] = 'won';
    $round['winner'] = 'ann';
    assert_same(['ann' => 175, 'bob' => 50, 'cat' => 20], round_scores($round));
    // Stopped without a winner: everyone at half.
    $round['status'] = 'ended';
    $round['winner'] = null;
    assert_same(75, round_scores($round)['ann']);
}

function test_a_powerful_deal_has_two_jokers_and_the_picks(): void
{
    $round = deal(['ann', 'bob'], 42, null, ['ann' => ['peek' => 1, 'take' => 2], 'bob' => []]);
    assert_same(array_merge(range(1, 40), [101, 102]), all_cards($round));
    assert_same(1, $round['powers']['ann']['peek']);
    assert_same(2, $round['powers']['ann']['take']);
    assert_same(0, $round['powers']['bob']['take']);
    assert_same(false, $round['moved']['ann']);
}

function test_the_cart_is_checked(): void
{
    assert_same(10, array_sum(array_map(function ($k, $n) { return $n * \Rungly\Rules\POWERS[$k]; },
        array_keys(clean_cart(['peek' => 1, 'shift' => 2])), clean_cart(['peek' => 1, 'shift' => 2]))));
    assert_refused('bad_cart', function () { clean_cart(['second' => 1, 'shift' => 2]); });
    assert_refused('bad_cart', function () { clean_cart(['peek' => 2]); });
    assert_refused('bad_cart', function () { clean_cart(['fly' => 1]); });
    assert_refused('bad_cart', function () { clean_cart(['take' => -1]); });
    assert_same(0, clean_cart(['look' => 2], true)['look'], 'no Look where racks show');
    // Limits per player and round, and a room's own points and switches.
    assert_same(5, clean_cart(['shuffle' => 5])['shuffle']);
    assert_refused('bad_cart', function () { clean_cart(['shuffle' => 6], false, 66); });
    assert_refused('bad_cart', function () { clean_cart(['shift' => 5], false, 66); });
    assert_same(4, clean_cart(['shift' => 4], false, 12)['shift'], 'a room with 12 points');
    assert_refused('bad_cart', function () { clean_cart(['shift' => 4]); });
    assert_same(0, clean_cart(['redeal' => 1, 'shift' => 1], false, 10, ['redeal'])['redeal'], 'switched off');
    assert_same(66, \Rungly\Rules\power_points_max());
    assert_same(63, \Rungly\Rules\power_points_max(['redeal']));
}

function test_a_room_chooses_its_power_points_and_switches_powerups_off(): void
{
    fresh_db();
    $room = create_room('ann', ['name' => 'Big', 'mode' => 'powerful', 'power_points' => 30, 'powers_off' => ['redeal', 'take']])['table']['room'];
    assert_same(30, $room['power_points']);
    assert_same(['redeal', 'take'], $room['powers_off']);
    $cart = set_cart('ann', ['code' => $room['code'], 'cart' => ['shift' => 4, 'look' => 5, 'take' => 1]])['cart'];
    assert_same([4, 5, 0], [$cart['shift'], $cart['look'], $cart['take']], '22 of 30 points; Take a card is off');
    assert_api_error(400, 'bad_request', function () {
        create_room('ann', ['name' => 'Too much', 'mode' => 'powerful', 'power_points' => 64, 'powers_off' => ['redeal']]);
    });
    assert_api_error(400, 'bad_request', function () {
        create_room('ann', ['name' => 'Too little', 'mode' => 'powerful', 'power_points' => 4]);
    });
    assert_api_error(400, 'bad_request', function () {
        create_room('ann', ['name' => 'None', 'mode' => 'powerful', 'powers_off' => array_keys(\Rungly\Rules\POWERS)]);
    });
    // Powerful rooms show nothing extra, whatever is asked.
    $shown = create_room('ann', ['name' => 'Shown', 'mode' => 'powerful', 'show_racks' => true, 'show_drawn' => true])['table']['room'];
    assert_same([false, false], [$shown['settings']['show_racks'], $shown['settings']['show_drawn']]);
    $old = create_room('ann', ['name' => 'Plain powerful', 'mode' => 'powerful'])['table']['room'];
    assert_same([10, []], [$old['power_points'], $old['powers_off']]);
}

function test_second_draw_discards_the_drawn_card_and_draws_again_once_a_turn(): void
{
    $round = powerful_round(['ann' => range(1, 10), 'bob' => range(11, 20)], [30, 31, 32], [40], ['second' => 1]);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round, $record] = apply_move($round, 'ann', ['type' => 'redraw']);
    assert_same(31, $round['drawn']);
    assert_same([30, 40], $round['discards']);
    assert_same('ann', $round['turn'], 'still my turn');
    assert_same(['redraw', 30, 31], [$record['type'], $record['card_out'], $record['card_in']]);
    assert_refused('no_power', function () use ($round) { apply_move($round, 'ann', ['type' => 'redraw']); });
    [$round] = apply_move($round, 'ann', ['type' => 'discard']);
    assert_same(false, $round['redrawn'], 'again next turn');
}

function test_shuffle_and_redeal_only_before_the_first_move(): void
{
    $round = powerful_round(['ann' => range(1, 10), 'bob' => range(11, 20)], range(21, 59, 2), [60], ['shuffle' => 1, 'redeal' => 1]);
    [$round] = apply_move($round, 'ann', ['type' => 'shuffle']);
    $mine = $round['racks']['ann'];
    sort($mine);
    assert_same(range(1, 10), $mine, 'the same cards');
    assert_same('ann', $round['turn'], 'not a turn');
    assert_refused('no_power', function () use ($round) { apply_move($round, 'ann', ['type' => 'shuffle']); });
    [$round] = apply_move($round, 'ann', ['type' => 'redeal']);
    assert_same(range(21, 39, 2), $round['racks']['ann']);
    assert_same(range(41, 59, 2), array_slice($round['deck'], 0, 10), 'the old rack goes under the deck');
    assert_same(20, count($round['deck']));
    $cards = all_cards($round);
    assert_same(array_merge(range(1, 20), range(21, 59, 2), [60]), $cards, 'every card once');
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'discard']);
    [$round] = apply_move($round, 'bob', ['type' => 'draw']);
    [$round] = apply_move($round, 'bob', ['type' => 'discard']);
    assert_refused('already_moved', function () use ($round) { apply_move($round, 'ann', ['type' => 'redeal']); });
}

function test_shift_from_the_discards_and_take_end_the_turn(): void
{
    $round = powerful_round(['ann' => [10, 2, 4, 6, 8, 12, 14, 16, 18, 1], 'bob' => range(11, 20)], range(21, 30), [31, 32, 33],
        ['shift' => 1, 'pile' => 1, 'take' => 1]);
    [$round] = apply_move($round, 'ann', ['type' => 'shift', 'slot' => 0, 'slot2' => 9]);
    assert_same([1, 2, 4, 6, 8, 12, 14, 16, 18, 10], $round['racks']['ann']);
    assert_same('bob', $round['turn']);
    assert_same(0, $round['powers']['ann']['shift']);
    [$round] = apply_move($round, 'bob', ['type' => 'draw']);
    [$round] = apply_move($round, 'bob', ['type' => 'discard']);
    [$round] = apply_move($round, 'ann', ['type' => 'pile', 'index' => 2, 'slot' => 0]);
    assert_same(32, $round['racks']['ann'][0], 'the card under the top two');
    assert_same([1, 21, 31, 33], $round['discards']);
    [$round] = apply_move($round, 'bob', ['type' => 'draw']);
    [$round] = apply_move($round, 'bob', ['type' => 'discard']);
    [$round] = apply_move($round, 'ann', ['type' => 'take', 'target' => 'bob', 'slot' => 0, 'slot2' => 4]);
    assert_same(15, $round['racks']['ann'][0]);
    assert_same(32, $round['racks']['bob'][4]);
    assert_same('bob', $round['turn']);
    assert_refused('bad_move', function () {
        apply_move(round_with(['ann' => range(1, 10), 'bob' => range(11, 20)], [21], [22]), 'ann', ['type' => 'shift', 'slot' => 0, 'slot2' => 1]);
    });
}

function test_look_shows_the_other_racks_on_my_turn_again_until_it_ends(): void
{
    $round = powerful_round(['ann' => range(1, 10), 'bob' => range(11, 20)], [21, 23, 24], [22], ['look' => 1]);
    assert_refused('not_your_turn', function () use ($round) { look($round, 'bob'); });
    [$round, $racks] = look($round, 'ann');
    assert_same(['bob' => range(11, 20)], $racks);
    assert_same(0, $round['move_no'], 'not a move');
    assert_same(0, $round['powers']['ann']['look']);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round, $racks] = look($round, 'ann');
    assert_same(['bob' => range(11, 20)], $racks, 'again for free on the same turn');
    [$round] = apply_move($round, 'ann', ['type' => 'discard']);
    assert_true(!isset($round['powers']['ann']['looked']), 'the turn ended');
    [$round] = apply_move($round, 'bob', ['type' => 'draw']);
    [$round] = apply_move($round, 'bob', ['type' => 'discard']);
    assert_refused('no_power', function () use ($round) { look($round, 'ann'); });
}

function test_from_the_discards_reaches_the_three_cards_under_the_top(): void
{
    $round = powerful_round(['ann' => range(1, 10), 'bob' => range(11, 20)], [21], [31, 32, 33, 34, 35], ['pile' => 2]);
    assert_refused('no_discard', function () use ($round) { apply_move($round, 'ann', ['type' => 'pile', 'index' => 0, 'slot' => 0]); });
    assert_refused('no_discard', function () use ($round) { apply_move($round, 'ann', ['type' => 'pile', 'index' => 4, 'slot' => 0]); });
    [$next] = apply_move($round, 'ann', ['type' => 'pile', 'index' => 3, 'slot' => 0]);
    assert_same(34, $next['racks']['ann'][0]);
    $short = powerful_round(['ann' => range(1, 10), 'bob' => range(11, 20)], [21], [31], ['pile' => 1]);
    assert_refused('no_discard', function () use ($short) { apply_move($short, 'ann', ['type' => 'pile', 'index' => 1, 'slot' => 0]); });
}

function test_a_powerful_room_buys_the_picks_at_each_deal(): void
{
    fresh_db();
    $code = room_with(['bob'], ['mode' => 'powerful']);
    assert_same('powerful', room_detail('ann', ['code' => $code])['table']['room']['mode']);
    assert_same(['peek' => 1, 'second' => 0, 'shuffle' => 0, 'redeal' => 0, 'shift' => 0, 'pile' => 0, 'take' => 2, 'look' => 0, 'last' => 0],
        set_cart('ann', ['code' => $code, 'cart' => ['peek' => 1, 'take' => 2]])['cart']);
    assert_api_error(409, 'not_powerful', function () {
        $plain = create_room('cat', ['name' => 'Plain'])['table']['room']['code'];
        set_cart('cat', ['code' => $plain, 'cart' => []]);
    });
    $state = start_round('ann', ['code' => $code]);
    assert_same(2, $state['hand']['powers']['take']);
    assert_true(array_key_exists('peek', $state['hand']), 'Peek shows the deck top');
    assert_same(42, count(json_decode(round_row($code)['deck'], true)) + 21, 'two Jokers in the deck');
    rig($code, 'ann', range(1, 10), [30]);
    rig($code, 'bob', range(11, 20), [30]);
    // With Peek, the card bob draws from the deck stays face up for ann (she saw it on top); bob has no Peek.
    move('ann', $code, ['type' => 'draw']);
    move('ann', $code, ['type' => 'discard']);
    $top = room_state((int) find_room($code)['id'], 'ann')['hand']['peek'];
    $bob = move('bob', $code, ['type' => 'draw']);
    assert_same($top, $bob['hand']['drawn']);
    assert_same($top, room_state((int) find_room($code)['id'], 'ann')['hand']['peeked_drawn']);
    assert_true(!array_key_exists('peeked_drawn', $bob['hand']), 'only with Peek');
    move('bob', $code, ['type' => 'discard']);
    assert_true(!array_key_exists('peeked_drawn', room_state((int) find_room($code)['id'], 'ann')['hand']), 'gone once placed');
    $state = move('ann', $code, ['type' => 'take', 'target' => 'bob', 'slot' => 9, 'slot2' => 0]);
    assert_same(1, $state['hand']['powers']['take']);
    assert_same(11, $state['hand']['cards'][9]);
    assert_same(10, room_state((int) find_room($code)['id'], 'bob')['hand']['cards'][0], 'bob got my card');
    assert_same('won', $state['table']['round']['status'], '1 to 9 and 11: a chain of 9');
    assert_api_error(409, 'no_round', function () use ($code) { look_racks('ann', ['code' => $code]); });
    assert_same(2, room_detail('ann', ['code' => $code])['cart']['take'], 'the picks stay for the next round');
}

// ---- Last chance ----

// Ann's rack needs 10 in the top row to be in order (1..9 then 50).
function last_round(array $powers): array
{
    $round = powerful_round([
        'ann' => [1, 2, 3, 4, 5, 6, 7, 8, 9, 50],
        'bob' => [12, 14, 16, 18, 20, 22, 24, 26, 49, 28],
        'cy' => [31, 32, 33, 34, 35, 36, 37, 38, 39, 25],
    ], [10, 41, 42, 43, 44, 45, 46, 47, 11, 13], [40, 30, 29], []);
    foreach ($powers as $uid => $cart) {
        $round['powers'][$uid] = clean_cart($cart);
    }
    return $round;
}

function test_without_last_chances_a_rack_in_order_wins_at_once(): void
{
    $round = last_round([]);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'swap', 'source' => 'drawn', 'slot' => 9]);
    assert_same('won', $round['status']);
    assert_same('ann', $round['winner']);
}

function test_last_chances_skip_players_without_one_and_the_best_rack_in_order_wins(): void
{
    $round = last_round(['cy' => ['last' => 2]]);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'swap', 'source' => 'drawn', 'slot' => 9]);
    assert_same('playing', $round['status'], 'Cy has a last chance');
    assert_same(['ann'], in_order($round));
    assert_same('cy', $round['turn'], 'Bob has none and is skipped');
    assert_refused('last_chances', function () use ($round) {
        apply_move($round, 'cy', ['type' => 'take', 'target' => 'bob', 'slot' => 0, 'slot2' => 0]);
    });
    // Cy draws the 41 and discards it, then takes it back from the pile into the top row: in order.
    [$round] = apply_move($round, 'cy', ['type' => 'draw']);
    [$round] = apply_move($round, 'cy', ['type' => 'discard']);
    assert_same(1, $round['powers']['cy']['last']);
    assert_same('cy', $round['turn'], 'only Cy has a chance left');
    [$round] = apply_move($round, 'cy', ['type' => 'swap', 'source' => 'discard', 'slot' => 9]);
    assert_same(['ann', 'cy'], in_order($round));
    assert_same('won', $round['status'], 'no chances left');
    // Both racks scored as the winner's: Ann 1..10 (50 + a chain of 10, 300 + 75 = 425) beats Cy 31..39, 41 (355).
    assert_same(425, power_score($round['racks']['ann'], 3, true));
    assert_same(355, power_score($round['racks']['cy'], 3, true));
    assert_same('ann', $round['winner']);
    // Cy only beaten, scores as a loser: the chain of 9 at half.
    assert_same(50 + 115, player_score($round, 'cy'));
}

function test_the_player_in_order_may_play_their_own_last_chance_and_breaking_it_brings_normal_play_back(): void
{
    $round = last_round(['ann' => ['last' => 1]]);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'swap', 'source' => 'drawn', 'slot' => 9]);
    assert_same('ann', $round['turn'], 'Ann holds the only last chance');
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'swap', 'source' => 'drawn', 'slot' => 0]);
    assert_same([], in_order($round), '41 at the bottom breaks the order');
    assert_same('playing', $round['status']);
    assert_same('bob', $round['turn'], 'normal play: Bob next');
    assert_same(0, $round['powers']['ann']['last'], 'the used chance is gone');
}

function test_giving_up_ends_every_chance_and_the_round_when_none_are_left(): void
{
    $round = last_round(['bob' => ['last' => 3]]);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'swap', 'source' => 'drawn', 'slot' => 9]);
    assert_same('bob', $round['turn']);
    [$round] = apply_move($round, 'bob', ['type' => 'draw']);
    [$round, $record] = apply_move($round, 'bob', ['type' => 'give_up']);
    assert_same('give_up', $record['type']);
    assert_same(41, $round['discards'][0], 'the drawn card goes on the pile');
    assert_same(0, $round['powers']['bob']['last']);
    assert_same('won', $round['status']);
    assert_same('ann', $round['winner']);
    assert_refused('bad_move', function () {
        apply_move(last_round(['bob' => ['last' => 1]]), 'ann', ['type' => 'give_up']);
    });
}

function test_ending_the_round_during_the_last_chances_scores_them_as_run_out(): void
{
    $round = last_round(['bob' => ['last' => 1]]);
    [$round] = apply_move($round, 'ann', ['type' => 'draw']);
    [$round] = apply_move($round, 'ann', ['type' => 'swap', 'source' => 'drawn', 'slot' => 9]);
    $round = end_round($round);
    assert_same('won', $round['status']);
    assert_same('ann', $round['winner']);
}

function test_the_higher_rack_in_order_wins_and_a_tie_goes_to_the_first(): void
{
    $round = powerful_round(['ann' => [2, 5, 9, 14, 20, 25, 30, 35, 40, 45], 'bob' => range(1, 10)], [], [50], []);
    assert_same('bob', \Rungly\Rules\best_in_order($round, ['ann', 'bob']), 'Bob in order second, with more');
    $round['racks']['bob'] = $round['racks']['ann'];
    assert_same('ann', \Rungly\Rules\best_in_order($round, ['ann', 'bob']), 'a tie: Ann was first');
}

function test_a_joker_is_never_a_number_already_in_the_rack(): void
{
    $rack = [3, 8, 12, 17, 21, 26, 30, 37, 101, 38];
    $values = \Rungly\Rules\resolve_jokers($rack, 3, function (array $r): int {
        return \Rungly\Rules\power_points(\Rungly\Rules\power_parts($r), 3, true);
    });
    assert_true(!in_array($values[8], [3, 8, 12, 17, 21, 26, 30, 37, 38], true), 'not a second 37 or 38');
    assert_same(9, \Rungly\Rules\power_parts($values)['ordered'], 'best: the Joker as 39, then 38 breaks the order');
    assert_same([1, 2, 3, 4], \Rungly\Rules\resolve_jokers([1, 2, 101, 4], 3), 'a gap is still filled');
}

