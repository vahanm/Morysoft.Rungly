# Push notifications (design, FCM)

The Android APK build (`android-offline/`, 2026-12-21) uses Android's own push with the same server: `docs/android-offline.md`.

Status: **approved 2026-12-14. Server and app built (`server/api/private/push.php`, `app/src/core/push.ts`,
`app/sw-template.js`). Web Push key set 2026-12-14 (`VITE_FCM_VAPID_KEY`); on the test site since 2.0.24
(test API and app). Not yet tried on a real device; not in production.** It builds on backend v2 (`backend.md`). The screens are on the Interface canvas,
row "Push notifications" (approved 2026-12-14).

## Goal
Tell players when they're needed while the app is closed. Mainly **"It's your turn"**; also "a new round has started"
and "the match is over". The same code covers the web, the Android app (TWA) and the iOS Home Screen app.

## Principle
- **Firebase Cloud Messaging (FCM)**, project `rack-o`. It's free with no message limit and stays within the Spark plan.
  No Cloud Functions are needed.
- **PHP sends; the app only registers.** The game service already knows when the turn changes, so it sends the
  messages after a change is saved, through the FCM HTTP v1 API with the service account it already uses
  (`firebase.php`; its `cloud-platform` scope covers `firebase.messaging`).
- **A push is a nudge, not game state.** It carries the room code and nothing secret (no cards). Opening it opens
  the room, which reads the live view as usual. A lost or late push never breaks a game.
- **Off by default.** The player turns it on, and only that tap asks the browser for permission.

```
move.php ─► game service ─commit─► MariaDB
                 │ live PATCH ─► Firebase RTDB
                 └ push (after commit, outside the transaction) ─► FCM HTTP v1 ─► browser push service ─► sw.js ─► notification
app ─ getToken (VAPID key, our sw.js) ─► POST push-register.php ─► push_tokens
```

## When a push is sent
The title is the room's name; the body, in the app's own words (`PUSH_TEXTS`, in en, de, es, it, ru, hy):

| Event | Kind | To whom | Body (English) |
|---|---|---|---|
| The turn passes to a player (after a swap or a discard, or the deal for the first player) | `turn` | that player | "Your turn" |
| A round starts | `round_start` | everyone in it except the first player (who gets "Your turn") | "New round" |
| A round ends | `round_won_you`, `round_won`, `round_over` | everyone in it | "You win the round", "{name} wins the round", or "Round over" (stopped) |
| A match ends (with the round that ends it) | `match_won_you`, `match_won` | everyone in the round | "You win the match", "{name} wins the match" |
| A player joins while no round is in play | `joined` | the organizer | "New player: {name}" |

- One message per player per change: the most important event that names them (a match's end before the round's).
- Each kind belongs to one of the player's switches: `turn` → Your turn; `round_start` → New round; the round and
  match results → Results; `joined` → New players. A kind whose switch is off is skipped, and the next event that
  names the player is used instead.

- Never for the player's own action, never in games with bots (they run on the device), never for a draw (the turn
  hasn't passed yet).
- One notification per room on a device: it uses the tag `room-{code}`, so a new one replaces the old one instead of
  stacking. "Your turn" sets `renotify` (it sounds again); the others are quiet.
- A message older than its use is dropped. TTL: "Your turn" 24 h, the rest 1 h.
- No notification for a player who has the room open and visible: the service worker sees a visible window on that
  room and shows nothing. Chrome only insists on a notification when none of the site's windows is visible, so this
  is allowed. (The planned server check, `room_players.push_seen`, was dropped when building: a player watching a
  room makes no requests, so the server can't tell.)

## Player settings
- A **Notifications** group in Settings: a main switch for this device, and when it's on, one switch per event:
  **Your turn** (on by default), **New round**, **Results** (who won each round and match), **New players** (someone
  joins a room you organize, while no round is in play). Changed 2026-12-14 from a two-way choice (Your turn only /
  Everything), at the user's request.
- In an online room, while the others play (a round in play with at least one move, the player in it, not their
  turn), a card above the rack says "Get notified when it's your turn" with **Turn on** and **Not now**. It shows
  only while the main switch is off and not blocked; "Not now" or turning push on hides it on this device for good.
- If the browser has no push (`PushManager` missing, as in iOS Safari outside the Home Screen), the row explains:
  "Add Rungly to your Home Screen to get notifications" (iOS), or is hidden elsewhere.
- If permission was refused, the row says it's blocked in the browser or phone settings. The app can't ask again.
- The event switches are kept on the server for each player (`players.notify`), so they apply to all of their
  devices. The main switch is per device: on means the device has a registered token.

## App (`app/`)
- `src/core/push.ts`: loads `firebase/messaging` only when it needs a token (its own chunk, about 58 kB).
  `pushState`: `hidden` (no push here: dev server, no key, no `PushManager`, signed out), `ios` (Safari outside the
  Home Screen), `off`, `asking` (the permission box is open), `connecting` (allowed; getting the token and registering
  it, 5–10 s: the row shows "Turning on…" with a spinning icon, the event switches come after), `on`, `blocked`,
  `failed` (the reason goes to the console).
  `getToken(messaging, { vapidKey, serviceWorkerRegistration })` uses **our own `sw.js`**, not
  `firebase-messaging-sw.js`.
- At each start with permission `granted` and the setting on, it gets the token again. If the token changed, or the
  last register is more than 7 days old, it calls `push-register.php`. The last token and date are kept in
  `localStorage` (`rungly.push.v1`, with the uid and the language; a language change registers again). The room
  card's "Not now" is `rungly.pushCard.v1`.
- Turning off, signing out and deleting the account call `push-unregister.php` and `deleteToken()`.
- The **VAPID public key** goes in `VITE_FCM_VAPID_KEY` (`app/.env.production`, `app/.env.development`; public by
  design). Without it the Notifications group and the card don't show.
- `sw-template.js` gets two handlers. It does not import the Firebase SDK; the push payload is plain JSON.
  - `push`: read `event.data.json().data` → `{kind, code, title, body, ttl}`. Skip if a visible window is on
    `#/room/{code}`; otherwise `showNotification(title, {body, tag: 'room-' + code, renotify and sound only for
    turn, icon, data})`.
  - `notificationclick`: an open window of the game gets a message and moves to `#/room/{code}` itself (no reload,
    `push.ts`) and is focused; otherwise a new window opens there.
- Icon: `icons/icon-192.png`. Status-bar badge: `icons/badge-96.png` (2026-12-15), the icon's R cut into rows, white
  on transparent, the cuts a little wider so they show at 24 dp; drawn by `app/scripts/make-badge.py` (Pillow) from
  the shapes in `icon.svg`.

## Server (`server/api/`)
### Table `push_tokens` (schema version +1, added by `ensure_schema()`)
| Column | Type | Notes |
|---|---|---|
| `token` | `VARCHAR(255) NOT NULL PRIMARY KEY` | FCM registration token |
| `uid` | `VARCHAR(128) NOT NULL` | owner; a token registered by another account moves to the new one |
| `lang` | `VARCHAR(5) NOT NULL` | the app's language on that device, for the text |
| `created_at` | `DATETIME NOT NULL` | |
| `seen_at` | `DATETIME NOT NULL` | last register; tokens not seen for 60 days are removed |

Index: `uid`. At most 10 tokens per player; registering an 11th drops the oldest.

### Other columns
- `players.notify VARCHAR(64) NOT NULL DEFAULT 'turn'`: the events that are on, comma-separated, from `turn`, `round`,
  `results`, `joined` (`PUSH_EVENTS`); empty for none. (Push is off on a device without a token.)

### Endpoints
| Endpoint | Does |
|---|---|
| `POST push-register.php` `{token, lang}` | save or refresh the token for the caller |
| `POST push-unregister.php` `{token}` | remove it (only the caller's own) |
| `POST profile.php` `{notify?}` | `notify: {turn?, round?, results?, joined?}` as booleans; the ones left out keep their value. `me.php` returns all four (`notify`) |

### Sending (`private/push.php`)
- `push_notify(room, actor, events)` runs from the game service after the commit and the live `PATCH`. Each
  change lists its events (`join_room`, `start_round`, `make_move`, `stop_round`; a round's end comes from
  `finish_round`). It drops the actor, keeps for each player the first event their switches allow, then sends to
  every token of each player. `push_sender()` picks `fcm_send`, or nothing when Firebase is off; tests
  set a recorder.
- One FCM v1 request per token: `POST https://fcm.googleapis.com/v1/projects/{project}/messages:send` with
  `{message: {token, webpush: {headers: {TTL, Urgency: high|normal, Topic: room-{code}}, data: {kind, code, title,
  body, ttl}}}}`.
  The message is data-only, so our service worker decides how it looks.
- The texts are in the token's `lang`. Room and player names are cut to 40 characters.
- At most 2 s for all the sends of one request (a short timeout on each call), so a move never waits long. Errors
  are logged and never fail the move. If FCM answers `UNREGISTERED`/404, or `INVALID_ARGUMENT` about the token, the
  token is deleted.
- Uses the existing transport (`firebase_transport`), so tests use the fake one and never reach Google. Tests check
  who gets what, the skip rules, the payload shape and that dead tokens are removed.
- The test API (`dev/` root) sends too: same project, but the test site's origin has its own service worker and so
  its own tokens. Production and test never cross.
- Later, if a request ever has many sends: queue them in a table and send from cron. It's not needed for 2–4 players.

## Android app (TWA)
- Found on the test site (2026-12-15, Android Chrome): notifications arrive, "Your turn" too, but don't pop up over
  the screen. On Android the channel decides that, and for a website Chrome owns the channel (one per site); the site
  can't ask for a pop-up. The player can turn on "Pop on screen" in the notification's settings (long-press it).
  The Android app should create its own channel with high importance, so "Your turn" pops up from the start.
- The shell enables notification delegation (`enableNotifications: true` in the PWABuilder/Bubblewrap config in
  `android/`). Notifications then show as Rungly, with its icon, and open the app.
- Android 13 and later: the system permission dialog appears when the app asks (the Settings row or the room card).
- Needs Chrome (or another browser that supports TWA) on the phone, and a valid `assetlinks.json` on the domain.

## iOS
- Only as a Home Screen app (iOS 16.4 or later). Same code; no TWA. In Safari the Settings row explains how to add it.

## Privacy
- New stored data: the device's push token and its app language, linked to the player's uid. No message content
  is stored.
- Deleted when the player turns push off or signs out on that device, after 60 days unseen, when FCM says it's dead,
  and with the account (`delete_account` removes every token of the uid).
- `app/public/privacy.html` and the store's data-safety form (`store-listing.md`) list it: "Device push token, to
  send game notifications; not shared; deleted with the account".
- Google receives the token and the message text when it delivers. Studio docs list Firebase already; add "Cloud
  Messaging" to it.

## Setup the user does (Firebase settings: agents don't change them)
1. Firebase console → project `rack-o` → Project settings → Cloud Messaging: check that the **Firebase Cloud
   Messaging API (V1)** is enabled.
2. Same page → Web Push certificates → **Generate key pair**. The public key goes in the app config.
3. Check that the service account's role allows sending (`cloudmessaging.messages.create`; the default
   "Firebase Admin SDK" role does).
4. Deploying the server change to production (`rungly.mory-soft.com`) needs the user's yes, as always.

## Build order
1. Server: table, column, `push.php`, the two endpoints, tests (`npm run test:server`). **Done 2026-12-14.**
2. App: `push.ts`, service worker handlers, the Settings group and the room card. **Done 2026-12-14** (not tried
   with a real key yet).
3. Test on `studio.mory-soft.com/rungly/dev/` with two devices: desktop Chrome, Android Chrome, iOS Home Screen.
4. Android shell: notification delegation, when `android/` is made.
5. Privacy page, data-safety form, `credits.md` (no new library: `firebase/messaging` is part of `firebase`).
