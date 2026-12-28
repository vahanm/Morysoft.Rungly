# Rungly *(was Rack-O)*

Studio rules apply to this game: `../Morysoft.Studio/STUDIO.md` (identity, privacy, progress and stars, design
standards, git, versioning) and its `docs/`. Read them first; this file adds the game's own rules and wins where
the two disagree.

> Status (2026-12-13): an online multiplayer card game for 2–4 players. React web app (branch `vite`) on Firebase
> Hosting, with a PHP API on `rack-o.mory-soft.com` that runs every move. Joined the studio 2026-12-13. The
> new app (`app/`, backend v2 in `server/`) is on the test site since 2026-12-14; what is left: `docs/planned.md`. **"Rack-O" is another publisher's trademarked card game**: the
> game's own name is **Rungly** (chosen 2026-12-14, after web checks; an official trademark search is still due
> before release). The repo and the test path were renamed on 2026-12-14; the 2023 game, the Firebase project and the test database still say `rack-o`; the rules
> text and the scoring wording must be our own.

## Identity
- Store name: **Rungly** (2026-12-14) · slug `rungly` · id `com.morysoft.rungly` *(both fixed at the first store
  release)* (Morysoft.Studio/docs/projects.md). Kept: Firebase project `rack-o` (a project id can never change; players
  don't see it) and the test database `parapam_racko_test`.
- Icon: concept D on the Interface canvas ("Name and logo"): a cream card with an R cut into rows, the gold chain line
  on its upright, 1 low left and 60 high right. Source `app/public/icon.svg` (shapes only, no fonts); PNGs in
  `app/public/icons/`.
- Sites: production `https://rungly.mory-soft.com` (created 2026-12-14, folder `mory.projects.rungly`, empty: answers 403; the game and its live API go there) · test https://studio.mory-soft.com/rungly/dev/
  *(the new app in `app/`, with its test API at `/rungly/dev/api/v1/`; moved there from `/rack-o/dev/` on 2026-12-14, whose old copy stays until the user removes it; database `parapam_racko_test`)*. Today the React build is on Firebase Hosting at https://rack-o.web.app (project `rack-o`), and
  `https://rack-o.mory-soft.com/api.php` is its game server.
- Repo: github.com/vahanm/Morysoft.Rungly, local folder `D:\Projects\Morysoft.Rungly` *(renamed from Morysoft.Rack-O on 2026-12-14; GitHub redirects the old address; public; to be made private like the other studio repos)*. Branches:
  `vite` (the current game), `master` (the 2023 PHP version, one commit).
- Design canvases (the new app is built from them since 2026-12-14):
  Interface https://claude.ai/artifact/TzHbMGvQkhoA1ehLvs68te ·
  Gameplay https://claude.ai/artifact/AJ6h9NRGgmnJzVER6MpeBJ

## Project overview
Players arrange 10 numbered cards from low to high. On a turn a player swaps one rack card for the top discard, or
draws from the deck and either swaps the drawn card in or discards it. A round ends when a rack is fully in order;
round scores add up over a match to 500 (`docs/game-rules.md`). Rooms with an invite link and QR code, email
login. React 19 + Vite 7 (JavaScript), Firebase Auth and Realtime Database, PHP game API. That is the live game; the new
app is Preact + TypeScript with backend v2, and has an Android test build (`docs/architecture.md`).

## Architecture
`docs/architecture.md`. In short:
- `src/`: the React app. `hooks/useGameState.js` (Firebase listeners and `performAction`, which calls the PHP API),
  `utils/scoring.js` (round and match scores, a copy of the PHP `score()`), `components/` (screens), `services/firebase.js`.
- PHP in the repo root: `api.php` + `api-actions.php` + `functions.php` + `firebase.php` are the **game server**
  the React app calls (deal, draw, swap, turn order, round winner). They are live code, not leftovers. The other
  PHP files (`index.php`, `app.php`, `home.php`, `page-parts/`, `app-components/`, `app-scripts/`) are the 2023
  PHP interface.
- The rules live on the server (`api-actions.php`, `functions.php`); the client only shows state and sends actions.
  The scoring exists twice (PHP `score()` and `src/utils/scoring.js`): change both together.
- **Backend v2 (`server/`, on the test site since 2026-12-14, not in production): `docs/backend.md`.** MariaDB + PHP on the studio host is the
  master copy; Firebase Realtime Database only carries live views written by PHP; login stays Firebase Auth. New
  server work follows that design, not the 2023 API.

## Game rules
`docs/game-rules.md` (as built, with the known issues).

## Progress and unlocking
No levels, stars or stages: the studio progress rules do not apply. Results are per room (round history, match to 500).

## Design
`docs/design.md`: dark "glass" theme, Outfit/Inter, Bootstrap Icons. Design first: show the change and wait for the
user's approval before any visible change.

## Product decisions
- Online only: rooms and games live in Firebase; players log in with email and password. `docs/decisions.md`.
- Touch Safe Mode (on by default on touch screens): a rack card needs a second tap to swap (2026-12-13).

## Dev workflow
- `npm install`, `npm run dev` (Vite, open on the local network: `server.host: true`), `npm run build`,
  `npm run preview`. From `D:\Projects` the launch config `rungly-react` runs the dev server on port 5193.
- The dev build talks to the **live** Firebase project and the live PHP API: test rooms and moves are real data.
- `npm run deploy` builds and runs `firebase deploy` to https://rack-o.web.app (the live site). The user deploys;
  agents never deploy to production. The PHP API on `rack-o.mory-soft.com` is deployed by hand (cPanel); any server
  change needs the user's yes (`Morysoft.Studio/docs/web-and-policies.md`).
- Secrets: the Firebase admin key `rack-o-firebase-adminsdk-*.json` (used by `firebase.php`), `.env` (FTP) and
  `server/api/private/config.test.php` (test database password) have their master copies in OneDrive
  `Projects\Morysoft.Rungly\` at the same paths (studio rule); gitignored, never committed. The web config in
  `src/services/firebase.js` is public by design.
- Backend v2 (`server/`, on `main` since 2026-12-14; built on `feature/backend-v2`, now removed): `npm run test:server` runs the rules, schema, token, game
  service and HTTP tests (plain PHP 8 with SQLite and OpenSSL loaded for the run; no Composer; the HTTP tests start
  PHP's built-in server on a random port with a temporary database). Run it before every commit that touches
  `server/`. Server code stays PHP 7.4 compatible (the studio host's minimum). Tests never reach Google: Firebase is
  off in them, or answered by a fake transport.
- Database rules: `database.rules.json`, deployed only by the user with
  `firebase deploy --only database --config firebase.database.json --project {project}`. Never add `database` to
  `firebase.json`: `npm run deploy` would then deploy the rules, and on `rack-o` they stop the 2023 game.
- Old versions are kept under the tags `php-2023` (branch `master`) and `react-firebase-2026` (the React app with
  the 2023 API). `main` is the default for new work; `vite` and `master` stay until the user removes them.
- **New app (`app/`, 2026-12-14)**: Preact + TypeScript (studio web stack), backend v2 only. `cd app`, `npm run dev`
  (port 5194, launch config `rungly-app`; talks to the test API and `dev/` of the live database), `npm run build`.
  Test deploys, which the user asked for on 2026-12-14 and agents may run: `npm run deploy:api:test` (`server/api/` →
  `studio.mory-soft.com/rungly/dev/api/`, with `config.test.php` as `config.php` and the admin key as
  `private/service-account.json`) and `npm run deploy:ftp` (raises the build, uploads the app to `/rungly/dev/`,
  never deletes `api/`). FTP login in the repo root's `.env` (ignored).
  `npm test` runs the app's rule and bot tests. Games with bots run on the device with `src/core/rules.ts`, a copy of
  `server/api/private/rules.php`: change both together.
- Test environment: same Firebase project and accounts as the live game (the user's decision, 2026-12-14); the test
  API writes its live views under `dev/` (config `firebase.root`), and `database.rules.rack-o-dev.json` is today's
  live rules plus read rules for `dev/live`. The user deploys it:
  `firebase deploy --only database --config firebase.database.rack-o-dev.json --project rack-o`.
- **APK with the whole app (test, 2026-12-20)**: `android-offline/`, `npm run apk` builds a debug-signed APK of the
  test build that needs no download (`docs/android-offline.md`; studio standard:
  `Morysoft.Studio/docs/web/android-offline.md`). The web game and the TWA are unchanged.
- **Store app without online play (2026-12-28)**: `android-store/`, `npm run apk` (test APK) and `npm run store` (unsigned
  bundle for the user to sign). Bots and two on one device only; `vite build --mode store` leaves all online code out
  (`docs/android-store.md`). The web game keeps online play.
- Agents may build and run locally; never deploy to production, publish or change Firebase settings without the user.

## Docs to keep in sync
docs/README.md, game-rules.md, design.md, decisions.md, planned.md, store-listing.md, credits.md, architecture.md, backend.md, push.md,
android-offline.md, android-store.md
