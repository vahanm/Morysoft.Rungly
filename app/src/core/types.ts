import type { PowerKey } from './rules';
// The views the API answers with and PHP writes to the live channel (server/api/private/live.php).
export interface Seat { uid: string; seat: number; name: string; emoji: string | null; total: number }
/** last, in_order, if_won: only during the last chances (Last chance): the chances left, the place in order (1 = first)
 *  and the score as the winner's. */
export interface RoundPlayer { cards: number; score?: number; rack?: number[]; last?: number; in_order?: number; if_won?: number }
export interface RoundView {
  number: number;
  status: 'playing' | 'won' | 'ended';
  move_no: number;
  turn: string | null;
  winner: string | null;
  deck_size: number;
  deck_count: number;
  discard_top: number | null;
  has_drawn: boolean;
  players: Record<string, RoundPlayer>;
  /** A rack is in order and someone holds Last chance: only they play, Take a card is off. */
  last_chances?: boolean;
  drawn?: number;
  discards?: number[];
  /** The last move's kind, without cards (the other phones show it). */
  last_move?: { uid: string; type: MoveType; source: 'deck' | 'bottom' | 'drawn' | 'discard' | null };
  /** When the round is over: each player's turns (moves that end a turn), and who plays first in the next round. */
  turns?: Record<string, number>;
  next_first?: string;
}
export interface TableView {
  room: {
    code: string; name: string; organizer: string; max_players: number; target_score: number; closed: boolean;
    settings: Record<string, boolean>;
    /** Powerful rooms: power points each round, and the powerups switched off (old rooms: 10, none). */
    power_points?: number;
    powers_off?: PowerKey[];
    /** Classic, or Powerful (Jokers and powerups); missing in views from before Powerful mode. */
    mode?: 'classic' | 'powerful';
  };
  seats: Seat[];
  match: { number: number; winner: string | null } | null;
  round: RoundView | null;
}
export type MoveType = 'draw' | 'swap' | 'discard' | 'redraw' | 'shuffle' | 'redeal' | 'shift' | 'pile' | 'take' | 'give_up';
/** Powerful mode: powerups by key (rules.ts POWERS): 0 or 1 for the all-round ones, a count for the others. */
export type Powers = Record<PowerKey, number>;
export interface HandView {
  cards: number[]; score: number; drawn: number | null;
  /** Powerful mode: the powerups left this round, whether I have moved yet, Second draw used this turn, the deck's top
   *  card (Peek), and the top of the discard pile (the top card and the 3 under it) while From the discards is left in
   *  a room that hides the pile. powers.looked: Look was used this turn (it opens again for free until the turn ends). */
  powers?: Powers & { looked?: boolean }; moved?: boolean; redrawn?: boolean; peek?: number | null; /** With Peek: the card another player just drew from the deck (I saw it on top). */ peeked_drawn?: number; discards?: number[];
}
export interface RoomState { table: TableView; hand: HandView | null }
export interface HistoryView {
  players: Record<string, { name: string | null; emoji: string | null; left: boolean; deleted: boolean }>;
  matches: {
    number: number; winner: string | null; totals: Record<string, number>;
    rounds: { number: number; status: string; winner: string | null; scores: Record<string, number> }[];
  }[];
}
export interface RoomListItem {
  code: string; name: string; organizer: boolean; players: number; max_players?: number;
  status: 'lobby' | 'playing' | 'between_rounds'; my_turn: boolean;
}
/** The push notification switches, kept for the account (docs/push.md). */
export type NotifyEvent = 'turn' | 'round' | 'results' | 'joined';
export interface Profile { uid: string; name: string; emoji: string | null; notify?: Record<NotifyEvent, boolean> }