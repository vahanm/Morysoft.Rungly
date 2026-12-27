// Two on this device: the match around the shared rules (saved state, turns, totals, next round, new match).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buy, dealDuo, duoGame, duoMove, endDuo, peekAlone, peekOn, pointsLeft, roundNumber, SEATS, setSit, startDuo, totals } from '../src/core/duo.ts';
import { bestInOrder, inOrder, type Move, type Round } from '../src/core/rules.ts';

const game = () => duoGame.value!;
/** A rack one swap from winning for the player whose turn it is. */
function almost() {
  const g = game();
  const rack = [3, 7, 8, 9, 15, 30, 24, 28, 33, 38];
  duoGame.value = { ...g, round: { ...g.round!, drawn: 19, racks: { ...g.round!.racks, [g.round!.turn!]: rack } } };
}

test('a turn is a draw and a placement, then the other player moves; late moves are refused', () => {
  startDuo({ names: ['Ani', 'Ben'], sit: 'face', target: 500 });
  assert.equal(game().round!.turn, SEATS[0]);
  assert.equal(game().round!.deck.length, 19);
  assert.ok(duoMove(0, { type: 'draw' }));
  assert.equal(game().round!.turn, SEATS[0]);
  assert.ok(!duoMove(0, { type: 'discard' }), 'an old move number');
  assert.ok(!duoMove(1, { type: 'draw' }), 'a second draw');
  assert.ok(duoMove(1, { type: 'discard' }));
  assert.equal(game().round!.turn, SEATS[1]);
  const top = game().round!.discards[0];
  assert.ok(duoMove(2, { type: 'swap', source: 'discard', slot: 4 }));
  assert.equal(game().round!.racks[SEATS[1]]![4], top);
  setSit('side');
  assert.equal(game().setup.sit, 'side');
});

test('a rack in order with a chain wins; the next round starts with the other player', () => {
  startDuo({ names: ['', ''], sit: 'face', target: 500 });
  almost();
  assert.ok(duoMove(0, { type: 'swap', source: 'drawn', slot: 5 }));
  assert.equal(game().round!.winner, SEATS[0]);
  assert.equal(totals(game())[0], 75);
  assert.equal(roundNumber(game()), 1);
  assert.equal(game().matchWinner, null);
  assert.ok(!duoMove(1, { type: 'draw' }), 'no move after a win');
  dealDuo();
  assert.equal(game().round!.turn, SEATS[1]);
  assert.equal(roundNumber(game()), 2);
  assert.equal(totals(game())[0], 75);
});

test('one round decides a match of one round; a new match starts from 0', () => {
  startDuo({ names: ['', ''], sit: 'side', target: 0 });
  almost();
  duoMove(0, { type: 'swap', source: 'drawn', slot: 5 });
  assert.equal(game().matchWinner, SEATS[0]);
  dealDuo();
  assert.deepEqual(totals(game()), [0, 0]);
  assert.equal(game().matchWinner, null);
  endDuo();
  assert.equal(duoGame.value, null);
});

// ---- Powerful ----
const powerful = (points = 10) => startDuo({ names: ['Ani', 'Ben'], sit: 'face', target: 500, mode: 'powerful', points });
const set = (part: Partial<Round>) => { const g = game(); duoGame.value = { ...g, round: { ...g.round!, ...part } }; };
const ALMOST = [3, 7, 8, 9, 15, 30, 24, 28, 33, 38];
const OTHER = [2, 6, 11, 14, 20, 17, 34, 27, 39, 36];

test('Powerful: both pick first; Peek needs both and costs 2 each', () => {
  powerful();
  assert.equal(game().round, null);
  assert.ok(buy(0, 'peek', 1));
  assert.equal(pointsLeft(game(), 0), 8);
  assert.ok(!buy(0, 'peek', 1), 'once');
  assert.equal(peekAlone(game()), 0);
  dealDuo();
  assert.equal(game().round, null, 'no deal with Peek on one side');
  assert.ok(buy(1, 'peek', 1));
  assert.ok(buy(1, 'second', 1));
  assert.ok(buy(1, 'shift', 1));
  assert.ok(!buy(1, 'shuffle', 1), 'no points left');
  dealDuo();
  const r = game().round!;
  assert.ok(peekOn(r));
  assert.equal(new Set([...r.deck, ...r.discards, ...Object.values(r.racks).flat()]).size, 42);
  assert.equal(r.turn, SEATS[0]);
  assert.ok(!buy(0, 'peek', -1), 'not during a round');
});

test('Powerful: each powerup, and what it refuses', () => {
  powerful(20);
  for (const k of ['shuffle', 'redeal', 'shift', 'pile', 'second'] as const) assert.ok(buy(0, k, 1));
  dealDuo();
  const all = () => { const r = game().round!; return [...r.deck, ...r.discards, ...Object.values(r.racks).flat(), ...(r.drawn === null ? [] : [r.drawn])].sort((a, b) => a - b).join(); };
  const cards = all(), move = (m: Move) => duoMove(game().round!.move_no, m);
  set({ racks: { p1: ALMOST, p2: OTHER }, deck: [1, 4, 5, 10, 12, 13, 16, 18, 19, 21, 22, 23, 25, 26, 29, 31, 32, 35, 101, 102, 40], discards: [37] });
  assert.equal(all(), cards);
  const sorted = [...ALMOST].sort((a, b) => a - b);
  assert.ok(move({ type: 'shuffle' }));
  assert.deepEqual([...game().round!.racks.p1!].sort((a, b) => a - b), sorted);
  assert.ok(!move({ type: 'shuffle' }), 'used up');
  assert.ok(move({ type: 'redeal' }));
  assert.equal(game().round!.turn, 'p1', 'neither is a turn');
  assert.deepEqual(game().round!.racks.p1, [1, 4, 5, 10, 12, 13, 16, 18, 19, 21]);
  assert.ok(!move({ type: 'pile', index: 1, slot: 0 }), 'nothing under the top card');
  assert.ok(move({ type: 'draw' }));
  assert.ok(!move({ type: 'shift', slot: 0, slot2: 1 }), 'not with a drawn card');
  assert.ok(move({ type: 'redraw' }));
  assert.equal(game().round!.drawn, 23);
  assert.ok(!move({ type: 'redraw' }), 'once a turn');
  assert.ok(move({ type: 'discard' }));
  assert.equal(game().round!.turn, 'p2');
  assert.ok(!move({ type: 'shift', slot: 0, slot2: 1 }), 'not bought');
  assert.ok(move({ type: 'swap', source: 'discard', slot: 0 }));
  assert.ok(move({ type: 'pile', index: 1, slot: 0 }));
  assert.equal(game().round!.racks.p1![0], 22);
  assert.equal(game().round!.discards[0], 1);
  assert.equal(all(), cards);
});

test('Powerful: a rack in order wins at once with nobody holding Last chance; scores are the Powerful ones', () => {
  powerful();
  dealDuo();
  set({ racks: { p1: ALMOST, p2: OTHER }, drawn: 19 });
  assert.ok(duoMove(0, { type: 'swap', source: 'drawn', slot: 5 }));
  assert.equal(game().round!.winner, 'p1');
  // 10 × 4 + chain of 3 (20) + 50; the other 5 in order.
  assert.deepEqual(totals(game()), [110, 20]);
});

test('Powerful: Last chance gives a turn, can win, and Give up ends it', () => {
  const start = () => {
    powerful();
    buy(1, 'last', 1);
    dealDuo();
    set({ racks: { p1: ALMOST, p2: [1, 2, 4, 5, 6, 7, 10, 11, 12, 30] }, drawn: 19, deck: [13, 40, 20], discards: [21] });
    assert.ok(duoMove(0, { type: 'swap', source: 'drawn', slot: 5 }));
    assert.equal(game().round!.status, 'playing');
    assert.equal(game().round!.turn, 'p2');
    assert.deepEqual(inOrder(game().round!), ['p1']);
  };
  start();
  assert.ok(duoMove(1, { type: 'give_up' }));
  assert.equal(game().round!.winner, 'p1');
  start();
  duoMove(1, { type: 'draw' });
  assert.ok(duoMove(2, { type: 'swap', source: 'drawn', slot: 9 }));
  assert.equal(game().round!.winner, 'p2', 'the better rack in order wins');
});

test('Powerful: with both racks in order, the one with more points leads', () => {
  powerful(20);
  dealDuo();
  const r = { ...game().round!, racks: { p1: [3, 7, 8, 9, 15, 19, 24, 28, 33, 38], p2: [1, 4, 10, 11, 12, 13, 14, 16, 36, 37] }, powers: { p1: { in_order: 10 }, p2: { in_order: 70 } } };
  assert.equal(bestInOrder(r, inOrder(r)), 'p2');
});

test('Powerful: a round of random moves never loses a card and always ends or goes on', () => {
  for (let i = 0; i < 25; i++) {
    powerful(20);
    for (const s of [0, 1] as const) { buy(s, 'peek', 1); buy(s, 'shift', 1); buy(s, 'pile', 1); buy(s, 'second', 1); buy(s, 'last', 1); buy(s, 'shuffle', 1); }
    dealDuo();
    for (let k = 0; k < 300 && game().round!.status === 'playing'; k++) {
      const r = game().round!, slot = k * 7 % 10;
      const tries: Move[] = [{ type: 'shuffle' }, { type: 'pile', index: 2, slot }, { type: 'shift', slot, slot2: (slot + 3) % 10 }, { type: 'redraw' }, r.drawn === null ? { type: 'draw' } : { type: 'swap', source: 'drawn', slot: Math.min(9, Math.floor((r.drawn - 1) / 4)) }];
      assert.ok(tries.some((m, j) => (j === tries.length - 1 || (k + j) % 5 === 0) && duoMove(r.move_no, m)));
      const n = game().round!;
      assert.equal(new Set([...n.deck, ...n.discards, ...Object.values(n.racks).flat(), n.drawn ?? n.deck[0] ?? n.discards[0]]).size, 42);
    }
  }
});
