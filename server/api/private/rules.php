<?php
// The game rules (docs/game-rules.md, docs/backend.md): pure functions, no database, HTTP, clock or globals, so the
// same inputs always give the same result. The API loads a round from MariaDB, calls these, and saves the result.
// PHP 7.4 compatible.
//
// A round is an array:
//   players   uids in seat order (the turn order)
//   seed      the shuffle seed
//   status    'playing', 'won' (a rack was completed) or 'ended' (stopped without a winner)
//   turn      uid whose turn it is; null once the round is over
//   deck      face-down pile, top first
//   discards  discard pile, top first
//   drawn     card drawn this turn and not placed yet, or null
//   racks     uid => 10 cards, left to right
//   move_no   moves made so far
//   winner    uid or null
// A Powerful round (docs/game-rules.md, Powerful mode) also has:
//   powers    uid => powerups left this round (POWERS keys: 0 or 1 for the all-round ones, a count for the others)
//   moved     uid => true once the player has drawn or ended a turn this round
//   redrawn   true when the player whose turn it is has used Second draw this turn
declare(strict_types=1);

namespace Rungly\Rules;

const RACK_SIZE = 10;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
// A rack scoring more than this ends the round: a full ordered rack with 3-4 players, a full ordered rack with a
// run of 3 or more with 2 players (game-rules.md).
const WIN_ABOVE = 50;
// Powerful mode: two Jokers, card numbers above any deck's numbers (they fit the database's card columns).
const JOKERS = [101, 102];
// Powerups and their prices in power points; a player has POWER_BUDGET of them every round.
const POWERS = ['peek' => 4, 'second' => 5, 'shuffle' => 1, 'redeal' => 1, 'shift' => 3, 'pile' => 3, 'take' => 3, 'look' => 2, 'last' => 3];
// These work all round: bought once or not at all. The others are counts, one use each.
const ROUND_POWERS = ['peek', 'second'];
const POWER_BUDGET = 10;
// How many of each a player may buy for a round (2026-12-20): the all-round ones once.
const POWER_LIMITS = ['peek' => 1, 'second' => 1, 'shuffle' => 5, 'redeal' => 3, 'shift' => 4, 'pile' => 3, 'take' => 3, 'look' => 5, 'last' => 3];
// A room's power points each round (chosen when it is made): at least this, at most power_points_max().
const POWER_POINTS_MIN = 5;
// Powerful scoring: the round winner gets 25 for each player in the round.
const WIN_BONUS = 25;
// Moves that end a turn.
const TURN_ENDS = ['swap', 'discard', 'shift', 'pile', 'take'];
// From the discards reaches the cards under the top one, this many (the top card can be taken without a powerup).
const PILE_REACH = 3;

// A move the rules refuse. reason is a short code the API returns and the app translates.
final class RuleError extends \DomainException
{
    /** @var string */
    public $reason;

    public function __construct(string $reason, string $message = '')
    {
        parent::__construct($message !== '' ? $message : $reason);
        $this->reason = $reason;
    }
}

function is_joker(int $card): bool
{
    return $card > 100;
}

// The most power points a room can give: the cost of buying every powerup that is on up to its limit (66 with all on).
function power_points_max(array $off = []): int
{
    $max = 0;
    foreach (POWERS as $key => $price) {
        if (!in_array($key, $off, true)) {
            $max += $price * POWER_LIMITS[$key];
        }
    }
    return $max;
}

// A shop cart, checked: only known powerups, whole numbers up to each one's limit (POWER_LIMITS), at most $budget in
// all. $noLook drops Look (rooms that show every rack), $off drops the powerups the room switched off. Returns the cart
// with every key.
function clean_cart($cart, bool $noLook = false, int $budget = POWER_BUDGET, array $off = []): array
{
    if (!is_array($cart)) {
        throw new RuleError('bad_cart');
    }
    $clean = [];
    $cost = 0;
    foreach (POWERS as $key => $price) {
        $n = $cart[$key] ?? 0;
        if (is_bool($n)) {
            $n = $n ? 1 : 0;
        }
        if (!is_int($n) || $n < 0 || $n > POWER_LIMITS[$key]) {
            throw new RuleError('bad_cart');
        }
        if (($key === 'look' && $noLook) || in_array($key, $off, true)) {
            $n = 0;
        }
        $clean[$key] = $n;
        $cost += $n * $price;
    }
    foreach (array_keys($cart) as $key) {
        if (!array_key_exists($key, POWERS)) {
            throw new RuleError('bad_cart');
        }
    }
    if ($cost > $budget) {
        throw new RuleError('bad_cart');
    }
    return $clean;
}

// Cards 1 to 20 + 10 per player: 40, 50 or 60.
function deck_size(int $players): int
{
    if ($players < MIN_PLAYERS || $players > MAX_PLAYERS) {
        throw new RuleError('bad_player_count', "A round needs 2 to 4 players, not $players.");
    }
    return 20 + 10 * $players;
}

// xorshift32: a small seeded generator made of integer steps only, so a seed gives the same shuffle on every PHP
// version and platform (PHP's own shuffle() has changed between versions). Returns the next state, never 0.
function next_random(int $state): int
{
    $x = $state & 0xFFFFFFFF;
    if ($x === 0) {
        $x = 0x9E3779B9;
    }
    $x ^= ($x << 13) & 0xFFFFFFFF;
    $x ^= $x >> 17;
    $x ^= ($x << 5) & 0xFFFFFFFF;
    return $x & 0xFFFFFFFF;
}

// Fisher-Yates with next_random. The seed is 1 to 2^32-1 (the API takes it from random_int).
function shuffle_cards(array $cards, int $seed): array
{
    $cards = array_values($cards);
    $state = $seed;
    for ($i = count($cards) - 1; $i > 0; $i--) {
        $state = next_random($state);
        $j = $state % ($i + 1);
        $swap = $cards[$i];
        $cards[$i] = $cards[$j];
        $cards[$j] = $swap;
    }
    return $cards;
}

// A new round: shuffle, 10 cards to each player in seat order, one card starts the discards, the rest is the deck.
// $first plays first (the player whose turn it was in the last round); the first seat when null.
// $powers (Powerful mode): uid => clean_cart; the deck gets the Jokers.
function deal(array $players, int $seed, ?string $first = null, ?array $powers = null): array
{
    $players = array_values($players);
    $size = deck_size(count($players));
    foreach ($players as $uid) {
        if (!is_string($uid) || $uid === '') {
            throw new RuleError('bad_player', 'Player ids are non-empty strings.');
        }
    }
    if (count(array_unique($players)) !== count($players)) {
        throw new RuleError('bad_player', 'A player can sit only once.');
    }
    if ($first !== null && !in_array($first, $players, true)) {
        throw new RuleError('bad_player', 'The first player must be in the round.');
    }
    $cards = shuffle_cards($powers === null ? range(1, $size) : array_merge(range(1, $size), JOKERS), $seed);
    $racks = [];
    foreach ($players as $uid) {
        $racks[$uid] = array_splice($cards, 0, RACK_SIZE);
    }
    $discards = array_splice($cards, 0, 1);
    $round = [
        'players' => $players,
        'seed' => $seed,
        'status' => 'playing',
        'turn' => $first ?? $players[0],
        'deck' => $cards,
        'discards' => $discards,
        'drawn' => null,
        'racks' => $racks,
        'move_no' => 0,
        'winner' => null,
    ];
    if ($powers !== null) {
        $round['powers'] = [];
        $round['moved'] = [];
        foreach ($players as $uid) {
            // Already checked against the room's points and switches (game.php cart_view); the limits still hold.
            $round['powers'][$uid] = clean_cart($powers[$uid] ?? [], false, PHP_INT_MAX);
            $round['moved'][$uid] = false;
        }
        $round['redrawn'] = false;
    }
    return $round;
}

function is_powerful(array $round): bool
{
    return isset($round['powers']);
}

// Uses one of the player's powerups (an all-round one stays); refused when they have none left.
function use_power(array $round, string $uid, string $key): array
{
    $left = $round['powers'][$uid][$key] ?? 0;
    if ($left < 1) {
        throw new RuleError('no_power');
    }
    if (!in_array($key, ROUND_POWERS, true)) {
        $round['powers'][$uid][$key] = $left - 1;
    }
    return $round;
}

function check_slot($slot): int
{
    if (!is_int($slot) || $slot < 0 || $slot >= RACK_SIZE) {
        throw new RuleError('bad_slot');
    }
    return $slot;
}

// A won round when $uid's rack now wins. Powerful rounds decide it in settle() (Last chance).
function check_win(array $round, string $uid): array
{
    if (!is_powerful($round) && $round['status'] === 'playing' && score($round['racks'][$uid], count($round['players'])) > WIN_ABOVE) {
        $round['status'] = 'won';
        $round['winner'] = $uid;
    }
    return $round;
}

// Powerful mode, Look: every other rack, on the player's own turn (not a move: nothing else changes). The first
// look uses the powerup up and marks the player's powers 'looked'; until the turn ends, looking again is free.
// [the new round, uid => cards].
function look(array $round, string $uid): array
{
    if ($round['status'] !== 'playing') {
        throw new RuleError('round_over');
    }
    if (!isset($round['racks'][$uid])) {
        throw new RuleError('not_in_round');
    }
    if ($round['turn'] !== $uid) {
        throw new RuleError('not_your_turn');
    }
    if (empty($round['powers'][$uid]['looked'])) {
        $round = use_power($round, $uid, 'look');
        $round['powers'][$uid]['looked'] = true;
    }
    $racks = $round['racks'];
    unset($racks[$uid]);
    return [$round, $racks];
}

// The player after $uid in seat order.
function next_player(array $round, string $uid): string
{
    $players = $round['players'];
    $index = array_search($uid, $players, true);
    if ($index === false) {
        throw new RuleError('not_in_round');
    }
    return $players[($index + 1) % count($players)];
}

// Applies one move by $uid and returns [the new round, the move record for the moves table].
//   ['type' => 'draw']                                  top of the deck (the oldest discard in rounds saved before the
//                                                       deck was turned over, see turn_pile_over)
//   ['type' => 'swap', 'source' => 'drawn', 'slot' => n]    the drawn card into the rack, the rack card to the discards
//   ['type' => 'swap', 'source' => 'discard', 'slot' => n]  the top discard into the rack (only before drawing)
//   ['type' => 'discard']                               the drawn card to the discards
// Powerful mode (each uses a powerup, use_power):
//   ['type' => 'redraw']                                Second draw: the drawn card to the discards, draw again
//   ['type' => 'shuffle'] / ['type' => 'redeal']        before the player's first move: their rack in a new order /
//                                                       their rack under the deck and 10 new cards from the top
//   ['type' => 'shift', 'slot' => a, 'slot2' => b]      two cards of the rack trade places
//   ['type' => 'pile', 'index' => i, 'slot' => n]       the discard i from the top (1 to PILE_REACH: under the top
//                                                       card) into the rack, the rack card on top
//   ['type' => 'take', 'target' => uid, 'slot' => mine, 'slot2' => theirs]   a card of mine and one of theirs trade
//                                                       (not during the last chances)
//   ['type' => 'give_up']                               during the last chances: all my Last chances end, and my turn
// A swap, a discard, a shift, a pile or a take ends the turn. In Classic a move that completes a winning rack ends the
// round in the same move; in Powerful settle() decides (the last chances).
function apply_move(array $round, string $uid, array $move): array
{
    if ($round['status'] !== 'playing') {
        throw new RuleError('round_over');
    }
    if (!isset($round['racks'][$uid])) {
        throw new RuleError('not_in_round');
    }
    if ($round['turn'] !== $uid) {
        throw new RuleError('not_your_turn');
    }
    $type = $move['type'] ?? null;
    $record = ['uid' => $uid, 'type' => $type, 'source' => null, 'slot' => null, 'card_in' => null, 'card_out' => null];
    $powerful = is_powerful($round);
    if (!$powerful && !in_array($type, ['draw', 'swap', 'discard'], true)) {
        throw new RuleError('bad_move');
    }
    if (in_array($type, ['shuffle', 'redeal', 'shift', 'pile', 'take'], true) && $round['drawn'] !== null) {
        throw new RuleError('already_drawn', 'Place or discard the drawn card first.');
    }
    if (in_array($type, ['shuffle', 'redeal'], true) && !empty($round['moved'][$uid])) {
        throw new RuleError('already_moved');
    }

    if ($type === 'draw') {
        if ($round['drawn'] !== null) {
            throw new RuleError('already_drawn');
        }
        if ($round['deck']) {
            $round['drawn'] = array_shift($round['deck']);
            $record['source'] = 'deck';
        } elseif ($round['discards']) {
            // Only in rounds saved before turn_pile_over: the oldest discard (game-rules.md).
            $round['drawn'] = array_pop($round['discards']);
            $record['source'] = 'bottom';
        } else {
            throw new RuleError('nothing_to_draw');
        }
        $record['card_in'] = $round['drawn'];
    } elseif ($type === 'swap') {
        $slot = check_slot($move['slot'] ?? null);
        $source = $move['source'] ?? null;
        if ($source === 'drawn') {
            if ($round['drawn'] === null) {
                throw new RuleError('nothing_drawn');
            }
            $card = $round['drawn'];
            $round['drawn'] = null;
        } elseif ($source === 'discard') {
            if ($round['drawn'] !== null) {
                throw new RuleError('already_drawn', 'Place or discard the drawn card first.');
            }
            if (!$round['discards']) {
                throw new RuleError('no_discard');
            }
            $card = array_shift($round['discards']);
        } else {
            throw new RuleError('bad_move');
        }
        $out = $round['racks'][$uid][$slot];
        $round['racks'][$uid][$slot] = $card;
        array_unshift($round['discards'], $out);
        $record['source'] = $source;
        $record['slot'] = $slot;
        $record['card_in'] = $card;
        $record['card_out'] = $out;
        $round = check_win($round, $uid);
    } elseif ($type === 'discard') {
        if ($round['drawn'] === null) {
            throw new RuleError('nothing_drawn');
        }
        $record['card_out'] = $round['drawn'];
        array_unshift($round['discards'], $round['drawn']);
        $round['drawn'] = null;
    } elseif ($type === 'redraw') {
        if ($round['drawn'] === null) {
            throw new RuleError('nothing_drawn');
        }
        if (!empty($round['redrawn'])) {
            throw new RuleError('no_power');
        }
        if (!$round['deck']) {
            throw new RuleError('nothing_to_draw');
        }
        $round = use_power($round, $uid, 'second');
        array_unshift($round['discards'], $round['drawn']);
        $record['card_out'] = $round['drawn'];
        $round['drawn'] = array_shift($round['deck']);
        $record['card_in'] = $round['drawn'];
        $record['source'] = 'deck';
        $round['redrawn'] = true;
    } elseif ($type === 'shuffle') {
        $round = use_power($round, $uid, 'shuffle');
        $round['racks'][$uid] = shuffle_cards($round['racks'][$uid], next_random(($round['seed'] + 7919 * ($round['move_no'] + 1)) & 0xFFFFFFFF));
        $round = check_win($round, $uid);
    } elseif ($type === 'redeal') {
        if (count($round['deck']) < RACK_SIZE) {
            throw new RuleError('deck_too_small');
        }
        $round = use_power($round, $uid, 'redeal');
        $old = $round['racks'][$uid];
        $round['racks'][$uid] = array_splice($round['deck'], 0, RACK_SIZE);
        $round['deck'] = array_merge($round['deck'], $old);
        $round = check_win($round, $uid);
    } elseif ($type === 'shift') {
        $a = check_slot($move['slot'] ?? null);
        $b = check_slot($move['slot2'] ?? null);
        if ($a === $b) {
            throw new RuleError('bad_slot');
        }
        $round = use_power($round, $uid, 'shift');
        $rack = $round['racks'][$uid];
        [$rack[$a], $rack[$b]] = [$rack[$b], $rack[$a]];
        $round['racks'][$uid] = $rack;
        $record['slot'] = $a;
        $round = check_win($round, $uid);
    } elseif ($type === 'pile') {
        $slot = check_slot($move['slot'] ?? null);
        $index = $move['index'] ?? null;
        if (!is_int($index) || $index < 1 || $index > PILE_REACH || $index >= count($round['discards'])) {
            throw new RuleError('no_discard');
        }
        $round = use_power($round, $uid, 'pile');
        $card = $round['discards'][$index];
        array_splice($round['discards'], $index, 1);
        $out = $round['racks'][$uid][$slot];
        $round['racks'][$uid][$slot] = $card;
        array_unshift($round['discards'], $out);
        $record['source'] = 'discard';
        $record['slot'] = $slot;
        $record['card_in'] = $card;
        $record['card_out'] = $out;
        $round = check_win($round, $uid);
    } elseif ($type === 'take') {
        $mine = check_slot($move['slot'] ?? null);
        $theirs = check_slot($move['slot2'] ?? null);
        $target = $move['target'] ?? null;
        if (!is_string($target) || $target === $uid || !isset($round['racks'][$target])) {
            throw new RuleError('bad_player');
        }
        if (in_order($round)) {
            throw new RuleError('last_chances');
        }
        $round = use_power($round, $uid, 'take');
        $card = $round['racks'][$target][$theirs];
        $round['racks'][$target][$theirs] = $round['racks'][$uid][$mine];
        $round['racks'][$uid][$mine] = $card;
        $record['slot'] = $mine;
        $round = check_win($round, $uid);
        $round = check_win($round, $target);
    } elseif ($type === 'give_up') {
        if (!in_order($round)) {
            throw new RuleError('bad_move');
        }
        if ($round['drawn'] !== null) {
            $record['card_out'] = $round['drawn'];
            array_unshift($round['discards'], $round['drawn']);
            $round['drawn'] = null;
        }
        $round['powers'][$uid]['last'] = 0;
    } else {
        throw new RuleError('bad_move');
    }

    if ($powerful && !in_array($type, ['shuffle', 'redeal', 'give_up'], true)) {
        $round['moved'][$uid] = true;
    }
    if ($powerful) {
        $round = settle($round, $uid, $type, $type === 'take' ? $move['target'] : null);
    } elseif ($round['status'] === 'won') {
        $round['turn'] = null;
    } elseif (in_array($type, TURN_ENDS, true)) {
        $round['turn'] = next_player($round, $uid);
        $round = turn_pile_over($round);
        if ($powerful) {
            $round['redrawn'] = false;
            unset($round['powers'][$uid]['looked']);
        }
    }
    $round['move_no']++;
    $record['move_no'] = $round['move_no'];
    return [$round, $record];
}

// ---- Last chance (Powerful; game-rules.md) ----
// When a rack gets in order and someone (its owner too) holds Last chance, the round goes on: only players with a
// chance left get turns, each turn uses one, Take a card is off. A move that breaks the last rack in order brings
// normal play back. When no chances are left, the best rack in order (scored as the winner) wins; a tie goes to the
// one in order first. Each player's powers carry 'in_order': a stamp of when the rack got in order.

// The players whose racks are in order, in the order they got there.
function in_order(array $round): array
{
    $stamps = [];
    foreach ($round['players'] as $uid) {
        if (isset($round['powers'][$uid]['in_order'])) {
            $stamps[$uid] = (int) $round['powers'][$uid]['in_order'];
        }
    }
    asort($stamps);
    return array_map('strval', array_keys($stamps));
}

// The next player after $uid in seat order with a Last chance left ($uid itself last); null when nobody has one.
function next_holder(array $round, string $uid): ?string
{
    $players = $round['players'];
    $index = array_search($uid, $players, true);
    $n = count($players);
    for ($k = 1; $k <= $n; $k++) {
        $p = $players[($index + $k) % $n];
        if (($round['powers'][$p]['last'] ?? 0) > 0) {
            return $p;
        }
    }
    return null;
}

// The best rack in order, each scored as the winner's; on a tie the one in order first.
function best_in_order(array $round, array $order): string
{
    $best = null;
    $top = -1;
    foreach ($order as $uid) {
        $points = power_score($round['racks'][$uid], count($round['players']), true);
        if ($points > $top) {
            $best = $uid;
            $top = $points;
        }
    }
    return $best;
}

// After a Powerful move: who is in order, whether the turn ends and whose it is, or the round's winner. Only the
// racks a move changed are checked ($uid's, and $target's for a Take), as in Classic.
function settle(array $round, string $uid, string $type, ?string $target = null): array
{
    $count = count($round['players']);
    $phase = in_order($round) !== [];
    $changed = in_array($type, ['swap', 'shuffle', 'redeal', 'shift', 'pile', 'take'], true) ? array_filter([$uid, $target]) : [];
    foreach ($changed as $k => $p) {
        if (score($round['racks'][$p], $count) <= WIN_ABOVE) {
            unset($round['powers'][$p]['in_order']);
        } elseif (!isset($round['powers'][$p]['in_order'])) {
            // The mover first when a Take puts two racks in order at once.
            $round['powers'][$p]['in_order'] = ($round['move_no'] + 1) * 10 + $k;
        }
    }
    $order = in_order($round);
    // A move that puts a rack in order ends the turn, so the last chances start with the next player.
    $ends = in_array($type, TURN_ENDS, true) || $type === 'give_up' || ($order && !$phase);
    if (!$ends) {
        return $round;
    }
    if ($phase && ($round['powers'][$uid]['last'] ?? 0) > 0) {
        $round['powers'][$uid]['last']--;
    }
    $round['redrawn'] = false;
    unset($round['powers'][$uid]['looked']);
    if ($order) {
        $next = next_holder($round, $uid);
        if ($next === null) {
            $round['status'] = 'won';
            $round['winner'] = best_in_order($round, $order);
            $round['turn'] = null;
            return $round;
        }
        $round['turn'] = $next;
    } else {
        $round['turn'] = next_player($round, $uid);
    }
    return turn_pile_over($round);
}

// When a turn ends with the deck empty, the discards under the top card are turned over into a new deck, not
// shuffled: the oldest discard is drawn first (game-rules.md). The top card stays as the discard pile.
function turn_pile_over(array $round): array
{
    if (!$round['deck'] && count($round['discards']) > 1) {
        $round['deck'] = array_reverse(array_slice($round['discards'], 1));
        $round['discards'] = [$round['discards'][0]];
    }
    return $round;
}

// Stops a round without a winner (the organizer's "end round"). A drawn card goes back on the discards.
function end_round(array $round): array
{
    if ($round['status'] !== 'playing') {
        throw new RuleError('round_over');
    }
    if ($round['drawn'] !== null) {
        array_unshift($round['discards'], $round['drawn']);
        $round['drawn'] = null;
    }
    $round['turn'] = null;
    // During the last chances: scored as if they had run out.
    $order = is_powerful($round) ? in_order($round) : [];
    if ($order) {
        $round['status'] = 'won';
        $round['winner'] = best_in_order($round, $order);
        return $round;
    }
    $round['status'] = 'ended';
    return $round;
}

// A rack's score (game-rules.md): 5 per card from the left while each is higher than the one before; a bonus only
// for a full ordered rack, by its longest run of consecutive numbers. Same results as the 2023 PHP score().
// A Joker counts as the number that scores best (resolve_jokers).
function score(array $cards, int $players): int
{
    return plain_score(resolve_jokers($cards, $players), $players);
}

// The rack with each Joker replaced by the number (1 to the deck's highest) that gives the best score; on a tie the
// lowest number. A Joker is a real number: never one already in the rack (2026-12-20), so 37, Joker, 38 can't be in
// order. Without Jokers the rack itself.
function resolve_jokers(array $cards, int $players, ?callable $points = null): array
{
    $points = $points ?? function (array $rack) use ($players): int {
        return plain_score($rack, $players);
    };
    $slots = [];
    foreach ($cards as $i => $card) {
        if (is_joker($card)) {
            $slots[] = $i;
        }
    }
    if (!$slots) {
        return $cards;
    }
    $size = 20 + 10 * $players;
    $best = null;
    $bestScore = -1;
    $try = function (array $rack, int $k) use (&$try, &$best, &$bestScore, $slots, $size, $points): void {
        if ($k === count($slots)) {
            $got = $points($rack);
            if ($got > $bestScore) {
                $bestScore = $got;
                $best = $rack;
            }
            return;
        }
        for ($v = 1; $v <= $size; $v++) {
            if (in_array($v, $rack, true)) {
                continue;
            }
            $rack[$slots[$k]] = $v;
            $try($rack, $k + 1);
        }
    };
    $try($cards, 0);
    return $best;
}

function plain_score(array $cards, int $players): int
{
    $last = -1;
    $ordered = 0;
    $longest = 1;
    $run = 1;
    foreach ($cards as $card) {
        if ($card <= $last) {
            break;
        }
        if ($card === $last + 1) {
            $run++;
        } else {
            if ($run > $longest) {
                $longest = $run;
            }
            $run = 1;
        }
        if ($run > $longest) {
            $longest = $run;
        }
        $last = $card;
        $ordered++;
    }
    $points = $ordered * 5;
    if ($ordered !== RACK_SIZE) {
        return $points;
    }
    if ($players === 2) {
        // Bonus only for a run of 3 or more: 25, doubling with each extra card.
        return $points + ($longest > 2 ? 25 * 2 ** ($longest - 3) : 0);
    }
    // 25 for the full rack, plus 25 * 2^(run - 2) for a run of 3 or more.
    return $points + 25 * (($longest > 2 ? 2 ** ($longest - 2) : 0) + 1);
}

// ---- Powerful scoring (game-rules.md, Powerful mode) ----
// Per ordered card from the left, for everyone: the deck's size / 10 (row_points: 4, 5 or 6; changed 2026-12-20 from 5); every chain of 3 or more next numbers anywhere in the rack, priced
// by chain_points: in full for the round's winner, half for everyone else; the winner also gets WIN_BONUS per player.
// Whether the rack wins is still the Classic test (check_win).

// A chain's price for the winner: 20 for 3 cards, then 10, 20, 30... more for each card more (20, 30, 50, 80...).
// Always even, so half is a whole number.
function chain_points(int $length): int
{
    return $length < 3 ? 0 : 20 + 5 * ($length - 3) * ($length - 2);
}

// A rack without Jokers: ['ordered' => cards in order from the left, 'chains' => lengths of its chains, bottom first].
function power_parts(array $cards): array
{
    $ordered = 0;
    $last = -1;
    foreach ($cards as $card) {
        if ($card <= $last) {
            break;
        }
        $last = $card;
        $ordered++;
    }
    $chains = [];
    $start = 0;
    $n = count($cards);
    for ($i = 1; $i <= $n; $i++) {
        if ($i < $n && $cards[$i] === $cards[$i - 1] + 1) {
            continue;
        }
        if ($i - $start >= 3) {
            $chains[] = $i - $start;
        }
        $start = $i;
    }
    return ['ordered' => $ordered, 'chains' => $chains];
}

// Points for each card in order from the left in a Powerful rack: a tenth of the deck (2 players 4, 3 players 5, 4 players 6).
function row_points(int $players): int
{
    return intdiv(deck_size($players), 10);
}

function power_points(array $parts, int $players, bool $won): int
{
    $points = $parts['ordered'] * row_points($players);
    foreach ($parts['chains'] as $length) {
        $points += $won ? chain_points($length) : intdiv(chain_points($length), 2);
    }
    return $points + ($won ? WIN_BONUS * $players : 0);
}

// A Powerful rack's score; a Joker counts as the number that scores best (resolve_jokers).
function power_score(array $cards, int $players, bool $won): int
{
    $points = function (array $rack) use ($players, $won): int {
        return power_points(power_parts($rack), $players, $won);
    };
    return $points(resolve_jokers($cards, $players, $points));
}

// $uid's score for the round's rack. In a Powerful round still playing: what they get if someone else wins now.
function player_score(array $round, string $uid): int
{
    $count = count($round['players']);
    if (!is_powerful($round)) {
        return score($round['racks'][$uid], $count);
    }
    return power_score($round['racks'][$uid], $count, ($round['winner'] ?? null) === $uid);
}

// Every player's score for the round's racks, in seat order.
function round_scores(array $round): array
{
    $scores = [];
    foreach ($round['players'] as $uid) {
        $scores[$uid] = player_score($round, (string) $uid);
    }
    return $scores;
}

// The match winner: the highest total at or above the target; on a tie the earlier seat ($totals in seat order).
function match_winner(array $totals, int $target): ?string
{
    $winner = null;
    $best = -1;
    foreach ($totals as $uid => $total) {
        if ($total >= $target && $total > $best) {
            $winner = (string) $uid;
            $best = $total;
        }
    }
    return $winner;
}
