# Design (as built)

Design canvases: Interface and Gameplay (links in `AGENTS.md`); the new app (`app/`) is built from them. The sections on the
old React app describe it as it was.
Any visible change is shown first and waits for the user's approval.

## Direction
Dark "glass" look: deep navy background, translucent panels with a light border and blur, violet and cyan glows.
Cards are tall tiles in a vertical rack; consecutive runs get alternating colours; cards in order are marked correct.

## Tokens (`src/index.css`, `:root`)
| Token | Value | Role |
|---|---|---|
| `--bg-dark` | `#0d0d1a` | page background |
| `--bg-deep` | `#1a1a2e` | deeper panels |
| `--primary-glow` | `#6c5ce7` | primary actions, deck count |
| `--secondary-glow` | `#00d2d3` | the drawn ("NEW") card, info |
| `--accent-pink` | `#ff9ff3` | accents |
| `--accent-orange` | `#feca57` | accents |
| `--glass-bg` / `--glass-border` | white 5% / 12% | glass panels |
| `--card-gradient` | `#6c5ce7 → #341f97` | card faces |
| `--radius-sm/md/lg` | 8 / 16 / 24 px | corners |

Fonts: Outfit (headings, numbers) and Inter (text), from Google Fonts. Icons: Bootstrap Icons (CDN).

## Screens
- Login modal (email, password, register) over every page until signed in; `/rules` is open without login.
- Rooms (`/rooms`): the player's rooms, new room with its settings, join by id.
- Lobby (`/game/:id` before the first deal): players, settings badges, invite link, copy/share, QR, Start (organizer).
- Table (`/game/:id`): turn indicator, deck / discard / drawn card, the rack with slot scores (5…50), Touch Safe Mode
  switch, players with totals and mini racks; round-winner and match-champion overlays.
- New app (`app/`, 2026-12-14) table: deck and discard pile as stacks (at most 3 cards shown, growing right-down, flat, 1px edges); card backs are lavender (`#d9d4ff`, violet edge) with the deep violet R of the icon, tilted like the icon; open cards have their number in the top-left corner and a faint tilted R (14%) in the middle, under the numbers (Gameplay canvas, "Light card back and the R on faces": back E, face 2; 2026-12-14). The drawn card lies on the discard pile shifted right (white, cyan outline); the discard under it stays readable but cannot be taken. Moves fly: a drawn card flies face down and turns over on landing; a swap sends the new card into its row and the old one onto the pile at once; other players' cards go out to and come in from the side of the screen. Flights last 0.3–0.6 s and cover the server request; reduced motion skips them. Canvas: Gameplay, "Start of my turn".
- New app, play with bots (2026-12-14, Interface canvas row "Offline play with bots", Gameplay board "Playing with bots"): "Play with bots" on Rooms and Sign in; with no connection a banner, New room and Join greyed, and the saved bot game under "On this device"; bot chips carry a robot mark and pulsing dots while thinking.
- New app, wide screens (900 px and up): the rooms list beside the open room; the table puts the rack on the left and players, piles and hint on the right (RoomsWide, TableWide).
- New app, round end (2026-12-14, Gameplay canvas "Round over: you lost" and "Round over: you won"): the title (Rack complete! / {name} wins round {n}), then
  every rack side by side in a row that scrolls sideways: yours first (violet edge), then the winner's (green), then the
  rest by round score; each with the name, the round points and "complete" or "{n} in order". Racks are at least 150 px
  wide, as many show as fit and they stretch when all fit; otherwise dots and "Swipe for more racks" show under them.
  The points breakdown shows only to the winner. Then the score table (round, total) and Deal next round: online every player has it, locked for the first 5 s so everyone sees the result (2026-12-15); a same-moment second tap just shows the new round.
  The round that ends a match shows first, with "See the match result"; Match over has "Last round" to go back.
- Name and icon (2026-12-14, Interface canvas "Name and logo", concept D): Rungly; a cream card tilted on dark violet, an R drawn as shapes and cut into five rows like the rack (violet, light at the top), the gold chain line on its upright, 1 low left and 60 high right. `app/public/icon.svg` is the source; maskable and Apple icons put the card inside the safe zone on a full-bleed background. The in-app logo (sign-in, invite) is the same icon.
- New app, studio basics (2026-12-14, Interface canvas row "Studio basics"): Settings has a Language row (native name, opens a sheet of the six languages, each with its English name under it), About under Help (icon, name, by Morysoft and the version, credits, open-source licences `licenses.txt`, support, © Morysoft), an App group after Game (Interface canvas "Install and updates in Settings", studio docs/web/pwa.md, as in Planet ASH): Install app where the browser can install (its prompt; on iPhone/iPad the Share → Add to Home Screen hint), the Version row (number, state and one action: Up to date + Check, Checking, Downloading {version} with progress, paused or failed, Ready + Update, Updating, Update failed, Offline) and Reload game in the installed app. 7 quick taps on the Version row (not its button; a countdown from the 4th, then "Developer mode on") show an English-only Developer section with a dashed edge: Developer mode, Show bots' racks, Deal nearly sorted racks. A downloaded update also shows a violet notice on Rooms (Update, ✕ for this visit); after the update a toast says "Updated to {version}". Toasts let taps through.
- New app, push notifications (2026-12-14, Interface canvas row "Push notifications", `push.md`): a Notifications group in Settings after Game, signed in only: the main switch for this device (bell icon; Off, Asking, On; Blocked and iPhone-in-Safari say what to do instead), and when on, one switch per event, indented: Your turn, New round, Results, New players. In an online room, while the others play, a card above the rack (bell badge, "Get notified when it's your turn", Not now / Turn on) until push is on or Not now is tapped.
- New app, Powerful mode (2026-12-15, Gameplay canvas row "Powerful mode"): New room has a Game choice (Classic, Powerful). Jokers are pink (`#ff6fd0` star, `#c2188f` edge, `#a3127a` ink): a star in the card corners and a large one in the middle; in the rack a star with the number it counts as; a Joker that scores nothing yet (above the ordered part, in no chain) shows, at half opacity and with no sign, the number that would fit between its neighbours, nearest its row's place (2026-12-19). Powerups sheet (from Powerups in the lobby and on the round result; since 2026-12-19 it no longer opens by itself when a round ends): three groups (All round, Before your first move, Once each), each row an icon, name, gold bolt price chip and a tick (Peek, Second draw) or −/+ count; a 10-dot gold meter with the points left; Clear and Ready. Prices carry a gold lightning bolt so they don't read as counts. At the table a row of power chips under the rack (Peek shows "on all round"; the others are buttons while they can be used; Shuffle and Redeal ask for a second tap); Peek puts the top card in a small chip on the deck. From the discards and Take a card open sheets to pick the card, then the hint asks for my row; Look asks first, then shows the racks for 5 s. Scoring (2026-12-16, boards "Powerful · round over"): the round result lists my points part by part (in order, each chain in gold, "half" when I didn't win, the win bonus); losers' racks show a dimmer gold chain edge. During the round each player chip shows a green `+N` after the match total (what they get if someone else wins now) and a line above my rack spells mine out.
- Powerup sheets (2026-12-20, Gameplay canvas "a dialog for every powerup"): every powerup chip opens a bottom sheet with the powerup's icon tile and price in the head, and nothing is used before its button. Shift: my rack, tap to select (gold), a second tap unselects, a third row starts again; the button names the swap. Shuffle, Redeal, Second draw: a confirm sheet with my rack (Second draw: the drawn card). Look: one player's rack at a time with a tab per player, no timer, my turn only; Look stays on the bar ("again this turn"). Take a card: their rack and mine side by side, pick both; their numbers show after Look; banners above the buttons offer Look (in Take a card) and Take a card (in Look). From the discards: the top card dimmed ("Top · free"), then the 2nd to 4th as table cards, then my rack. No more "Tap again" on chips.
- Powerup info (2026-12-20, Gameplay canvas "a powerup's info sheet" and "how each powerup works"): in the shop each powerup's icon has a small ⓘ badge and is a button ("How Shift works"). It opens a sheet over the shop: icon, price, when it works (gold), the powerup's animation (`PowerDemo.tsx`, CSS loops of 4.5 s, still for reduced motion), how to use it, a line on buying it more than once (not for Peek and Second draw), and Got it. Closing it goes back to the shop.
- Whose turn and the deck (2026-12-20, Gameplay canvas "Whose turn · highest number"): on my turn "Your turn" (Outfit 19, cyan) heads the hint beside the cards, and the screen's edge lights cyan, brightening and fading twice (2.4 s each) and then staying as a still light until the turn ends (still only, for reduced motion). The room's subtitle shows a small blank card and the deck's highest number after the mode ("Powerful · ▯ 50 · To 500"), in the subtitle's own colour. On phones (under 900 px wide) the rack's rows share the height the table leaves, 46 px down to 40 px (the least, for touch), then the screen scrolls; under 860 px tall the gaps are 10 and the bottom margin 12. The powerups under the rack are 44 × 44 icon buttons on one row (name and state in the label, a gold count when more than one).
- Last chance (2026-12-20, Gameplay canvas "Powerful · Last chance"): an hourglass icon. During the last chances the player chips show a green ✓ for racks in order and a gold ⌛ with the chances left; players with none are dimmed (skipped), in-order ones without chances green. My last-chance turn: "Your last chance" heads the hint, and a gold banner above the rack says whom to beat (green when I'm in order) with Give up / Stop here, which asks in a bottom sheet. Others see "Last chances" over the hint. A round with several racks in order says so under the result title.
- Profile (`/profile`), Settings (`/settings`, placeholder), Rules (`/rules`). Top bar and bottom navigation.

## Gaps against the studio standards
- `index.html` disables zoom (`maximum-scale=1, user-scalable=no`).
- `alert()` for "link copied" (studio: no native dialogs).
- Settings has none of the studio rows (sound, language, privacy, support, version).
- All strings are hard-coded English; no languages.
- Safe-area insets, 48 px touch targets and reduced motion not checked yet.
