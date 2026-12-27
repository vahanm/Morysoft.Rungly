// Two players on one device with open racks (Gameplay canvas, "Two on this device"): Classic or Powerful
// rules for 2 players, no server, no account, nothing sent anywhere. Saved in localStorage after every move, beside the game with bots.
import { signal } from '@preact/signals';
import { devSort } from './dev.ts';
import { applyMove, deal, matchWinner, nextPlayer, POWER_BUDGET, POWER_LIMITS, POWERS, roundScores, type Move, type PowerKey, type Round } from './rules.ts';

/** The two seats: 0 plays first in the first round. */
export const SEATS = ['p1', 'p2'] as const;
export type Seat = 0 | 1;
/** face: across the table from each other; side: next to each other. */
export type Sit = 'face' | 'side';
/** The powerups here: racks are open, so no Look; no Take a card (the user, 2026-12-27). */
export const DUO_POWERS = ['peek', 'second', 'shuffle', 'redeal', 'shift', 'pile', 'last'] as const satisfies readonly PowerKey[];
export type DuoPower = (typeof DUO_POWERS)[number];
/** The rooms' prices, but Peek costs half: both players must buy it, and it then works for both. */
export const DUO_PRICES: Record<DuoPower, number> = { ...POWERS, peek: POWERS.peek / 2 };
export type Cart = Partial<Record<DuoPower, number>>;
export interface DuoSetup {
  names: [string, string];
  sit: Sit;
  /** 0: one round. */
  target: number;
  /** Missing in games saved before Powerful came: Classic. */
  mode?: 'classic' | 'powerful';
  /** Powerful: power points each round. */
  points?: number;
}
export interface DuoRound { winner: string | null; scores: Record<string, number> }
export interface DuoGame {
  v: 1;
  setup: DuoSetup;
  /** null: Powerful, before the first round, while both pick their powerups. */
  round: Round | null;
  /** Powerful: what each player buys for the next round; kept from round to round. */
  carts?: [Cart, Cart];
  /** The finished rounds of the match in play. */
  rounds: DuoRound[];
  matchWinner: string | null;
}

const KEY = 'rungly.duo.v1';

function load(): DuoGame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as DuoGame | null;
    return saved?.v === 1 ? saved : null;
  } catch { return null; }
}

/** The saved game; null when there is none. */
export const duoGame = signal<DuoGame | null>(load());

function commit(game: DuoGame | null): void {
  duoGame.value = game;
  try {
    if (game) localStorage.setItem(KEY, JSON.stringify(game));
    else localStorage.removeItem(KEY);
  } catch { /* storage full or blocked: the game goes on for this visit */ }
}

const newRound = (first: string, carts: [Cart, Cart] | null = null) =>
  devSort(deal([...SEATS], crypto.getRandomValues(new Uint32Array(1))[0]! || 1, first, carts && { p1: carts[0], p2: carts[1] }));

export const isPowerful = (g: DuoGame) => g.setup.mode === 'powerful';
export const cartOf = (g: DuoGame, seat: Seat): Cart => g.carts?.[seat] ?? {};
/** Power points a player has left for the next round. */
export const pointsLeft = (g: DuoGame, seat: Seat) =>
  DUO_POWERS.reduce((left, k) => left - DUO_PRICES[k] * (cartOf(g, seat)[k] ?? 0), g.setup.points ?? POWER_BUDGET);
/** The player who has bought Peek alone (it can't be dealt like that); null when both have it or neither. */
export function peekAlone(g: DuoGame): Seat | null {
  const [a, b] = [!!cartOf(g, 0).peek, !!cartOf(g, 1).peek];
  return a === b ? null : a ? 0 : 1;
}
/** Peek is on: both hold it. */
export const peekOn = (round: Round) => SEATS.every((uid) => (round.powers?.[uid]?.peek ?? 0) > 0);

/** One more or one less of a powerup for the next round. False when it doesn't fit. */
export function buy(seat: Seat, power: DuoPower, d: 1 | -1): boolean {
  const g = duoGame.value;
  if (!g || !isPowerful(g) || g.round?.status === 'playing') return false;
  const cart = cartOf(g, seat), n = (cart[power] ?? 0) + d;
  if (n < 0 || n > POWER_LIMITS[power] || (d > 0 && DUO_PRICES[power] > pointsLeft(g, seat))) return false;
  const next = { ...cart, [power]: n };
  commit({ ...g, carts: seat === 0 ? [next, cartOf(g, 1)] : [cartOf(g, 0), next] });
  return true;
}

export const seatOf = (uid: string | null): Seat => (uid === SEATS[1] ? 1 : 0);

export function totals(g: DuoGame): [number, number] {
  return SEATS.map((uid) => g.rounds.reduce((sum, r) => sum + (r.scores[uid] ?? 0), 0)) as [number, number];
}

/** The number of the round in play, or of the one that just ended. */
export const roundNumber = (g: DuoGame) => g.rounds.length + (!g.round || g.round.status === 'playing' ? 1 : 0);

export function startDuo(setup: DuoSetup): void {
  const powerful = setup.mode === 'powerful';
  commit({ v: 1, setup, round: powerful ? null : newRound(SEATS[0]), ...(powerful && { carts: [{}, {}] as [Cart, Cart] }), rounds: [], matchWinner: null });
}

export function endDuo(): void { commit(null); }

export function setSit(sit: Sit): void {
  const g = duoGame.value;
  if (g) commit({ ...g, setup: { ...g.setup, sit } });
}

/** A move by the player whose turn it is. False when it came too late or the rules refuse it. */
export function duoMove(moveNo: number, move: Move): boolean {
  const g = duoGame.value;
  if (!g?.round || g.round.status !== 'playing' || g.round.turn === null || g.round.move_no !== moveNo) return false;
  let round: Round;
  try { [round] = applyMove(g.round, g.round.turn, move); } catch { return false; }
  if (round.status === 'playing') { commit({ ...g, round }); return true; }
  const done: DuoGame = { ...g, round, rounds: [...g.rounds, { winner: round.winner, scores: roundScores(round) }] };
  const all = totals(done).map((n, i) => [SEATS[i]!, n] as [string, number]);
  // "1 round" (target 0): the round decides the match.
  done.matchWinner = matchWinner(all, g.setup.target === 0 ? Math.max(...all.map(([, n]) => n)) : g.setup.target);
  commit(done);
  return true;
}

/** The first Powerful round, the next round (the player after the winner starts, as in every room), or a new match when
 *  the last one is over. Refused while only one player has bought Peek. */
export function dealDuo(): void {
  const g = duoGame.value;
  if (!g || g.round?.status === 'playing' || peekAlone(g) !== null) return;
  const first = g.round ? nextPlayer(g.round, g.round.winner ?? SEATS[0]) : SEATS[0];
  commit({ ...g, round: newRound(first, isPowerful(g) ? [cartOf(g, 0), cartOf(g, 1)] : null), rounds: g.matchWinner ? [] : g.rounds, matchWinner: null });
}
