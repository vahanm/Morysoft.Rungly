// The game rules for games on this device (play with bots): a line-by-line copy of server/api/private/rules.php,
// pure and deterministic like it. Online games never use this; the server's copy decides them. Change both together,
// and keep app/tests/rules.test.ts in step with server/tests/rules_test.php.

export const RACK_SIZE = 10;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
/** A rack scoring more than this ends the round (a full ordered rack; with 2 players also a run of 3 or more). */
export const WIN_ABOVE = 50;
/** Powerful mode: the two Jokers' card numbers (above any deck's numbers). */
export const JOKERS = [101, 102];
/** Powerful mode: the powerups and their prices in power points, POWER_BUDGET of them every round. */
export const POWERS = { peek: 4, second: 5, shuffle: 1, redeal: 1, shift: 3, pile: 3, take: 3, look: 2, last: 3 } as const;
export type PowerKey = keyof typeof POWERS;
/** These work all round (bought once or not at all); the others are counts, one use each. */
export const ROUND_POWERS: PowerKey[] = ['peek', 'second'];
export const POWER_BUDGET = 10;
/** How many of each a player may buy for a round (rules.php POWER_LIMITS). */
export const POWER_LIMITS: Record<PowerKey, number> = { peek: 1, second: 1, shuffle: 5, redeal: 3, shift: 4, pile: 3, take: 3, look: 5, last: 3 };
/** A room's power points each round: at least this, at most powerPointsMax (rules.php). */
export const POWER_POINTS_MIN = 5;
/** The cost of buying every powerup that is on up to its limit (66 with all on). */
export function powerPointsMax(off: PowerKey[] = []): number {
  return (Object.keys(POWERS) as PowerKey[]).reduce((n, k) => n + (off.includes(k) ? 0 : POWERS[k] * POWER_LIMITS[k]), 0);
}
/** From the discards reaches the cards under the top one, this many (rules.php PILE_REACH). */
export const PILE_REACH = 3;
/** Powerful scoring: the round winner gets this for each player in the round. */
export const WIN_BONUS = 25;
export const isJoker = (card: number) => card > 100;

export type MoveType = 'draw' | 'swap' | 'discard';
export type Source = 'deck' | 'bottom' | 'drawn' | 'discard';
export interface Round {
  players: string[];
  seed: number;
  status: 'playing' | 'won' | 'ended';
  turn: string | null;
  deck: number[];
  discards: number[];
  drawn: number | null;
  racks: Record<string, number[]>;
  move_no: number;
  winner: string | null;
}
export type Move = { type: 'draw' } | { type: 'discard' } | { type: 'swap'; source: 'drawn' | 'discard'; slot: number };
export interface MoveRecord {
  uid: string; type: MoveType; source: Source | null; slot: number | null; card_in: number | null; card_out: number | null; move_no: number;
}

/** A move the rules refuse; reason is the same code the server returns. */
export class RuleError extends Error {
  reason: string;
  constructor(reason: string) { super(reason); this.reason = reason; }
}

export function deckSize(players: number): number {
  if (players < MIN_PLAYERS || players > MAX_PLAYERS) throw new RuleError('bad_player_count');
  return 20 + 10 * players;
}

/** xorshift32, as in PHP: the next state, never 0. */
export function nextRandom(state: number): number {
  let x = state >>> 0;
  if (x === 0) x = 0x9e3779b9;
  x = (x ^ (x << 13)) >>> 0;
  x = (x ^ (x >>> 17)) >>> 0;
  x = (x ^ (x << 5)) >>> 0;
  return x;
}

export function shuffleCards(cards: number[], seed: number): number[] {
  const out = [...cards];
  let state = seed;
  for (let i = out.length - 1; i > 0; i--) {
    state = nextRandom(state);
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function deal(players: string[], seed: number, first: string | null = null): Round {
  const size = deckSize(players.length);
  if (players.some((uid) => typeof uid !== 'string' || uid === '')) throw new RuleError('bad_player');
  if (new Set(players).size !== players.length) throw new RuleError('bad_player');
  if (first !== null && !players.includes(first)) throw new RuleError('bad_player');
  const cards = shuffleCards(Array.from({ length: size }, (_, i) => i + 1), seed);
  const racks: Record<string, number[]> = {};
  for (const uid of players) racks[uid] = cards.splice(0, RACK_SIZE);
  const discards = cards.splice(0, 1);
  return { players: [...players], seed, status: 'playing', turn: first ?? players[0]!, deck: cards, discards, drawn: null, racks, move_no: 0, winner: null };
}

export function nextPlayer(round: Round, uid: string): string {
  const index = round.players.indexOf(uid);
  if (index < 0) throw new RuleError('not_in_round');
  return round.players[(index + 1) % round.players.length]!;
}

/** Applies one move by uid: [the new round, the move record]. The round passed in is not changed. */
export function applyMove(before: Round, uid: string, move: Move): [Round, MoveRecord] {
  if (before.status !== 'playing') throw new RuleError('round_over');
  if (!before.racks[uid]) throw new RuleError('not_in_round');
  if (before.turn !== uid) throw new RuleError('not_your_turn');
  const round: Round = { ...before, deck: [...before.deck], discards: [...before.discards], racks: { ...before.racks, [uid]: [...before.racks[uid]!] } };
  const record: MoveRecord = { uid, type: move.type, source: null, slot: null, card_in: null, card_out: null, move_no: 0 };
  if (move.type === 'draw') {
    if (round.drawn !== null) throw new RuleError('already_drawn');
    if (round.deck.length) { round.drawn = round.deck.shift()!; record.source = 'deck'; }
    else if (round.discards.length) { round.drawn = round.discards.pop()!; record.source = 'bottom'; }
    else throw new RuleError('nothing_to_draw');
    record.card_in = round.drawn;
  } else if (move.type === 'swap') {
    const slot = move.slot;
    if (!Number.isInteger(slot) || slot < 0 || slot >= RACK_SIZE) throw new RuleError('bad_slot');
    let card: number;
    if (move.source === 'drawn') {
      if (round.drawn === null) throw new RuleError('nothing_drawn');
      card = round.drawn;
      round.drawn = null;
    } else if (move.source === 'discard') {
      if (round.drawn !== null) throw new RuleError('already_drawn');
      if (!round.discards.length) throw new RuleError('no_discard');
      card = round.discards.shift()!;
    } else throw new RuleError('bad_move');
    const rack = round.racks[uid]!;
    const out = rack[slot]!;
    rack[slot] = card;
    round.discards.unshift(out);
    Object.assign(record, { source: move.source, slot, card_in: card, card_out: out });
    if (score(rack, round.players.length) > WIN_ABOVE) { round.status = 'won'; round.winner = uid; }
  } else if (move.type === 'discard') {
    if (round.drawn === null) throw new RuleError('nothing_drawn');
    record.card_out = round.drawn;
    round.discards.unshift(round.drawn);
    round.drawn = null;
  } else throw new RuleError('bad_move');

  let next = round;
  if (round.status === 'won') round.turn = null;
  else if (move.type !== 'draw') { round.turn = nextPlayer(round, uid); next = turnPileOver(round); }
  next.move_no++;
  record.move_no = next.move_no;
  return [next, record];
}

/** At the end of a turn with the deck empty, the discards under the top card become the deck, oldest first. */
export function turnPileOver(round: Round): Round {
  if (round.deck.length || round.discards.length <= 1) return round;
  return { ...round, deck: round.discards.slice(1).reverse(), discards: [round.discards[0]!] };
}

export function endRound(round: Round): Round {
  if (round.status !== 'playing') throw new RuleError('round_over');
  const discards = round.drawn !== null ? [round.drawn, ...round.discards] : round.discards;
  return { ...round, discards, drawn: null, status: 'ended', turn: null };
}

/** The rack with each Joker replaced by the number (1 to the deck's highest) that scores best; on a tie the lowest.
 *  A Joker is a real number: never one already in the rack (37, Joker, 38 can't be in order).
 *  Without Jokers the rack itself (server: resolve_jokers). */
export function resolveJokers(cards: number[], players: number, points: (rack: number[]) => number = (r) => plainScore(r, players)): number[] {
  const slots = cards.flatMap((c, i) => (isJoker(c) ? [i] : []));
  if (!slots.length) return cards;
  const size = 20 + 10 * players;
  let best = cards, bestScore = -1;
  const rack = [...cards];
  const tryFrom = (k: number) => {
    if (k === slots.length) {
      const got = points(rack);
      if (got > bestScore) { bestScore = got; best = [...rack]; }
      return;
    }
    for (let v = 1; v <= size; v++) { if (rack.includes(v)) continue; rack[slots[k]!] = v; tryFrom(k + 1); }
  };
  tryFrom(0);
  return best;
}

/** The parts of a rack's score: 5 per ordered card from the left, and the bonuses of a full ordered rack. */
export function scoreParts(cards: number[], players: number): { ordered: number; longest: number; full: number; chain: number } {
  return plainParts(resolveJokers(cards, players), players);
}

function plainScore(cards: number[], players: number): number {
  const p = plainParts(cards, players);
  return p.ordered * 5 + p.full + p.chain;
}

function plainParts(cards: number[], players: number): { ordered: number; longest: number; full: number; chain: number } {
  let last = -1, ordered = 0, longest = 1, run = 1;
  for (const card of cards) {
    if (card <= last) break;
    if (card === last + 1) run++;
    else { if (run > longest) longest = run; run = 1; }
    if (run > longest) longest = run;
    last = card;
    ordered++;
  }
  if (ordered !== RACK_SIZE) return { ordered, longest, full: 0, chain: 0 };
  if (players === 2) return { ordered, longest, full: 0, chain: longest > 2 ? 25 * 2 ** (longest - 3) : 0 };
  return { ordered, longest, full: 25, chain: longest > 2 ? 25 * 2 ** (longest - 2) : 0 };
}

/** A rack's score (game-rules.md), the same numbers as the server's score(). */
export function score(cards: number[], players: number): number {
  const p = scoreParts(cards, players);
  return p.ordered * 5 + p.full + p.chain;
}

export function roundScores(round: Round): Record<string, number> {
  const out: Record<string, number> = {};
  for (const uid of round.players) out[uid] = score(round.racks[uid]!, round.players.length);
  return out;
}

// ---- Powerful scoring (game-rules.md, Powerful mode; server: chain_points ... round_scores) ----
// rowPoints per ordered card from the left (a tenth of the deck: 4, 5 or 6), for everyone; every chain of 3 or more next numbers anywhere in the rack, priced by
// chainPoints: in full for the round's winner, half for everyone else; the winner also gets WIN_BONUS per player.

/** A chain's price for the winner: 20 for 3 cards, then 10, 20, 30... more for each card more. Always even. */
export function chainPoints(length: number): number {
  return length < 3 ? 0 : 20 + 5 * (length - 3) * (length - 2);
}

export interface PowerParts { ordered: number; chains: number[] }

/** A rack without Jokers: the cards in order from the left, and the lengths of its chains, bottom first. */
export function powerParts(cards: number[]): PowerParts {
  let ordered = 0, last = -1;
  for (const card of cards) { if (card <= last) break; last = card; ordered++; }
  const chains: number[] = [];
  let start = 0;
  for (let i = 1; i <= cards.length; i++) {
    if (i < cards.length && cards[i] === cards[i - 1]! + 1) continue;
    if (i - start >= 3) chains.push(i - start);
    start = i;
  }
  return { ordered, chains };
}

/** Points for each card in order from the left in a Powerful rack: a tenth of the deck (server: row_points). */
export function rowPoints(players: number): number {
  return deckSize(players) / 10;
}

export function powerPoints(parts: PowerParts, players: number, won: boolean): number {
  let points = parts.ordered * rowPoints(players);
  for (const length of parts.chains) points += won ? chainPoints(length) : chainPoints(length) / 2;
  return points + (won ? WIN_BONUS * players : 0);
}

/** A Powerful rack's score and its parts, each Joker counted as the number that scores best (server: power_score). */
export function powerScore(cards: number[], players: number, won: boolean): PowerParts & { total: number; won: boolean; bonus: number; orderPoints: number } {
  const points = (rack: number[]) => powerPoints(powerParts(rack), players, won);
  const parts = powerParts(resolveJokers(cards, players, points));
  return { ...parts, total: powerPoints(parts, players, won), won, bonus: won ? WIN_BONUS * players : 0, orderPoints: parts.ordered * rowPoints(players) };
}

/** The highest total at or above the target; on a tie the earlier seat (totals in seat order). */
export function matchWinner(totals: [string, number][], target: number): string | null {
  let winner: string | null = null, best = -1;
  for (const [uid, total] of totals) if (total >= target && total > best) { winner = uid; best = total; }
  return winner;
}
