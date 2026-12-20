<?php
// Backend v2 tables (docs/backend.md). ensure_schema() in db.php creates what is missing: a new table, column or
// index here is added on the next run. Never rename or drop a column here; add a new one instead.
// 'AUTO' is an auto-increment primary key (BIGINT); columns that point to one are BIGINT UNSIGNED.
// 'primary' is a primary key of several columns; 'unique' and 'indexes' map an index name to its columns.
// Times are UTC DATETIME. Lists of cards are JSON arrays in TEXT columns.
// Raise SCHEMA_VERSION with every change here: the first API request after the deploy then updates the tables.
declare(strict_types=1);

const SCHEMA_VERSION = '3';

const SCHEMA = [
    // One row per Firebase account that has used the game. The email stays in Firebase Auth.
    'players' => [
        'columns' => [
            'uid' => 'VARCHAR(128) NOT NULL PRIMARY KEY',
            'name' => 'VARCHAR(40) NOT NULL',
            'emoji' => 'VARCHAR(16) NULL',
            'created_at' => 'DATETIME NOT NULL',
            'last_seen_at' => 'DATETIME NOT NULL',
            // Push notifications (docs/push.md): the events the player wants, comma-separated, from PUSH_EVENTS
            // (push.php); '' for none. Push is off on a device without a token.
            'notify' => "VARCHAR(64) NOT NULL DEFAULT 'turn'",
        ],
    ],
    // code: random invite code, used in the invite link and as the Firebase key of the room's live view.
    'rooms' => [
        'columns' => [
            'id' => 'AUTO',
            'code' => 'CHAR(12) NOT NULL',
            'name' => 'VARCHAR(60) NOT NULL',
            'organizer_uid' => 'VARCHAR(128) NOT NULL',
            'max_players' => 'TINYINT UNSIGNED NOT NULL DEFAULT 4',
            'show_deck' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'show_drawn' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'show_discards' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'show_racks' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'show_scores' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'target_score' => 'SMALLINT UNSIGNED NOT NULL DEFAULT 500',
            // 'classic' or 'powerful' (Jokers and powerups, docs/game-rules.md), chosen when the room is made.
            'mode' => "VARCHAR(10) NOT NULL DEFAULT 'classic'",
            // Powerful rooms (2026-12-20): power points each round, and the powerups switched off (comma-separated
            // keys). Old rooms: 10 and none off.
            'power_points' => 'TINYINT UNSIGNED NOT NULL DEFAULT 10',
            'powers_off' => "VARCHAR(80) NOT NULL DEFAULT ''",
            'current_round_id' => 'BIGINT UNSIGNED NULL',
            'created_at' => 'DATETIME NOT NULL',
            'closed_at' => 'DATETIME NULL',
        ],
        'unique' => [
            'rooms_code' => ['code'],
        ],
        'indexes' => [
            'rooms_organizer' => ['organizer_uid'],
        ],
    ],
    // Members in seat order; the turn order follows the seats. left_at keeps them in the history.
    'room_players' => [
        'columns' => [
            'room_id' => 'BIGINT UNSIGNED NOT NULL',
            'uid' => 'VARCHAR(128) NOT NULL',
            'seat' => 'TINYINT UNSIGNED NOT NULL',
            'joined_at' => 'DATETIME NOT NULL',
            'left_at' => 'DATETIME NULL',
            // Powerful rooms: the powerups the player picked (JSON, rules.php clean_cart), bought at each deal.
            'cart' => 'TEXT NULL',
        ],
        'primary' => ['room_id', 'uid'],
        'unique' => [
            'room_players_seat' => ['room_id', 'seat'],
        ],
        'indexes' => [
            'room_players_uid' => ['uid'],
        ],
    ],
    // Rounds played to the room's target score.
    'matches' => [
        'columns' => [
            'id' => 'AUTO',
            'room_id' => 'BIGINT UNSIGNED NOT NULL',
            'number' => 'SMALLINT UNSIGNED NOT NULL',
            'started_at' => 'DATETIME NOT NULL',
            'ended_at' => 'DATETIME NULL',
            'winner_uid' => 'VARCHAR(128) NULL',
        ],
        'unique' => [
            'matches_room_number' => ['room_id', 'number'],
        ],
    ],
    // One deal. deck never leaves the server (unless the room shows it). move_no counts the moves; the app sends
    // the number it saw and a stale or repeated move is refused. live_move_no: the last move written to Firebase.
    // seed: the shuffle seed (rules.php), so a round can be replayed from its moves.
    'rounds' => [
        'columns' => [
            'id' => 'AUTO',
            'match_id' => 'BIGINT UNSIGNED NOT NULL',
            'room_id' => 'BIGINT UNSIGNED NOT NULL',
            'number' => 'SMALLINT UNSIGNED NOT NULL',
            'players' => 'TINYINT UNSIGNED NOT NULL',
            'deck_size' => 'TINYINT UNSIGNED NOT NULL',
            'seed' => 'INT UNSIGNED NOT NULL',
            'status' => 'VARCHAR(10) NOT NULL',
            'turn_uid' => 'VARCHAR(128) NULL',
            'move_no' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'deck' => 'TEXT NOT NULL',
            'discards' => 'TEXT NOT NULL',
            'drawn' => 'TINYINT UNSIGNED NULL',
            'winner_uid' => 'VARCHAR(128) NULL',
            'live_move_no' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            // 'classic' or 'powerful'; redrawn: Second draw used in the turn in play (rules.php).
            'mode' => "VARCHAR(10) NOT NULL DEFAULT 'classic'",
            'redrawn' => 'TINYINT(1) NOT NULL DEFAULT 0',
            'started_at' => 'DATETIME NOT NULL',
            'ended_at' => 'DATETIME NULL',
        ],
        'unique' => [
            'rounds_match_number' => ['match_id', 'number'],
        ],
        'indexes' => [
            'rounds_room_status' => ['room_id', 'status'],
        ],
    ],
    // Each player's rack: current while the round is played, final after. score is set when the round ends.
    'round_hands' => [
        'columns' => [
            'round_id' => 'BIGINT UNSIGNED NOT NULL',
            'uid' => 'VARCHAR(128) NOT NULL',
            'seat' => 'TINYINT UNSIGNED NOT NULL',
            'cards' => 'TEXT NOT NULL',
            'score' => 'SMALLINT UNSIGNED NULL',
            // Powerful rounds: powerups left (JSON) and whether the player has moved yet (rules.php).
            'powers' => 'TEXT NULL',
            'moved' => 'TINYINT(1) NOT NULL DEFAULT 0',
        ],
        'primary' => ['round_id', 'uid'],
    ],
    // Every move (rules.php apply_move records them): history, replays and disputes.
    'moves' => [
        'columns' => [
            'round_id' => 'BIGINT UNSIGNED NOT NULL',
            'move_no' => 'INT UNSIGNED NOT NULL',
            'uid' => 'VARCHAR(128) NOT NULL',
            'type' => 'VARCHAR(8) NOT NULL',
            'source' => 'VARCHAR(8) NULL',
            'slot' => 'TINYINT UNSIGNED NULL',
            'card_in' => 'TINYINT UNSIGNED NULL',
            'card_out' => 'TINYINT UNSIGNED NULL',
            'at' => 'DATETIME NOT NULL',
        ],
        'primary' => ['round_id', 'move_no'],
    ],
    // FCM registration tokens, one per device and browser (docs/push.md). lang: the app's language on that device,
    // for the notification text. seen_at: the last register; tokens not seen for 60 days are removed.
    'push_tokens' => [
        'columns' => [
            'token' => 'VARCHAR(255) NOT NULL PRIMARY KEY',
            'uid' => 'VARCHAR(128) NOT NULL',
            'lang' => 'VARCHAR(5) NOT NULL',
            'created_at' => 'DATETIME NOT NULL',
            'seen_at' => 'DATETIME NOT NULL',
        ],
        'indexes' => [
            'push_tokens_uid' => ['uid'],
            'push_tokens_seen' => ['seen_at'],
        ],
    ],
    // Small values the code keeps (schema version, last cleanup).
    'meta' => [
        'columns' => [
            'name' => 'VARCHAR(32) NOT NULL PRIMARY KEY',
            'value' => 'VARCHAR(255) NOT NULL',
        ],
    ],
];
