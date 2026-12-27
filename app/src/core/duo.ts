// Two players on one device with open racks (Gameplay canvas, "Two on this device"): Classic rules for 2 players, no
// server, no account, nothing sent anywhere. Saved in localStorage after every move, beside the game with bots.
import { signal } from '@preact/signals';
import { devSort } from './dev.ts';
import { applyMove, deal, matchWinner, nextPlayer, roundScores, type Move, type Round } from './rules.ts';

/** The two seats: 0 plays first in the first round. */
export const SEATS = ['p1', 'p2'] as const;
export type Seat = 0 | 1;
/** face: across the table from each other; side: next to each other. */
export type Sit = 'face' | 'side';
export interface DuoSetup { names: [string, string]; sit: Sit; /** 0: one round. */ target: number }
export interface DuoRound { winner: string | null; scores: Record<string, number> }
export interface DuoGame {
  v: 1;
  setup: DuoSetup;
  round: Round;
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

const newRound = (first: string) => devSort(deal([...SEATS], crypto.getRandomValues(new Uint32Array(1))[0]! || 1, first));

export const seatOf = (uid: string | null): Seat => (uid === SEATS[1] ? 1 : 0);

export function totals(g: DuoGame): [number, number] {
  return SEATS.map((uid) => g.rounds.reduce((sum, r) => sum + (r.scores[uid] ?? 0), 0)) as [number, number];
}

/** The number of the round in play, or of the one that just ended. */
export const roundNumber = (g: DuoGame) => g.rounds.length + (g.round.status === 'playing' ? 1 : 0);

export function startDuo(setup: DuoSetup): void {
  commit({ v: 1, setup, round: newRound(SEATS[0]), rounds: [], matchWinner: null });
}

export function endDuo(): void { commit(null); }

export function setSit(sit: Sit): void {
  const g = duoGame.value;
  if (g) commit({ ...g, setup: { ...g.setup, sit } });
}

/** A move by the player whose turn it is. False when it came too late or the rules refuse it. */
export function duoMove(moveNo: number, move: Move): boolean {
  const g = duoGame.value;
  if (!g || g.round.status !== 'playing' || g.round.turn === null || g.round.move_no !== moveNo) return false;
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

/** The next round (the player after the winner starts, as in every room), or a new match when the last one is over. */
export function dealDuo(): void {
  const g = duoGame.value;
  if (!g || g.round.status === 'playing') return;
  commit({ ...g, round: newRound(nextPlayer(g.round, g.round.winner ?? SEATS[0])), rounds: g.matchWinner ? [] : g.rounds, matchWinner: null });
}
