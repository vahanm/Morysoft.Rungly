# Architecture

Two versions exist side by side: the **new app** (`app/` with backend v2 in `server/`), on the test site since
2026-12-14, and the **live game** (the React app with the 2023 PHP API) at rack-o.web.app, until the new one replaces it.

# New app (test site)

```
Web: studio.mory-soft.com/rungly/dev/ ─┐
Android APK (the same app inside)     ─┴─ POST /rungly/dev/api/v1/ (Firebase ID token) ─► PHP ─► MariaDB (master copy)
   ▲ live reads: dev/live/… ◄── Firebase Realtime Database ◄── one PATCH per change ──────┘
```

- **App (`app/`)**: Preact + TypeScript + Vite, `@preact/signals`. `src/core/` holds the logic without screens: `api.ts`
  (API calls), `session.ts` and `firebase.ts` (login), `room.ts` (live views), `duo.ts` (two players on this device, `ui/Duo.tsx` and
  `ui/DuoPowers.tsx`), `rules.ts` (games on the device) and `bots.ts` (games with bots), `push.ts`, `update.ts` and `sw-template.js` (offline and web updates), `lang/` (six languages).
  `src/ui/` holds the screens.
- **Server (`server/api/`)**: one file per endpoint in `v1/`; in `private/`: `rules.php` (the rules), `game.php` (rooms
  and moves), `live.php` (what each player may see), `firebase.php`, `push.php`, `schema.php`. Design, tables and API:
  [backend.md](backend.md). `rules.php` and `app/src/core/rules.ts` are the same rules: change both together
  (the app leaves out Look and Take a card, which only online rooms have).
- **Android build (`android-offline/`)**: Capacitor carries the built app inside the APK; `src/core/native.ts` is the only
  part that knows about it. [android-offline.md](android-offline.md).
- **Store app without online play (`android-store/`)**: `vite build --mode store` swaps the online modules for
  `src/offline-build/` (no Firebase, API, push or camera). [android-store.md](android-store.md).
- **Notifications**: FCM, web push and Android's own. [push.md](push.md).

# Live game (React app and the 2023 API)

```
Browser (React app, rack-o.web.app)
  ├─ Firebase Auth: email + password login
  ├─ Firebase Realtime Database: live reads of rooms, games, players, emoji
  └─ fetch https://rack-o.mory-soft.com/api.php?action=…  → PHP game server
                                                           └─ writes rooms/players to the Realtime Database
                                                              (admin key, firebase.php)
```

## Client (`src/`, branch `vite`)
- `main.jsx`, `App.jsx`: routes `/rooms`, `/game/:id`, `/profile`, `/settings` (placeholder), `/rules` (public),
  `?join={roomId}` joins a room after login. Login is a modal over the page until signed in.
- `hooks/useGameState.js`: auth state, Firebase listeners (`rooms` filtered by `players/{uid}`, `rooms/{id}/game`,
  `history`, `settings`, `players/{uid}`, `emoji`), and `performAction(action, params)`, which calls the PHP API with
  `room`, `player` (the Firebase uid) and the action.
- `utils/scoring.js`: round and total scores (mirror of PHP `score()`).
- `components/`: `RoomList` (rooms, new room with settings, join by id), `GameBoard` (lobby with invite link and QR,
  table, rack, players), `GameCard`, `LoginView`, `Navbar`, `BottomNavigation`, `RulesView`.
- `services/firebase.js`: the web config (public), Auth, Database and Analytics.

## Game server (PHP, repo root)
- `api.php`: entry point; reads every query parameter into variables (`extract($_GET)`), loads `firebase.php`,
  `functions.php`, `api-actions.php`; answers JSON.
- `api-actions.php`: the actions:
  | Action (query) | Does |
  |---|---|
  | `action=new_room` (+ `display_name`, the five `show_*` settings) | new room with a GUID id; caller is organizer |
  | `action=join_room&invitation_id={room}` | adds the caller to the room's players |
  | `action=update_player&player_name=…` | sets the profile name |
  | `player_emojy=…` | sets the profile emoji (spelling as in the code) |
  | `action=new_card` | draws (see `game-rules.md`) |
  | `selected_card={index}` (`-1` = discard / pass) | swaps or discards, then passes the turn |
  | `action=new_game` / `new_set` | archives the round and deals a new one / also archives the match |
- `functions.php`: deal (`get_new_game`), `score()`, storage (`save_file` writes a local JSON copy on the server and
  the Firebase path), plus HTML helpers of the 2023 interface.
- `firebase.php`: gets an access token from the service-account key and reads/writes the Realtime Database over REST
  (`https://rack-o-default-rtdb.europe-west1.firebasedatabase.app/`).
- Deployed by hand to `rack-o.mory-soft.com` (cPanel). Not built from this repo by any script.

## Data (Realtime Database)
- `rooms/{roomId}`: `players {uid: true}`, `organizer`, `display_name`, `settings {show_*}`, `game` (`turn`,
  `closed_cards`, `open_cards`, `player_cards {uid: [10 numbers]}`, `new_card`, `winner`), `history [games]`, `sets`.
- `players/{uid}`: `player_name`, `player_emoji`.
- `emoji`: list of `{code, src}` for profile pictures (`emoji.json` in the repo is a copy).
- The live database's rules are managed in Firebase; `database.rules.rack-o-dev.json` is a copy of them plus the read
  rules for the test build's `dev/live` (AGENTS.md).

## Hosting
- `firebase.json`: Hosting serves `dist/` with every path rewritten to `index.html`. `.firebaserc`: project `rack-o`.
- `vite.config.js`: React plugin, `server.host: true`, vendor/firebase/ui chunks.

## Known technical issues (live game; backend v2 fixes the API ones)
- **The API trusts the `player` parameter**: it does not check a Firebase ID token, so anyone who knows a uid and a
  room id can move for that player. Fix before any release (send the ID token, verify it in PHP).
- Every client can read every rack and the deck order from the database; the room settings only hide them in the UI.
- Firebase Analytics starts without consent (`getAnalytics`), against the studio privacy rules.
- The QR code image comes from `api.qrserver.com`, which receives the room's invite link.
- Room ids come from `mt_rand` (not a secure random source) and are the invite secret.
- `Access-Control-Allow-Origin: *` on the API.
- Fonts and icons load from Google Fonts and jsDelivr at runtime; emoji pictures are hot-linked from Facebook's CDN.
