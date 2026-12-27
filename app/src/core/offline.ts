// A game with bots on this device: no server, no account needed, nothing sent anywhere. The rules come from
// rules.ts (a copy of the server's), and the game is shown through the same views as an online room (types.ts),
// so the table and the round-over screens are the online ones. Saved in localStorage after every move.
import { signal } from '@preact/signals';
import { botMove, type Level } from './bots';
import { devSort } from './dev';
import { prefs } from './prefs';
import { applyMove, deal, matchWinner, nextPlayer, roundScores, RuleError, type Move, type Round } from './rules';
import type { HandView, HistoryView, RoomState, TableView } from './types';

export const OFFLINE = 'OFFLINE';
/** The player's id in games on this device. */
export const ME = 'me';
export const BOTS = [
  { uid: 'bot-1', name: 'Pip' },
  { uid: 'bot-2', name: 'Nova' },
  { uid: 'bot-3', name: 'Rex' },
];

export interface OfflineSetup { bots: number; level: Level; /** 0: one round. */ target: number; quick: boolean }
interface FinishedRound { number: number; status: string; winner: string | null; scores: Record<string, number>; first: string; turns: Record<string, number> }
interface SavedGame {
  v: 1;
  setup: OfflineSetup;
  seats: string[];
  matches: { number: number; winner: string | null; rounds: FinishedRound[] }[];
  round: Round | null;
  first: string;
  turns: Record<string, number>;
  last: { uid: string; type: Move['type']; source: string | null } | null;
}

const KEY = 'rungly.offline.v1';

function load(): SavedGame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedGame | null;
    return saved?.v === 1 ? saved : null;
  } catch { return null; }
}
function save(game: SavedGame | null): void {
  try {
    if (game) localStorage.setItem(KEY, JSON.stringify(game));
    else localStorage.removeItem(KEY);
  } catch { /* storage full or blocked: the game goes on for this visit */ }
}

/** The saved game, for the rooms list; null when there is none. */
export const offlineGame = signal<SavedGame | null>(load());

const seed = () => (crypto.getRandomValues(new Uint32Array(1))[0]! || 1);
const nameOf = (uid: string) => BOTS.find((b) => b.uid === uid)?.name ?? '';
const match = (g: SavedGame) => g.matches[g.matches.length - 1]!;

function totals(g: SavedGame): [string, number][] {
  return g.seats.map((uid) => [uid, match(g).rounds.reduce((sum, r) => sum + (r.scores[uid] ?? 0), 0)]);
}

export function gameTitle(g: SavedGame): string {
  const names = g.seats.filter((s) => s !== ME).map(nameOf);
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

function dealRound(g: SavedGame, first: string): SavedGame {
  const round = devSort(deal(g.seats, seed(), first));
  return { ...g, round, first, turns: {}, last: null };
}

export function startGame(setup: OfflineSetup): void {
  const seats = [ME, ...BOTS.slice(0, Math.max(1, Math.min(3, setup.bots))).map((b) => b.uid)];
  const game = dealRound({ v: 1, setup, seats, matches: [{ number: 1, winner: null, rounds: [] }], round: null, first: ME, turns: {}, last: null }, ME);
  commit(game);
}

export function endGame(): void {
  stopBots();
  commit(null);
}

// ---- Views (what the screens read) ----

export function view(g: SavedGame): RoomState & { history: HistoryView } {
  const m = match(g);
  const r = g.round;
  const over = r !== null && r.status !== 'playing';
  const table: TableView = {
    room: {
      code: OFFLINE, name: gameTitle(g), organizer: ME, max_players: g.seats.length, target_score: g.setup.target, closed: false,
      settings: { show_deck: false, show_drawn: false, show_discards: true, show_scores: true, show_racks: false },
    },
    seats: g.seats.map((uid, seat) => ({ uid, seat, name: uid === ME ? '' : nameOf(uid), emoji: null, total: totals(g).find(([u]) => u === uid)![1] })),
    match: { number: m.number, winner: m.winner },
    round: r && {
      number: m.rounds.length + (over ? 0 : 1),
      status: r.status,
      move_no: r.move_no,
      turn: r.turn,
      winner: r.winner,
      deck_size: 20 + 10 * r.players.length,
      deck_count: r.deck.length,
      discard_top: r.discards[0] ?? null,
      has_drawn: r.drawn !== null,
      players: Object.fromEntries(r.players.map((uid) => {
        const s = roundScores(r)[uid]!;
        const open = over || (prefs.value.dev && prefs.value.devRacks);
        return [uid, { cards: r.racks[uid]!.length, score: s, ...(open ? { rack: r.racks[uid] } : {}) }];
      })),
      discards: r.discards,
      ...(g.last ? { last_move: g.last as never } : {}),
      ...(over ? { turns: { ...g.turns }, next_first: nextFirst(g) } : {}),
    },
  };
  const hand: HandView | null = r && { cards: r.racks[ME]!, score: roundScores(r)[ME]!, drawn: r.turn === ME ? r.drawn : null };
  const players: HistoryView['players'] = Object.fromEntries(g.seats.map((uid) => [uid, { name: uid === ME ? null : nameOf(uid), emoji: null, left: false, deleted: false }]));
  const history: HistoryView = {
    players,
    matches: g.matches.map((mm) => ({
      number: mm.number, winner: mm.winner,
      totals: Object.fromEntries(g.seats.map((uid) => [uid, mm.rounds.reduce((sum, x) => sum + (x.scores[uid] ?? 0), 0)])),
      rounds: mm.rounds.map((x) => ({ number: x.number, status: x.status, winner: x.winner, scores: x.scores })),
    })),
  };
  return { table, hand, history };
}

/** Who plays first in the next round: after the last round's winner, or after its first player. */
function nextFirst(g: SavedGame): string {
  const r = g.round!;
  return nextPlayer(r, r.winner ?? g.first);
}

// ---- Changes ----

type Listener = (state: RoomState & { history: HistoryView }) => void;
let listener: Listener | null = null;

function commit(game: SavedGame | null): void {
  save(game);
  offlineGame.value = game;
  if (game && listener) listener(view(game));
  if (game) scheduleBots();
}

function refuse(reason: string): never {
  throw Object.assign(new Error(reason), { reason });
}

function play(uid: string, move: Move): SavedGame {
  const g = offlineGame.value;
  if (!g?.round) refuse('round_over');
  let next: Round;
  try { [next] = applyMove(g.round, uid, move); }
  catch (e) { refuse(e instanceof RuleError ? e.reason : 'bad_move'); }
  const turns = move.type === 'draw' ? g.turns : { ...g.turns, [uid]: (g.turns[uid] ?? 0) + 1 };
  const source = move.type === 'swap' ? move.source : move.type === 'draw' ? (g.round.deck.length ? 'deck' : 'bottom') : null;
  let game: SavedGame = { ...g, round: next, turns, last: { uid, type: move.type, source } };
  if (next.status !== 'playing') game = finishRound(game);
  return game;
}

function finishRound(g: SavedGame): SavedGame {
  const r = g.round!;
  const m = match(g);
  const rounds = [...m.rounds, { number: m.rounds.length + 1, status: r.status, winner: r.winner, scores: roundScores(r), first: g.first, turns: g.turns }];
  const done = { ...g, matches: [...g.matches.slice(0, -1), { ...m, rounds }] };
  const all = totals(done);
  // "1 round" (target 0): the round decides the match.
  const winner = g.setup.target === 0 ? matchWinner(all, Math.max(...all.map(([, s]) => s))) : matchWinner(all, g.setup.target);
  done.matches[done.matches.length - 1]!.winner = winner;
  return done;
}

/** The player's moves: the same answers as the API, so the table code is shared. */
export async function move(moveNo: number, m: Move): Promise<RoomState> {
  const g = offlineGame.value;
  if (!g?.round || g.round.move_no !== moveNo) refuse('stale_move');
  const game = play(ME, m);
  commit(game);
  return view(game);
}

/** Deal the next round, or a new match when the last one is over. */
export async function dealNext(): Promise<RoomState> {
  const g = offlineGame.value;
  if (!g) refuse('room_not_found');
  if (g.round?.status === 'playing') refuse('round_in_play');
  let game = g;
  if (match(g).winner) game = { ...g, matches: [...g.matches, { number: g.matches.length + 1, winner: null, rounds: [] }] };
  game = dealRound(game, g.round ? nextFirst(g) : ME);
  commit(game);
  return view(game);
}

// ---- Bots (only while the game is on screen) ----

let timer: ReturnType<typeof setTimeout> | null = null;
let watching = false;

function stopBots(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}

function scheduleBots(): void {
  stopBots();
  const g = offlineGame.value;
  const r = g?.round;
  if (!watching || !g || !r || r.status !== 'playing' || r.turn === ME || r.turn === null) return;
  const bot = r.turn;
  // Thinking before the first step of a turn, a shorter pause before the second; long enough for the flights.
  const wait = r.drawn === null ? (g.setup.quick ? 700 : 1300) : (g.setup.quick ? 750 : 1100);
  timer = setTimeout(() => {
    timer = null;
    const now = offlineGame.value;
    if (!now?.round || now.round.turn !== bot || now.round.move_no !== r.move_no) return;
    const round = now.round;
    const m = botMove({
      rack: round.racks[bot]!, top: round.discards[0] ?? null, drawn: round.drawn, deck: 20 + 10 * round.players.length,
      players: round.players.length, level: now.setup.level, canDraw: round.deck.length > 0 || round.discards.length > 0, luck: Math.random(),
    });
    commit(play(bot, m));
  }, wait);
}

/** The game is on screen: bots play, and every change is sent to `onChange`. */
export function watch(onChange: Listener): () => void {
  listener = onChange;
  watching = true;
  const g = offlineGame.value;
  if (g) { onChange(view(g)); scheduleBots(); }
  return () => { listener = null; watching = false; stopBots(); };
}
