# The store app without online play (2026-12-28)

The first store version of Rungly has no online play, so accounts, rooms, names shown to others and data collection
raise no regional questions (the user's decision, `decisions.md`). It has games with bots (Classic) and two players on
one device (Classic and Powerful). The web game and the online APK test (`android-offline.md`) are unchanged.

## How it works
- One code base. `vite build --mode store` (`app/.env.store`: `VITE_ONLINE=0`, `VITE_NATIVE=1`).
- `offlineBuild` in `app/vite.config.ts` replaces the modules that reach Firebase, the API, push and the camera
  (`core/firebase`, `api`, `session`, `push`, `ui/Qr`, `ui/App`) with those in `app/src/offline-build/`. The build stops
  if Firebase, the QR library, the camera or the game's own server address gets in. A new online module needs its replacement there.
- `ONLINE` (`core/native.ts`) hides the remaining online parts in shared screens (Settings, About, Rules, Room).
- `app/src/offline-build/App.tsx`: the first screen (Interface canvas, "Store app without online play") and the routes.
  Privacy policy and licences open inside the app (`ui/Doc.tsx`).
- The policy text is `app/offline-build/privacy.html`: a **draft**, the user approves it before release.
- How to play has its own texts for the match target and for Powerful (`rules...Device`, `rules...Duo`): the prices of a
  game for two.

## The Android project (`android-store/`)
- Capacitor 6 with only the App plugin (Android's Back): no Firebase, no push, no `google-services.json`.
- Package `com.morysoft.rungly` (release, fixed at the first store release); the test APK (debug) is
  `com.morysoft.rungly.store.test`, "Rungly (store test)", and installs beside the others.
- Permissions: INTERNET (Capacitor's local page address; the game connects to nothing) and VIBRATE. Android's backup is off.
- Version from `app/package.json`.

## Build
From `android-store/`: `npm install` once, then
- `npm run apk`: `release/rungly-store-test-{version}.apk`, debug-signed, for testing.
- `npm run store`: `release/rungly-store-{version}-unsigned.aab`, for Google Play once the user has signed it.

## Before the store release
- Trademark search for the name (`planned.md`); a real-phone test; the user's yes to the policy and the new texts.
- `rungly.mory-soft.com` with the policy (without its draft note), terms and support pages.
- Age signals, trader status (the user), the countries (not Vietnam): `Morysoft.Studio/docs/regions.md`.
- Listing, screenshots, data safety ("no data collected") and the rating questionnaire: `store-listing.md`.
- The Google Play update check of the studio standard (`Morysoft.Studio/docs/web/android-offline.md`).
- Remove `app/src/core/storage-keys.ts` after the release.

## Adding online play later
Set `VITE_ONLINE=1` for the store build, add push and the camera back, and first update the policy, the data safety form
and the rating answers. Keep the package id, `https://localhost` and the storage keys, so saved games stay.
