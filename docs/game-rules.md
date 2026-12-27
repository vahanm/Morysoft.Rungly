# Game rules (as built)

The rules below are what the server runs today (`api-actions.php`, `functions.php`) and what the client shows
(`src/components/GameBoard.jsx`, `src/utils/scoring.js`). They follow another publisher's card game; before a
release the rules text, the names ("Rack-O" for a full rack) and the in-game rules page (`RulesView.jsx`) are
rewritten in our own words, and any rule we change is recorded in `decisions.md`.

## Players and cards
- 2–4 players in a room. The organizer starts a round once 2 or more have joined (checked in the client only).
- The deck is numbered 1 to `20 + 10 × players`: 1–40 for 2 players, 1–50 for 3, 1–60 for 4.
- Deal: the deck is shuffled, each player gets 10 cards in dealt order (the rack, left to right), one card starts
  the discard pile, the rest is the deck (face down).
- The first round starts with the first player who joined; a new round starts with the player whose turn it was.

## A turn
1. Either take the top discard and swap it with one rack card, or
2. Draw the top deck card, then swap it with one rack card or discard it.
- The swapped-out card goes on top of the discard pile. Turn order is the join order.
- When a turn ends with the deck empty, the discard pile under its top card is turned over into a new deck, not shuffled, so the oldest discard is drawn first (2026-12-14; before that a draw took the oldest discard straight from the pile, the same order). The top card stays as the discard pile.
- Touch Safe Mode (client): a rack card is swapped on the second tap; on by default on touch screens.

## Scoring a rack
- Count the cards from the left while each is higher than the one before; stop at the first lower card. Each
  counted card scores 5 (a full ordered rack: 50).
- Bonus only for a full ordered rack (all 10), by its longest run of consecutive numbers (e.g. 20, 21, 22):
  - 2 players: run of 3 → +25, and the bonus doubles with each extra card (4 → +50, 5 → +100, 6 → +200).
  - 3–4 players: +25 for the full rack, plus 25 × 2^(run − 2) for a run of 3 or more
    (full rack: 75; run 3: 125; run 4: 175; run 5: 275).
- The same formula is in PHP `score()` and `src/utils/scoring.js`; they must stay equal.

## Ending a round and a match
- A round ends when a rack scores more than 50: a full ordered rack with 3–4 players, a full ordered rack with a
  run of 3 or more with 2 players. That player wins the round ("RACK-O!" overlay).
- Every player's rack is scored at the end of the round; scores add up over the rounds of the room's history.
- The match winner is the highest total at or above 500 (computed in the client). "Start new match" archives the
  rounds (`sets`) and starts again from 0.

## Room settings (chosen when the room is made)
`show_closed_cards` (the deck order), `show_new_card` (other players see the drawn card), `show_open_cards` (the
discard pile), `show_player_cards` (other players' racks), `show_player_score`. They only hide things in the
interface; the data is still sent to every client.

New app and backend v2: `show_deck`, `show_drawn`, `show_discards`, `show_racks`, `show_scores`, all **off** by
default since 2026-12-16 (the organizer turns them on in New room; an API call without them gets them off).

## Game modes (new app and backend v2, 2026-12-15)
A room is made as **Classic** (the rules above) or **Powerful**; since 2026-12-20 New room offers Powerful first and
chosen. Games with bots are always Classic. Two on this device (2026-12-27: two players, open racks) offers both, with
Powerful first and chosen.

**Powerful for two on this device (2026-12-27).** The Powerful rules below for 2 players, with these differences:
- 5, 10, 15 or 20 power points each round (10 by default); each player picks on their own half before the first round and
  after every round, and the picks are kept.
- No Look (the racks are open) and no Take a card.
- Peek costs 2 instead of 4 and only counts when both players buy it: then the deck's top card lies face up for both all
  round. The round can't be dealt while only one of them has it.
- The other prices, limits and the scoring are the rooms' own. Powerups are used on the table, without dialogs.

**Jokers.** A Powerful deck adds 2 Jokers (stored as cards 101 and 102). A Joker counts as whatever number fits
between its neighbours: for scoring and for winning the rules try every value from 1 to the deck's top card and keep
the best score (the lowest value on a tie), so a Joker carries a chain (19, 20, J, 22 is a chain of 4). Ordering is
strict: two equal numbers break the order. A Joker is a real number: never one already in the rack (2026-12-20), so
37, J, 38 can't be in order; when the order already broke below it and no number fits between its neighbours, the
rack shows the Joker as an error (a coral star and ✕).

**Room powers (2026-12-20).** The organizer chooses in New room how many power points each player gets every round:
10 by default, at least 5, at most what buys every powerup that is on up to its limit (66 with all nine on, 63 with
Redeal off), in steps of 5 or typed. The organizer can also switch powerups off (at least one stays on); a switched-off
powerup isn't in the shop. Powerful rooms have no "Everyone sees" settings: the server makes them all off (seeing more
is for powerups, `planned.md`); older Powerful rooms keep theirs, and Look stays off where every rack shows. Switching one off lowers the most, and the
points with it. Neither can change after the room is made. Old rooms keep 10 and every powerup on.

**Limits per player and round:** Shuffle 5, Redeal 3, Shift 4, From the discards 3, Take a card 3, Look 5, Last
chance 3; Peek and Second draw once.

**Powerups.** Before every round each player has the room's power points (a new lot each round; unspent points are lost).
Picks are kept per player in the room and bought again at every deal, so the same picks are offered next round; they
can be changed any time between rounds. Everything bought lasts one round.

| Powerup | Price | Use |
|---|---|---|
| Peek | 4 | All round: you see the top card of the deck, and the card another player draws from it stays face up for you until it is placed (hand view `peeked_drawn`, 2026-12-19) |
| Second draw | 5 | All round, once a turn: discard the drawn card and draw again |
| Shuffle my rack | 1 each | Before your first move, on your turn: your 10 cards are shuffled; not a turn |
| Redeal my rack | 1 each | Before your first move, on your turn: your rack goes under the deck, 10 new cards from the top (deck of 10 or more); not a turn |
| Shift | 3 each | Your turn: swap two of your own cards |
| From the discards | 3 each | Your turn: take one of the 3 cards under the top of the discard pile (2nd to 4th; the top card is free anyway) into a row; the old card goes on top of the pile. Changed 2026-12-20 from any card, so the pile can't be looked through and the move cancelled |
| Take a card | 3 each | Your turn: trade one of your rows with a row of another rack (face down unless racks are shown or you just looked); if either rack is now in order, it counts as in order (you first); off during the last chances |
| Look | 2 each | On your turn: every other rack, no time limit; used up the first time, then free again until your turn ends (2026-12-20); not offered when the room shows racks; not a move |
| Last chance | 3 each | One more turn after a rack is in order (2026-12-20, below) |

Shift, From the discards and Take a card end the turn like a swap; none can be used with a drawn card. Every powerup asks in a sheet before it is used (2026-12-20). Take a card shows the other rack's numbers when you used Look this turn.

**Last chance (2026-12-20, the user's design; `rules.php` `settle`).** In Powerful a rack in order doesn't end the
round at once:
- When a move puts a rack in order (only the racks the move changed are checked, as in Classic) and any player holds a
  Last chance (its owner too), the **last chances** begin. The move ends the turn.
- Turns go on in seat order, but only players with a chance left play; the rest are skipped. Each turn uses one
  chance when it ends. Take a card is off for everyone.
- A player in order may play their own chance to score more. A move that breaks the last rack in order brings normal
  play back for everyone; used chances stay used, the rest stay for a later rack in order.
- **Give up** (`give_up`, called Stop here when in order) ends all of that player's chances and their turn (a drawn
  card goes on the pile).
- When nobody has a chance left, every rack in order is scored as the winner's; the highest wins, a tie goes to the
  one in order first. The others, beaten racks in order too, score as losers. With nobody holding Last chance this is
  today's rule (one rack in order wins at once).
- Nobody sees who bought it until a rack is in order; then the chips show ✓ for racks in order and ⌛ with the
  chances left (`table_view`: `last_chances`, each player's `last`, `in_order`, `if_won`).
- The server's stop-the-round action (no button in the app) scores the last chances as if they had run out.

**Scoring (2026-12-16, the user's numbers).** Winning a round is decided as in Classic (a full ordered rack; with 2
players also a chain of 3). The points are Powerful's own (`rules.php` `power_score`, `rules.ts` `powerScore`):
- For each card in order from the bottom, a tenth of the deck (`row_points`: 4 with 2 players, 5 with 3, 6 with 4;
  5 in every room until 2026-12-20), for everyone (no +25 for a full rack). The points beside the rows show it
  (4, 8 … 40 with 2 players), which also hints which numbers belong in each row.
- Every chain of 3 or more next numbers counts, anywhere in the rack (also above the first card out of order).
  The winner's price for a chain of n cards is 20 + 5·(n−3)·(n−2): 20, 30, 50, 80, 120, 170, 230, 300 for 3…10.
- The round winner gets their chains in full plus 25 for each player in the round (50, 75, 100). Everyone else, and
  everyone in a round stopped without a winner, gets their chains at half (10, 15, 25, 40, …).
- Jokers count as the numbers that give the best Powerful score.
- During the round each player's chip shows `+N`, what they would get if someone else won now (others' only in
  rooms with `show_scores`), and a line above the rack spells mine out. The round result lists my points part by
  part (each chain, "half" for a loser, the win bonus).

## Known issues (as built)
- The round winner is found at the start of the *next* move: the check runs before a move is applied, so the
  winning swap is recorded one move later.
- After a round is won the server still accepts moves; only the client stops them.
- "New game" is shown to every player during a round; pressing it ends the round at once and the unfinished racks
  are scored into the history.
- The player count limit (4) and the minimum (2) are checked only in the client; a fifth player can join by link.
