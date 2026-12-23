# Android build with the whole app inside (test, 2026-12-20)

The studio standard made from this build: `Morysoft.Studio/docs/web/android-offline.md`; this file has Rungly's details.

The web game and the studio's TWA (a shell that opens the site, `Morysoft.Studio/docs/web/android-twa.md`) stay as
they are. `android-offline/` is a second, test-only Android build that carries the whole app in the APK, so it opens
with no download and changes only when a new APK is installed: the way a store release would show updates (the
user's wish, 2026-12-20). Online play works as on the web; games with bots work with no internet at all.

## How it works
- Capacitor 6 (it builds with the studio's Java 17; Capacitor 7 needs Java 21) wraps `app/` built with
  `vite build --mode android` (`app/.env.android`) into `android-offline/www`, copied into the APK.
- `VITE_NATIVE=1` (`app/src/core/native.ts`): no service worker, no web update flow, no web push; Settings' Version
  row says new versions come as an app update; invite links point to the web game (`VITE_WEB_URL`).
- The pages run at `https://localhost` inside the app: the API lists that origin in `allowed_origins`
  (`config.test.php`, test only so far).
- Talks to the test API and the `dev/` node of the live database, as the test site.
- Package `com.morysoft.rungly.offline.test`, name "Rungly (APK test)": installs beside any other Rungly build.
  Version and version code from `app/package.json` (studio rule, `identity.md`). Launcher icons from the maskable
  icon (`android-offline/icons.py`). Camera permission for the QR scanner.

- Android's Back (`@capacitor/app`, `startNativeBack` in `native.ts`): back through screens and sheets; on the first
  screen the app goes to the background (it isn't closed).

## Notifications
Android's own push (`@capacitor/push-notifications`, FCM), the same server and switches as the web. The server's
messages carry an Android part (`push.php` `fcm_send`): Android shows the notification itself, one per room (tag),
on the channel "Rungly"; a tap opens the room. Web tokens use only the web part, as before.
It needs the Firebase file of this Android app. Registered 2026-12-21 at the user's request (Firebase CLI,
app id `1:562308595902:android:543fb602faf55d2faa1eef`, "Rungly APK test"); to do it again:
1. Firebase console, project `rack-o` → Project settings → Add app → Android, package
   `com.morysoft.rungly.offline.test`, nickname "Rungly APK test" (no SHA needed for push).
2. `firebase apps:sdkconfig ANDROID {app id} --project rack-o --out android-offline/android/app/google-services.json`, or download `google-services.json` into `android-offline/android/app/` (ignored by git; master copy in OneDrive at the
   same path).
3. `npm run apk`: the build turns notifications on when the file is there ("Notifications: on").
Not done: a monochrome small icon (Android shows the app icon in the status bar).

## Build
From `android-offline/`: `npm install` once, then `npm run apk` (`build.ps1`: web build, `cap sync`, Gradle with
Java 17 and SDK platform 36 from `%LOCALAPPDATA%`). Output: `android-offline/release/rungly-apk-test-{version}.apk`,
debug-signed so it installs on any phone (not for a store). Testers download it from
`studio.mory-soft.com/dev/`: after a new build, set the version in `Morysoft.Studio/site/data/games.test.json` and
run `npm run deploy:test` in `Morysoft.Studio/site/`. Install: `adb install -r` or copy it to the phone.

## Not done yet (before a store release this way)
- A signed release build (AAB) with the user's keystore, its own package id and store listing.
- The server accepting older app versions, or an "update needed" answer and screen (designed first on the canvas).
- `https://localhost` in the live API's `allowed_origins`.
- Opening invite links in the app (Android App Links).
