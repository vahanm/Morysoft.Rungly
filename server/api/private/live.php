<?php
// The views each player may see (docs/backend.md, live channel), and publishing them. The same views are the API's
// answers, so the app shows the same thing whether it reads Firebase or the API.
// Never in a view: the deck order (unless the room shows it), another player's rack (unless the room shows racks or
// the round is over), another player's drawn card (unless the room shows it).
declare(strict_types=1);

use function Rungly\Rules\in_order;
use function Rungly\Rules\player_score;
use function Rungly\Rules\power_score;
use const Rungly\Rules\PILE_REACH;

// Everything the views need about a room, read from the database.
function room_data(int $roomId): array
{
    $room = one('SELECT * FROM rooms WHERE id = ?', [$roomId]);
    $round = $room['current_round_id'] === null ? null : load_round((int) $room['current_round_id']);
    $match = $round === null ? null : one('SELECT * FROM matches WHERE id = ?', [(int) $round['row']['match_id']]);
    $totals = [];
    if ($match !== null) {
        foreach (rows('SELECT h.uid, SUM(h.score) AS total FROM round_hands h JOIN rounds r ON r.id = h.round_id
                WHERE r.match_id = ? AND h.score IS NOT NULL GROUP BY h.uid', [(int) $match['id']]) as $row) {
            $totals[$row['uid']] = (int) $row['total'];
        }
    }
    return ['room' => $room, 'members' => active_members($roomId), 'round' => $round, 'match' => $match, 'totals' => $totals];
}

// What everyone in the room sees.
function table_view(array $data): array
{
    $room = $data['room'];
    $settings = [];
    foreach (array_keys(SETTINGS) as $key) {
        $settings[$key] = (bool) $room[$key];
    }
    $seats = [];
    foreach ($data['members'] as $member) {
        $seats[] = [
            'uid' => $member['uid'],
            'seat' => (int) $member['seat'],
            'name' => $member['name'],
            'emoji' => $member['emoji'],
            'total' => $data['totals'][$member['uid']] ?? 0,
        ];
    }
    $view = [
        'room' => [
            'code' => $room['code'],
            'name' => $room['name'],
            'organizer' => $room['organizer_uid'],
            'max_players' => (int) $room['max_players'],
            'target_score' => (int) $room['target_score'],
            'closed' => $room['closed_at'] !== null,
            'settings' => $settings,
            'mode' => $room['mode'],
        ],
        'seats' => $seats,
        'match' => null,
        'round' => null,
    ];
    // Powerful rooms: the power points each round and the powerups switched off (game.php room_powers).
    if ($room['mode'] === 'powerful') {
        [$points, $off] = room_powers($room);
        $view['room']['power_points'] = $points;
        $view['room']['powers_off'] = $off;
    }
    if ($data['match'] !== null) {
        $view['match'] = ['number' => (int) $data['match']['number'], 'winner' => $data['match']['winner_uid']];
    }
    $round = $data['round'];
    if ($round === null) {
        return $view;
    }
    $over = $round['status'] !== 'playing';
    // Last chance: once a rack is in order, everyone sees whose racks are in order (and their score as the winner)
    // and who has chances left; before that nobody sees who bought it.
    $order = !$over && isset($round['powers']) ? in_order($round) : [];
    $players = [];
    foreach ($round['players'] as $uid) {
        $player = ['cards' => count($round['racks'][$uid])];
        if ($order) {
            $player['last'] = (int) ($round['powers'][$uid]['last'] ?? 0);
            if (in_array((string) $uid, $order, true)) {
                $player['in_order'] = array_search((string) $uid, $order, true) + 1;
                $player['if_won'] = power_score($round['racks'][$uid], count($round['players']), true);
            }
        }
        if ($settings['show_scores'] || $over) {
            $player['score'] = player_score($round, (string) $uid);
        }
        if ($settings['show_racks'] || $over) {
            $player['rack'] = $round['racks'][$uid];
        }
        $players[$uid] = $player;
    }
    $view['round'] = [
        'number' => (int) $round['row']['number'],
        'status' => $round['status'],
        'move_no' => $round['move_no'],
        'turn' => $round['turn'],
        'winner' => $round['winner'],
        'deck_size' => (int) $round['row']['deck_size'],
        'deck_count' => count($round['deck']),
        'discard_top' => $round['discards'][0] ?? null,
        'has_drawn' => $round['drawn'] !== null,
        'players' => $players,
    ];
    if ($order) {
        $view['round']['last_chances'] = true;
    }
    // The last move's kind (no cards), so the other phones can show it: drawn, discarded, or swapped from where.
    if ($round['move_no'] > 0) {
        $last = one('SELECT uid, type, source FROM moves WHERE round_id = ? AND move_no = ?', [(int) $round['row']['id'], $round['move_no']]);
        if ($last !== null) {
            $view['round']['last_move'] = ['uid' => $last['uid'], 'type' => $last['type'], 'source' => $last['source']];
        }
    }
    // A finished round: each player's turns (moves that end a turn) and who plays first in the next round.
    if ($over) {
        $turns = [];
        foreach ($round['players'] as $uid) {
            $turns[$uid] = 0;
        }
        foreach (rows('SELECT uid, COUNT(*) AS n FROM moves WHERE round_id = ? AND type IN ' . TURN_TYPES_SQL . ' GROUP BY uid', [(int) $round['row']['id']]) as $row) {
            $turns[$row['uid']] = (int) $row['n'];
        }
        $view['round']['turns'] = $turns;
        if ($data['members']) {
            $view['round']['next_first'] = first_player($room, $data['members']);
        }
    }
    if ($settings['show_drawn'] && $round['drawn'] !== null) {
        $view['round']['drawn'] = $round['drawn'];
    }
    if ($settings['show_discards']) {
        $view['round']['discards'] = $round['discards'];
    }
    if ($settings['show_deck']) {
        $view['round']['deck'] = $round['deck'];
    }
    return $view;
}

// What only $uid sees: their rack, its score and the card they drew. Null when they are not in the round.
function hand_view(array $data, string $uid): ?array
{
    $round = $data['round'];
    if ($round === null || !isset($round['racks'][$uid])) {
        return null;
    }
    $hand = [
        'cards' => $round['racks'][$uid],
        'score' => player_score($round, $uid),
        'drawn' => $round['turn'] === $uid ? $round['drawn'] : null,
    ];
    // Powerful: the powerups left, whether the player has moved, Second draw used this turn, the deck's top card
    // with Peek, and the top of the discard pile (the top card and the PILE_REACH under it) while From the discards is
    // left in a room that hides the pile.
    if (isset($round['powers'])) {
        $powers = $round['powers'][$uid];
        $hand['powers'] = $powers;
        $hand['moved'] = !empty($round['moved'][$uid]);
        $hand['redrawn'] = $round['turn'] === $uid && !empty($round['redrawn']);
        if (!empty($powers['peek']) && $round['status'] === 'playing') {
            $hand['peek'] = $round['deck'][0] ?? null;
            // The card another player drew from the deck was the top card Peek showed: it stays face up.
            if ($round['drawn'] !== null && $round['turn'] !== $uid && isset($round['row']['id'])) {
                $last = one('SELECT type, source FROM moves WHERE round_id = ? AND move_no = ?', [(int) $round['row']['id'], $round['move_no']]);
                if ($last !== null && $last['type'] === 'draw' && $last['source'] === 'deck') {
                    $hand['peeked_drawn'] = $round['drawn'];
                }
            }
        }
        if (($powers['pile'] ?? 0) > 0 && !$data['room']['show_discards']) {
            $hand['discards'] = array_slice($round['discards'], 0, PILE_REACH + 1);
        }
    }
    return $hand;
}

// Who sends the views: firebase_live_write (firebase.php) when Firebase is configured, nothing otherwise. Tests
// may set their own writer to see what would be sent. A writer gets (room data, table view, hand views by uid).
function live_writer(?callable $writer = null, bool $reset = false): ?callable
{
    static $current = null;
    if ($writer !== null || $reset) {
        $current = $writer;
    }
    if ($current !== null) {
        return $current;
    }
    return firebase_settings() !== null ? 'firebase_live_write' : null;
}

// Sends the room's whole live state (so any later publish repairs an earlier failed one). A failure never undoes
// the change that was saved: it is logged, live_move_no stays behind, and the next publish of the room sends it.
function publish_room(int $roomId): void
{
    $writer = live_writer();
    if ($writer === null) {
        return;
    }
    $data = room_data($roomId);
    $hands = [];
    foreach ($data['round']['players'] ?? [] as $uid) {
        $hands[$uid] = hand_view($data, $uid);
    }
    try {
        $writer($data, table_view($data), $hands);
    } catch (Throwable $e) {
        error_log('rungly live: room ' . $data['room']['code'] . ': ' . $e->getMessage());
        return;
    }
    if ($data['round'] !== null) {
        q('UPDATE rounds SET live_move_no = ? WHERE id = ?', [$data['round']['move_no'], (int) $data['round']['row']['id']]);
    }
}

// Publishes again when the last publish of the room's round failed (live_move_no behind move_no).
function republish_if_behind(array $room): void
{
    $round = latest_round($room);
    if ($round !== null && (int) $round['live_move_no'] < (int) $round['move_no'] && live_writer() !== null) {
        publish_room((int) $room['id']);
    }
}
