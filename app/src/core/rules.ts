// The game rules for games on this device (bots, two players): a copy of server/api/private/rules.php, pure and
// deterministic like it. Look and Take a card are missing: no game on this device has them. Online games never use this; the server's copy decides them. Change both together,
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

export type MoveType = 'draw' | 'swap' | 'discard' | 'redraw' | 'shuffle' | 'redeal' | 'shift' | 'pile' | 'give_up';
export type Source = 'deck' | 'bottom' | 'drawn' | 'discard';
/** What a player holds this round; in_order: a stamp of when their rack got in order (Last chance). */
export type PowerBag = Partial<Record<PowerKey, number>> & { in_order?: number };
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
  /** Powerful mode only. */
  powers?: Record<string, PowerBag>;
  moved?: Record<string, boolean>;
  redrawn?: boolean;
}
export type Move = { type: 'draw' } | { type: 'discard' } | { type: 'swap'; source: 'drawn' | 'discard'; slot: number }
  // Powerful mode, each uses a powerup (rules.php apply_move). index: the discard that far under the top one.
  | { type: 'redraw' } | { type: 'shuffle' } | { type: 'redeal' } | { type: 'give_up' }
  | { type: 'shift'; slot: number; slot2: number } | { type: 'pile'; index: number; slot: number };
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

/** powers (Powerful mode): what each player bought; the deck gets the Jokers. */
export function deal(players: string[], seed: number, first: string | null = null, powers: Record<string, PowerBag> | null = null): Round {
  const size = deckSize(players.length);
  if (players.some((uid) => typeof uid !== 'string' || uid === '')) throw new RuleError('bad_player');
  if (new Set(players).size !== players.length) throw new RuleError('bad_player');
  if (first !== null && !players.includes(first)) throw new RuleError('bad_player');
  const numbers = Array.from({ length: size }, (_, i) => i + 1);
  const cards = shuffleCards(powers ? [...numbers, ...JOKERS] : numbers, seed);
  const racks: Record<string, number[]> = {};
  for (const uid of players) racks[uid] = cards.splice(0, RACK_SIZE);
  const discards = cards.splice(0, 1);
  const round: Round = { players: [...players], seed, status: 'playing', turn: first ?? players[0]!, deck: cards, discards, drawn: null, racks, move_no: 0, winner: null };
  if (powers) {
    round.powers = Object.fromEntries(players.map((uid) => [uid, { ...powers[uid] }]));
    round.moved = Object.fromEntries(players.map((uid) => [uid, false]));
    round.redrawn = false;
  }
  return round;
}

function checkSlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot >= RACK_SIZE) throw new RuleError('bad_slot');
  return slot;
}

/** Uses one of the player's powerups (an all-round one stays). Changes the round it gets. */
function usePower(round: Round, uid: string, key: PowerKey): void {
  const left = round.powers?.[uid]?.[key] ?? 0;
  if (left < 1) throw new RuleError('no_power');
  if (!ROUND_POWERS.includes(key)) round.powers![uid]![key] = left - 1;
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
  const powerful = !!before.powers;
  if (powerful) {
    round.powers = Object.fromEntries(Object.entries(before.powers!).map(([p, bag]) => [p, { ...bag }]));
    round.moved = { ...before.moved };
  } else if (move.type !== 'draw' && move.type !== 'swap' && move.type !== 'discard') throw new RuleError('bad_move');
  if (['shuffle', 'redeal', 'shift', 'pile'].includes(move.type) && round.drawn !== null) throw new RuleError('already_drawn');
  if ((move.type === 'shuffle' || move.type === 'redeal') && round.moved![uid]) throw new RuleError('already_moved');
  const record: MoveRecord = { uid, type: move.type, source: null, slot: null, card_in: null, card_out: null, move_no: 0 };
  if (move.type === 'draw') {
    if (round.drawn !== null) throw new RuleError('already_drawn');
    if (round.deck.length) { round.drawn = round.deck.shift()!; record.source = 'deck'; }
    else if (round.discards.length) { round.drawn = round.discards.pop()!; record.source = 'bottom'; }
    else throw new RuleError('nothing_to_draw');
    record.card_in = round.drawn;
  } else if (move.type === 'swap') {
    const slot = checkSlot(move.slot);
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
    // Powerful rounds decide the winner in settle (Last chance).
    if (!powerful && score(rack, round.players.length) > WIN_ABOVE) { round.status = 'won'; round.winner = uid; }
  } else if (move.type === 'discard') {
    if (round.drawn === null) throw new RuleError('nothing_drawn');
    record.card_out = round.drawn;
    round.discards.unshift(round.drawn);
    round.drawn = null;
  } else if (move.type === 'redraw') {
    if (round.drawn === null) throw new RuleError('nothing_drawn');
    if (round.redrawn) throw new RuleError('no_power');
    if (!round.deck.length) throw new RuleError('nothing_to_draw');
    usePower(round, uid, 'second');
    record.card_out = round.drawn;
    round.discards.unshift(round.drawn);
    round.drawn = round.deck.shift()!;
    round.redrawn = true;
    Object.assign(record, { card_in: round.drawn, source: 'deck' });
  } else if (move.type === 'shuffle') {
    usePower(round, uid, 'shuffle');
    round.racks[uid] = shuffleCards(round.racks[uid]!, nextRandom((round.seed + 7919 * (round.move_no + 1)) >>> 0));
  } else if (move.type === 'redeal') {
    if (round.deck.length < RACK_SIZE) throw new RuleError('deck_too_small');
    usePower(round, uid, 'redeal');
    const old = round.racks[uid]!;
    round.racks[uid] = round.deck.splice(0, RACK_SIZE);
    round.deck.push(...old);
  } else if (move.type === 'shift') {
    const a = checkSlot(move.slot), b = checkSlot(move.slot2);
    if (a === b) throw new RuleError('bad_slot');
    usePower(round, uid, 'shift');
    const rack = round.racks[uid]!;
    [rack[a], rack[b]] = [rack[b]!, rack[a]!];
    record.slot = a;
  } else if (move.type === 'pile') {
    const slot = checkSlot(move.slot), index = move.index;
    if (!Number.isInteger(index) || index < 1 || index > PILE_REACH || index >= round.discards.length) throw new RuleError('no_discard');
    usePower(round, uid, 'pile');
    const card = round.discards.splice(index, 1)[0]!, rack = round.racks[uid]!, out = rack[slot]!;
    rack[slot] = card;
    round.discards.unshift(out);
    Object.assign(record, { source: 'discard', slot, card_in: card, card_out: out });
  } else if (move.type === 'give_up') {
    if (!inOrder(round).length) throw new RuleError('bad_move');
    if (round.drawn !== null) {
      record.card_out = round.drawn;
      round.discards.unshift(round.drawn);
      round.drawn = null;
    }
    round.powers![uid]!.last = 0;
  } else throw new RuleError('bad_move');

  let next = round;
  if (powerful) {
    if (!['shuffle', 'redeal', 'give_up'].includes(move.type)) round.moved![uid] = true;
    next = settle(round, uid, move.type);
  } else if (round.status === 'won') round.turn = null;
  else if (move.type !== 'draw') { round.turn = nextPlayer(round, uid); next = turnPileOver(round); }
  next.move_no++;
  record.move_no = next.move_no;
  return [next, record];
}

// ---- Last chance (Powerful; game-rules.md; server: in_order ... settle) ----

/** The players whose racks are in order, in the order they got there. */
export function inOrder(round: Round): string[] {
  const at = (uid: string) => round.powers?.[uid]?.in_order;
  return round.players.filter((uid) => at(uid) !== undefined).sort((a, b) => at(a)! - at(b)!);
}

/** The next player after uid with a Last chance left (uid itself last); null when nobody has one. */
function nextHolder(round: Round, uid: string): string | null {
  const index = round.players.indexOf(uid), n = round.players.length;
  for (let k = 1; k <= n; k++) {
    const p = round.players[(index + k) % n]!;
    if ((round.powers![p]!.last ?? 0) > 0) return p;
  }
  return null;
}

/** The best rack in order, each scored as the winner's; on a tie the one in order first. */
export function bestInOrder(round: Round, order: string[]): string {
  let best = order[0]!, top = -1;
  for (const uid of order) {
    const points = powerScore(round.racks[uid]!, round.players.length, true).total;
    if (points > top) { best = uid; top = points; }
  }
  return best;
}

/** After a Powerful move: who is in order, whether the turn ends and whose it is, or the round's winner. */
function settle(round: Round, uid: string, type: MoveType): Round {
  const bag = round.powers![uid]!;
  const phase = inOrder(round).length > 0;
  if (['swap', 'shuffle', 'redeal', 'shift', 'pile'].includes(type)) {
    if (score(round.racks[uid]!, round.players.length) <= WIN_ABOVE) delete bag.in_order;
    else bag.in_order ??= (round.move_no + 1) * 10;
  }
  const order = inOrder(round);
  // A move that puts a rack in order ends the turn, so the last chances start with the next player.
  if (!['swap', 'discard', 'shift', 'pile', 'give_up'].includes(type) && !(order.length && !phase)) return round;
  if (phase && (bag.last ?? 0) > 0) bag.last!--;
  round.redrawn = false;
  if (!order.length) { round.turn = nextPlayer(round, uid); return turnPileOver(round); }
  const next = nextHolder(round, uid);
  if (next === null) { round.status = 'won'; round.winner = bestInOrder(round, order); round.turn = null; return round; }
  round.turn = next;
  return turnPileOver(round);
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
  const out: Record<string, number> = {}, n = round.players.length;
  for (const uid of round.players) out[uid] = round.powers ? powerScore(round.racks[uid]!, n, round.winner === uid).total : score(round.racks[uid]!, n);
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
