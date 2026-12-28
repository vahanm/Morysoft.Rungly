# Credits

Every third-party or generated asset and library. "To check" means the source or licence is not confirmed yet.

## Assets
| Asset | Where | Source | Licence | AI-generated |
|---|---|---|---|---|
| App icon "number row filled" (`images/touch/8673514_ic_fluent_number_row_filled_icon_*`, `favicon.ico`) | manifest, favicon | Microsoft Fluent UI System Icons (file name from an Iconfinder download) | MIT (Fluent UI System Icons) — to check against the download | No |
| Background images `images/back-1.jpg`, `back-2.jpg`, `back-3.jpg` | 2023 PHP interface | to check | to check | to check |
| Emoji pictures (`emoji` in the database, `emoji.json`) | profile pictures | hot-linked from Facebook's CDN (`static.xx.fbcdn.net`) | to check; replace with an emoji set with an open licence | No |
| Rungly icon (`app/public/icon.svg`, `app/public/icons/`) | new app: icon, favicon, PWA; the R on card backs and faces | drawn in SVG by an AI agent from the user's direction (concept D, 2026-12-14) | own | Yes (AI-made, user-approved) |
| Fonts Outfit, Inter | whole app | Google Fonts | SIL Open Font License 1.1 | No |
| Bootstrap Icons 1.11.0 | whole app | jsDelivr CDN | MIT | No |

## Libraries (npm, `package.json`)
React, React DOM, React Router (MIT); Vite, @vitejs/plugin-react (MIT); Firebase JS SDK (Apache-2.0);
Framer Motion (MIT); lucide-react (ISC); clsx (MIT); tailwind-merge (MIT).
PHP: `google-api-php-client-main` (Apache-2.0) for the service-account token.
New app (`app/`): Preact, @preact/signals (MIT); Vite, @preact/preset-vite (MIT); Firebase JS SDK (Apache-2.0);
@fontsource/inter, @fontsource/outfit (SIL OFL 1.1); qrcode-generator 1.5 by Kazuhiko Arase (MIT) for the lobby QR code.
Android build (`android-offline/`): Capacitor core, CLI, Android, App and Push Notifications (MIT); AndroidX and Firebase
Cloud Messaging (Apache-2.0).
Store app (`android-store/`): Capacitor core, CLI, Android and App (MIT); AndroidX (Apache-2.0); no Firebase, no
qrcode-generator.
Game sounds are tones made in code (Web Audio), not recordings. The build writes `licenses.txt` (About, "Open-source
licences") from the licence files of every package it bundles.

## Services
Firebase (Auth, Realtime Database, Hosting, Analytics); api.qrserver.com (QR codes).

## Generated content
- 2026-12-13: AGENTS.md and the docs set were written by an AI agent from the code and git history; reviewed by the user.
- 2026-12-14: the new app (`app/`), its bots, the How to play text and the draft privacy page (`app/public/privacy.html`)
  were written by an AI agent; the privacy text is a draft for the test build, to be approved by the user.
- 2026-12-14: the Russian, Armenian, Spanish, Italian and German texts of the new app (`app/src/core/lang/`) were
  translated by an AI agent from the English; drafts until the user (or a native speaker) reviews them.
- 2026-12-28: the store app's new texts in six languages and its privacy policy (`app/offline-build/privacy.html`) were
  written by an AI agent; drafts until the user reviews them.
- Earlier code: some commits may be AI-assisted (`.gemini/` notes exist); not recorded per change.
