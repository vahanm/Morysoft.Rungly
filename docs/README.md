# Docs

| File | Holds |
|---|---|
| [game-rules.md](game-rules.md) | The rules as the server runs them, scoring, and known rule issues |
| [architecture.md](architecture.md) | The new app and backend v2 (test site), and the live React app with the 2023 API |
| [backend.md](backend.md) | Backend v2 (on the test site): MariaDB tables, Firebase live layout and rules, API, move flow |
| [push.md](push.md) | Push notifications with FCM: design, server and app, on the test site (web and the Android build) |
| [android-offline.md](android-offline.md) | The Android test build with the whole app inside: how it works, build, what a store release needs |
| [android-store.md](android-store.md) | The store app without online play: how the online code is left out, build, what a release needs |
| [design.md](design.md) | Look as built: theme tokens, fonts, screens, components |
| [decisions.md](decisions.md) | Dated decisions with reasons |
| [planned.md](planned.md) | Not built yet: moving to the studio rules, fixes, ideas |
| [store-listing.md](store-listing.md) | Store texts and forms (none yet: the game has no store listing) |
| [credits.md](credits.md) | Third-party assets and libraries, with source and licence |

## Keeping them true
- A change to a rule, the scoring, an API action or the data shape updates `game-rules.md` or `architecture.md` in the
  same commit. Rules live twice, change both: `server/api/private/rules.php` and
  `app/src/core/rules.ts` (live game: PHP `score()` in `functions.php` and `src/utils/scoring.js`).
- A decision goes to `decisions.md` with its date and reason; `AGENTS.md` keeps one line for it.
- A new asset, font, icon set or library goes to `credits.md`.
