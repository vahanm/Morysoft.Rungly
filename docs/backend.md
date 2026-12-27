# Backend design (v2)

Status: **design approved 2026-12-13; being built on `main` (on `feature/backend-v2` until 2026-12-14).** Done: the tables
(`server/api/private/schema.php`), the rules module (`rules.php`), the API endpoints (`server/api/v1/`, service in
`game.php`, views in `live.php`), the Firebase writer and account deletion (`firebase.php`), the database rules
(`database.rules.json`), with tests (`npm run test:server`), and the app (`app/`). On the test site since 2026-12-14
(`studio.mory-soft.com/rungly/dev/`); not in production, where the live game still uses the 2023 API
(`architecture.md`). No import of the old data (the user's decision, 2026-12-14).
Decisions behind it: `decisions.md` (2026-12-13).

## Principle
- **MariaDB (PHP on the studio host) is the master copy** of everything: players, rooms, members, matches, rounds,
  racks, the deck, moves and history. The rules run only there.
- **Firebase Realtime Database is a live channel only** for games in play: PHP writes what each player may see after
  every change, players' apps only read it. It holds nothing that cannot be rebuilt from MariaDB, and never the deck order
  or another player's rack (unless the room shows racks).
- **Firebase Auth stays for login** (email and password, existing accounts keep working). PHP checks the Firebase ID
  token on every request; the Firebase uid is the player id in MariaDB.
- No Cloud Functions, so Firebase's free (Spark) plan is enough.

```
app ──POST /api/v1/move.php (Bearer ID token)──► PHP ──transaction──► MariaDB (master copy)
 ▲                                                  │
 │ live reads (own room table, own rack)            └─one multi-path PATCH──► Firebase RTDB  live/…
 └──────────────────────────────────────────────────────────────────────────────┘
```

## MariaDB tables
InnoDB, `utf8mb4`, times in UTC (`DATETIME`). PHP 7.4 compatible, as the studio backend. Cards are numbers 1–60;
lists of cards are JSON arrays in `TEXT` columns (small, always read whole). Schema style as in the studio backend
(`Morysoft.Studio/site/server/api/private/schema.php`): add columns, never rename or drop. The code is
`server/api/private/schema.php`; `ensure_schema()` (`db.php`) creates what is missing and is safe to run again.
Auto-increment ids are `BIGINT UNSIGNED`, as are the columns that point to them.

### `players`: one row per Firebase account that has used the game
| Column | Type | Notes |
|---|---|---|
| `uid` | `VARCHAR(128) NOT NULL PRIMARY KEY` | Firebase uid (`sub` of the ID token) |
| `name` | `VARCHAR(40) NOT NULL` | display name; default "Player" + 4 digits |
| `emoji` | `VARCHAR(16) NULL` | avatar emoji code |
| `created_at` | `DATETIME NOT NULL` | |
| `last_seen_at` | `DATETIME NOT NULL` | updated at most once an hour |

The email stays in Firebase Auth only; MariaDB never stores it.

### `rooms`
| Column | Type | Notes |
|---|---|---|
| `id` | `INT UNSIGNED AUTO_INCREMENT PRIMARY KEY` | internal |
| `code` | `CHAR(12) NOT NULL UNIQUE` | random (`random_bytes`, base32): invite link `?join={code}` and the Firebase key |
| `name` | `VARCHAR(60) NOT NULL` | |
| `organizer_uid` | `VARCHAR(128) NOT NULL` | |
| `max_players` | `TINYINT UNSIGNED NOT NULL DEFAULT 4` | 2–4 |
| `show_deck` | `TINYINT(1) NOT NULL DEFAULT 0` | room settings (were `show_closed_cards` …) |
| `show_drawn` | `TINYINT(1) NOT NULL DEFAULT 1` | others see the drawn card. The API's defaults for all five are off since 2026-12-16 (`game.php` `SETTINGS`); the column defaults are never used |
| `show_discards` | `TINYINT(1) NOT NULL DEFAULT 1` | the whole discard pile, not only its top |
| `show_racks` | `TINYINT(1) NOT NULL DEFAULT 0` | others' racks |
| `show_scores` | `TINYINT(1) NOT NULL DEFAULT 1` | others' round scores |
| `target_score` | `SMALLINT UNSIGNED NOT NULL DEFAULT 500` | match target |
| `mode` | `VARCHAR(10) NOT NULL DEFAULT 'classic'` | `classic` or `powerful` (2026-12-15, `game-rules.md`) |
| `power_points` | `TINYINT UNSIGNED NOT NULL DEFAULT 10` | Powerful: power points each round, 5 to `power_points_max()` (2026-12-20; `room-create` `power_points`) |
| `powers_off` | `VARCHAR(80) NOT NULL DEFAULT ''` | Powerful: the powerups switched off, comma-separated keys (`room-create` `powers_off`, a list); the table view's `room.power_points` and `room.powers_off` |
| `current_round_id` | `BIGINT UNSIGNED NULL` | the latest round, in play or finished (its result stays on the table); NULL before the first deal |
| `created_at` | `DATETIME NOT NULL` | |
| `closed_at` | `DATETIME NULL` | the last member left; nobody can join or deal |

Index: `organizer_uid`.

### `room_players`: members, in seat (turn) order
| Column | Type | Notes |
|---|---|---|
| `room_id` | `INT UNSIGNED NOT NULL` | |
| `uid` | `VARCHAR(128) NOT NULL` | |
| `seat` | `TINYINT UNSIGNED NOT NULL` | 0…3, join order; turn order follows it |
| `joined_at` | `DATETIME NOT NULL` | |
| `left_at` | `DATETIME NULL` | left the room; kept for the history |
| `cart` | `TEXT NULL` | Powerful rooms: JSON powerup picks, bought at every deal (2026-12-15) |

Primary key `(room_id, uid)`; unique `(room_id, seat)`; index `uid` (a player's rooms).

### `matches`: rounds played to the target score
| Column | Type | Notes |
|---|---|---|
| `id` | `INT UNSIGNED AUTO_INCREMENT PRIMARY KEY` | |
| `room_id` | `INT UNSIGNED NOT NULL` | |
| `number` | `SMALLINT UNSIGNED NOT NULL` | 1, 2, … in the room |
| `started_at` | `DATETIME NOT NULL` | |
| `ended_at` | `DATETIME NULL` | |
| `winner_uid` | `VARCHAR(128) NULL` | highest total at or above the target |

Unique `(room_id, number)`.

### `rounds`: one deal
| Column | Type | Notes |
|---|---|---|
| `id` | `INT UNSIGNED AUTO_INCREMENT PRIMARY KEY` | |
| `match_id` | `INT UNSIGNED NOT NULL` | |
| `room_id` | `INT UNSIGNED NOT NULL` | |
| `number` | `SMALLINT UNSIGNED NOT NULL` | in the match |
| `players` | `TINYINT UNSIGNED NOT NULL` | 2–4 at the deal |
| `deck_size` | `TINYINT UNSIGNED NOT NULL` | `20 + 10 × players` |
| `seed` | `INT UNSIGNED NOT NULL` | shuffle seed (`random_int`); with `moves` it replays the round |
| `status` | `VARCHAR(10) NOT NULL` | `playing`, `won`, `ended` (stopped without a winner) |
| `turn_uid` | `VARCHAR(128) NULL` | NULL once over |
| `move_no` | `INT UNSIGNED NOT NULL DEFAULT 0` | moves so far; the app sends the number it saw, a stale or repeated request is refused |
| `deck` | `TEXT NOT NULL` | JSON, the face-down pile, top first. **Never leaves MariaDB** (unless `show_deck`) |
| `discards` | `TEXT NOT NULL` | JSON, top first |
| `drawn` | `TINYINT UNSIGNED NULL` | the card drawn this turn, not placed yet |
| `mode` | `VARCHAR(10) NOT NULL DEFAULT 'classic'` | the room's mode when dealt; Jokers are cards 101 and 102 |
| `redrawn` | `TINYINT(1) NOT NULL DEFAULT 0` | Second draw used this turn |
| `winner_uid` | `VARCHAR(128) NULL` | |
| `live_move_no` | `INT UNSIGNED NOT NULL DEFAULT 0` | last move written to Firebase; lower than `move_no` means a live write failed and is redone |
| `started_at` | `DATETIME NOT NULL` | |
| `ended_at` | `DATETIME NULL` | |

Unique `(match_id, number)`; index `(room_id, status)`.

### `round_hands`: each player's rack in a round
| Column | Type | Notes |
|---|---|---|
| `round_id` | `INT UNSIGNED NOT NULL` | |
| `uid` | `VARCHAR(128) NOT NULL` | |
| `seat` | `TINYINT UNSIGNED NOT NULL` | |
| `cards` | `TEXT NOT NULL` | JSON, 10 cards left to right: current while playing, final after |
| `score` | `SMALLINT UNSIGNED NULL` | set when the round ends (the history and totals) |
| `powers` | `TEXT NULL` | Powerful rounds: JSON of the powerups left this round |
| `moved` | `TINYINT(1) NOT NULL DEFAULT 0` | made a turn this round (Shuffle and Redeal only before) |

Primary key `(round_id, uid)`. Match totals: `SUM(score)` over the match's rounds.

### `moves`: every move, for history, replays and disputes
| Column | Type | Notes |
|---|---|---|
| `round_id` | `INT UNSIGNED NOT NULL` | |
| `move_no` | `INT UNSIGNED NOT NULL` | 1, 2, … |
| `uid` | `VARCHAR(128) NOT NULL` | |
| `type` | `VARCHAR(8) NOT NULL` | `draw`, `swap`, `discard` |
| `source` | `VARCHAR(8) NULL` | for `swap`: `drawn` or `discard`; for `draw`: `deck`, or `bottom` (deck empty, only in rounds saved before the pile was turned over into the deck) |
| `slot` | `TINYINT UNSIGNED NULL` | rack position 0–9 for `swap` |
| `card_in` | `TINYINT UNSIGNED NULL` | card placed in the rack / drawn |
| `card_out` | `TINYINT UNSIGNED NULL` | card put on the discards |
| `at` | `DATETIME NOT NULL` | |

Primary key `(round_id, move_no)`.

### `push_tokens`, `players.notify`: push notifications
FCM tokens per device and the player's event switches. Described in `push.md`.

### `meta`: small values the code keeps (schema version, last cleanup). Same shape as the studio backend.

## Firebase Realtime Database (live channel)
Only PHP writes (admin key; it bypasses the rules). Everything for one change is sent in one multi-path `PATCH` on the
root, so players never see half a move.

```
live/
  rooms/{code}/
    members/{uid}: true                 who may read this room
    table/                              what everyone in the room sees (table_view in live.php)
      room: {code, name, organizer, max_players, target_score, closed, settings: {show_*}}
      seats: [{uid, seat, name, emoji, total}]          active members in seat order; total = this match so far
      match: {number, winner} | null
      round: null | {number, status, move_no, turn, winner, deck_size, deck_count, discard_top, has_drawn,
              players: {uid: {cards: 10, score?, rack?}},   score with show_scores, rack with show_racks;
                                                            both for everyone once the round is over
              drawn?                                        with show_drawn
              last_move?: {uid, type, source}               the last move's kind, no cards (draw from deck or bottom,
                                                            swap from drawn or discard, discard), so the other phones
                                                            can show the move
              turns?, next_first?                           once the round is over: moves that ended a turn per player,
                                                            and who plays first in the next round
              discards?                                     with show_discards
              deck?}                                        with show_deck
  hands/{code}/{uid}: {cards: [10], score, drawn: n|null}   one player's own rack (hand_view); drawn only on their turn
  users/{uid}/rooms/{code}: {name, my_turn, updated}     the room list and "your turn" markers
```

- The API answers with the same views: `{table, hand}` (and `history` for `room.php`).
- Lobby: `members` and `table/room` exist, `round` is null.
- Every publish sends the room's whole live state in one `PATCH` (`firebase_live_write`): members, table, hands and
  each member's `users/{uid}/rooms/{code}` entry (`{name, status, my_turn, organizer, players, updated}`); players
  who left get their entry removed. So any later publish repairs an earlier one that failed.
- A failed write never undoes the saved change: it is logged, `live_move_no` stays behind, and `room.php` (which the
  app reads when it opens a room) sends it again.
- A closed room (the last member left) is removed from `live/`. The history is read from the API. Rooms that stay
  open but idle are not cleaned up yet (`planned.md`).
- PHP signs in to Google with the service account (JWT bearer grant, scopes: Realtime Database, Identity Toolkit),
  and keeps the access token until a minute before it expires (memory and `private/cache/`).

### Database rules
```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "live": {
      "rooms": { "$code": { ".read": "auth != null && data.child('members').child(auth.uid).val() === true" } },
      "hands": { "$code": { "$uid": { ".read": "auth != null && auth.uid === $uid" } } },
      "users": { "$uid": { ".read": "auth != null && auth.uid === $uid" } }
    }
  }
}
```
Kept in the repo as `database.rules.json`, with its own config `firebase.database.json`, so the hosting deploy
(`npm run deploy`, `firebase.json`) never deploys the rules. The user deploys them:
`firebase deploy --only database --config firebase.database.json --project {project}`.
**Deploying them to `rack-o` stops the 2023 game**, whose app reads the top-level `rooms`, `players` and `emoji`:
deploy them there only when the new app goes live. The old nodes are removed after the import. Not tested in the
Firebase emulator (it needs Java, not installed); a test checks the file's structure (deny by default, reads only,
each read needs a login).

## API (PHP, `server/api/v1/`, one file per endpoint as in the studio backend)
Every request: `Authorization: Bearer {Firebase ID token}`. PHP checks the RS256 signature against Google's public keys
(`securetoken@system.gserviceaccount.com`, cached as their `Cache-Control` says), `aud` = `rack-o`,
`iss` = `https://securetoken.google.com/rack-o`, `exp`, `auth_time` (60 s clock leeway), and takes `sub` as the uid
(`private/auth.php`). JSON in and out; CORS only for `allowed_origins` in the config. `v1/.htaccess` passes the
Authorization header to PHP (cPanel's Apache hides it otherwise). The first request after a deploy that raised
`SCHEMA_VERSION` updates the tables.

| Endpoint | Does |
|---|---|
| `GET index.php` | `{api: "rack-o", version: 1}`; no login |
| `GET me.php` | the player's profile `{uid, name, emoji, notify}` (made on the first request: "Player" + 4 digits) |
| `POST profile.php` `{name?, emoji?, notify?}` | name 1–40 characters, emoji up to 16 bytes or null (republishes their rooms); notify `{turn?, round?, results?, joined?}` booleans (`push.md`) |
| `GET rooms.php` | `{rooms: [{code, name, organizer, players, max_players, status, my_turn, created_at}]}`, open rooms, newest first |
| `POST room-create.php` `{name?, max_players?, target_score?, mode?, show_*?}` | new room (2–4 players, target 100–2000, or 0 for a one-round match: the round's highest total wins); the caller organizes it from seat 0 |
| `POST room-join.php` `{code}` | join by invite code; again is harmless; a player who left gets their seat back; refused when full or closed; during a round in play the seat gets a rack from the next round (2026-12-14) |
| `POST room-leave.php` `{code}` | leave between rounds (or any time when not in the round in play); the organizer role passes to the lowest seat; the last one out closes the room |
| `GET room.php?code=` | `{table, hand, history}`: history = every player who was in the room and each match with its rounds' scores and totals; past members may read it |
| `POST round-start.php` `{code}` | deal to the members (2 or more); starts a match when none is open. The organizer deals a match's first round, any member the next ones (2026-12-15) |
| `POST move.php` `{code, move_no, type, source?, slot?, slot2?, index?, target?}` | one move (`draw`, `swap`, `discard`; Powerful rounds also `redraw`, `shuffle`, `redeal`, `shift`, `pile`, `take`, and `give_up` during the last chances) |
| `POST cart.php` `{code, cart}` | Powerful rooms: the member's powerup picks `{peek, second, shuffle, redeal, shift, pile, take, look}` (10 points at most), bought at each deal; `room.php` returns them as `cart` |
| `POST look.php` `{code}` | Powerful rounds, my turn only: answers `{racks, powers}` with every other rack. The first call uses one Look and sets `powers.looked`; calls until my turn ends are free (the flag is cleared when the turn passes). Not a move (no `move_no`) |
| `POST round-end.php` `{code}` | organizer: stop the round without a winner; every rack is scored as it stands |
| `POST push-register.php` `{token, lang}` / `push-unregister.php` `{token}` | the device's FCM token for push notifications (`push.md`) |
| `POST account-delete.php` | delete the player (see Privacy); 409 `round_in_play` (with the room `code`) while a round of theirs is played; 502 `login_not_deleted` when the game data is gone but Firebase refused, so the app asks again |

- Answers: 200 with the views (`{table, hand}`), or an error `{error: reason}`: 400 `bad_request`, `bad_name`,
  `bad_emoji`; 401 `unauthorized`; 403 `not_organizer`; 404 `room_not_found` (also for rooms the player is not in);
  405; 409 `room_full`, `room_closed`, `round_in_play`, `not_enough_players`, `no_round`, `stale_move` (with the
  current `move_no`) and the rules' reasons; 413 `too_large`; 500 `server_error` (details only in the PHP error log).
- First player of a round: the one after the last round's winner, or after its first player when it had no winner;
  the lowest seat for the room's first round.
- Every change runs in one transaction that locks the room row first (`SELECT … FOR UPDATE`), so two requests for
  one room never interleave.

### A move
1. Check the token → uid. Begin a transaction; lock the room row, then the round.
2. Refuse unless `status = playing`, `turn_uid = uid`, `move_no` equals the one sent, and the move is legal
   (`game-rules.md`: draw only without a drawn card, swap from `discard` only without one, `discard` only with one).
3. Apply it with the rules module, write `rounds`, `round_hands`, `moves`; if the rack is now complete
   (score over 50, `game-rules.md`) set the winner and the scores **in the same move** (fixes the one-move-late winner).
   If a total reaches the target, end the match. Commit.
4. Write the live view (one `PATCH`), then set `live_move_no`. If the write fails the move still stands; the next
   request for that room (or a retry) writes the view again.

### Rules module

The app keeps a line-by-line copy in `app/src/core/rules.ts` for games on the device (bots, and two players on one device; without Look and Take a card; no server): change
both together; `app/tests/rules.test.ts` repeats the server's rule tests (`cd app; npm test`).
`server/api/private/rules.php` (namespace `Rungly\Rules`): pure functions, no database, HTTP or clock.
- `deal(players, seed, first)`: shuffle with the seed, 10 cards each in seat order, one discard, the rest the deck.
- `apply_move(round, uid, move)` → `[round, move record]`: `draw`, `swap` (`source` `drawn` or `discard`, `slot`
  0–9), `discard`. Refusals throw `RuleError` with a short `reason` (`not_your_turn`, `already_drawn`,
  `nothing_drawn`, `bad_slot`, `no_discard`, `nothing_to_draw`, `round_over`, `not_in_round`, `bad_move`), which the
  API returns and the app translates.
- `end_round`, `score`, `round_scores`, `match_winner` (highest total at or above the target; a tie goes to the
  earlier seat, as the 2023 app did).
- The shuffle is xorshift32 + Fisher-Yates, made of integer steps only, so a seed gives the same deck on every PHP
  version (PHP's `shuffle()` has changed between versions). A test pins the order for one seed: never change it,
  or stored rounds no longer replay.

Tests: `server/tests/` (`npm run test:server`; plain PHP, no Composer). They check the scores against the 2023
numbers, every refusal, the win in the same move, 1,200 random rounds that never lose or copy a card, the schema
(SQLite in memory), the token check (with a key made for each run: forged, expired, wrong project, `alg: none`…),
the game service (rooms, deals, moves, hidden cards, wins, matches, leaving), and the real endpoints over HTTP on
PHP's built-in server. The app has no rules code: scores come in the views (`score`, `total`).

## Hosting and environments
- API on the studio host (cPanel, PHP 8.x, MariaDB), in the game's site folder under `api/`. Databases
  `parapam_racko` (production) and `parapam_racko_test` (test); config in `server/api/private/config.php` (copy
`config.example.php`), never committed. The database names are proposals until the user creates them in cPanel.
- Test API: `studio.mory-soft.com/rungly/dev/api/v1/ *(until 2026-12-14 `/rack-o/dev/`)*` next to the test app (`app/scripts/deploy-api.js`), database
  `parapam_racko_test`. It shares the Firebase project and accounts with production (the user's decision,
  2026-12-14) and keeps its live views apart under `dev/` (config `firebase.root` → `dev/live/…`); the rules for it are
  `database.rules.rack-o-dev.json` (today's live rules plus `dev/live`).
- Deploy by its own script, like the studio backend; production by the user only.

## Privacy
- Stored: Firebase uid, name, emoji, rooms, moves and scores (MariaDB); email and password hash (Firebase Auth);
  short-lived live views (Firebase); push tokens with the app language of each device, when push is on (`push.md`).
  No analytics.
- Account deletion (`delete_account`, `account-delete.php`): refused while one of the player's rooms has a round in
  play (no round loses a player); leaves every room (organizer role passed on, empty rooms closed); replaces the uid
  everywhere in the history with one random placeholder (`deleted-` + 12 hex) so other players' scores and totals
  stay; deletes the profile and the push tokens; removes `live/users/{uid}` and republishes the rooms; deletes the Firebase Auth account
  (Identity Toolkit `accounts:delete`). Requests by email: within 30 days (studio rule); the app gets a button.

## Moving from today's data
A one-off import script reads the current Firebase `rooms` and `players`: profiles → `players`; rooms → `rooms`,
`room_players` (seats in key order); each `history` entry → a `rounds` row (`status = won` or `ended`) with
`round_hands` and scores, no `moves`; `sets` → closed `matches`. Rounds in play are imported as `playing` and
their live view is written. The old nodes are deleted only after the user checks the result.
