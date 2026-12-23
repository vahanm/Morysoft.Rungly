# Planned

## Before any release (blocking)
- **Own name and identity**: name Rungly, slug `rungly`, id `com.morysoft.rungly` and the icon chosen 2026-12-14; the
  new app uses them. Still to do: an official trademark search (USPTO, EUIPO, WIPO) and store search; the repo and the test path were renamed on 2026-12-14 (the Firebase
  project keeps its id `rack-o`: ids never change; remove the old `/rack-o/dev/` copy when no tester uses it); the rules text in our own words is in the new app (How to play);
  its review waits for the final game rules (the user plans rule changes, 2026-12-14); the old React app keeps its texts until it is retired.
- **Build backend v2** (`backend.md`), which secures the API (Firebase ID token checked in PHP) and hides private
  data (deck only in MariaDB, each rack readable only by its player). Order: MariaDB tables and the rules module
  with tests (done 2026-12-13, `feature/backend-v2`) → API endpoints (done 2026-12-13, tested locally; account
  deletion waits for the Firebase admin calls) → live writes, database rules and account deletion (done 2026-12-13,
  tested locally with a fake Google; not deployed) → the new app in `app/` (MVP built 2026-12-14: sign-in, rooms, lobby,
  table, round and match end, scores, settings) and its test deploy to `/rungly/dev/` (running since 2026-12-14) →
  the live API on `rungly.mory-soft.com` (site created 2026-12-14) → the user removes the 2023 API and the old Firebase
  nodes by hand. No import of today's data (the user's decision, 2026-12-14).
  Open: a separate Firebase project for the test environment.
  Before going live (the user): create the test database in cPanel; the test Firebase project; deploy the rules
  there first; test the rules in the Firebase emulator (needs Java) or on the test project.
  Later: remove the live entries of rooms that stay open but idle (for example 30 days without a change).
- **Privacy** (waits until publishing is planned; the user, 2026-12-14): the new app has no Firebase Analytics; account deletion; privacy policy,
  terms, support and delete-data pages; store data-safety answers (accounts and gameplay data leave the device).
- Make the GitHub repo private.
- **Android app**: choose what goes to the store, the whole app (`android-offline/`) or a TWA; for the whole app, the
  steps in `android-offline.md` ("Not done yet").

## Moving to the studio rules (backlog)
- Web stack (`Morysoft.Studio/docs/web/`): TypeScript, Preact, hash routing, PWA (decided 2026-12-13).
- Fix the known rule issues in `game-rules.md` (winner one move late, moves after a win, "New game" for everyone,
  player limits on the server): all handled by backend v2.
- Studio basics: Settings (sound, vibration, language, privacy, support, version, 7 taps for developer options), the
  six languages, About; versions `major.minor.build` (package.json says 1.0.0).
- Design: Interface and Gameplay canvases; studio standards (zoom allowed, no `alert()`, safe areas, 48 px targets,
  reduced motion).
- Assets of our own or with a known licence: emoji pictures (hot-linked from Facebook's CDN), background images,
  self-hosted fonts and icons; QR code generated locally instead of `api.qrserver.com`.
- Site at `{slug}.mory-soft.com` and test build at `studio.mory-soft.com/{slug}/dev/`; retire `rack-o.web.app`.
- Clean up the PHP interface of 2023 (dated copies such as `index-2023-07-25-02-25.php`) once the API is replaced.
- `.gitattributes` from the studio template.

## Ideas
- **Seeing powerups (the user, 2026-12-20).** Powerful rooms have no Everyone sees settings; each becomes a powerup
  instead, to design on the Gameplay canvas first (price, when it works, its limit, its animation): see the cards others
  draw (Classic `show_drawn`), see the whole discard pile (`show_discards`), see the other players' scores during the
  round (`show_scores`), and see every rack (`show_racks`; Look already shows them once on my turn, so perhaps a longer
  or all-round Look). Each needs its view in `live.php` per player, like Peek's `peeked_drawn`.
- New app: room menu. (Languages, About, offline and updates, developer mode: built 2026-12-14.)
- Developer mode in online rooms (today it only touches games with bots).
- Rematch in the same room.
- Push notifications (your turn, rounds, matches) with FCM (`push.md`): server and app built and on the test site 2026-12-14;
  still to do: a test on real devices, the data-safety form, and the Android shell's
  notification delegation.

## Dropped
- (none)
