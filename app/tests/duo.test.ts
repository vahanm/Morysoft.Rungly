// Two on this device: the match around the shared rules (saved state, turns, totals, next round, new match).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dealDuo, duoGame, duoMove, endDuo, roundNumber, SEATS, setSit, startDuo, totals } from '../src/core/duo.ts';

const game = () => duoGame.value!;
/** A rack one swap from winning for the player whose turn it is. */
function almost() {
  const g = game();
  const rack = [3, 7, 8, 9, 15, 30, 24, 28, 33, 38];
  duoGame.value = { ...g, round: { ...g.round, drawn: 19, racks: { ...g.round.racks, [g.round.turn!]: rack } } };
}

test('a turn is a draw and a placement, then the other player moves; late moves are refused', () => {
  startDuo({ names: ['Ani', 'Ben'], sit: 'face', target: 500 });
  assert.equal(game().round.turn, SEATS[0]);
  assert.equal(game().round.deck.length, 19);
  assert.ok(duoMove(0, { type: 'draw' }));
  assert.equal(game().round.turn, SEATS[0]);
  assert.ok(!duoMove(0, { type: 'discard' }), 'an old move number');
  assert.ok(!duoMove(1, { type: 'draw' }), 'a second draw');
  assert.ok(duoMove(1, { type: 'discard' }));
  assert.equal(game().round.turn, SEATS[1]);
  const top = game().round.discards[0];
  assert.ok(duoMove(2, { type: 'swap', source: 'discard', slot: 4 }));
  assert.equal(game().round.racks[SEATS[1]]![4], top);
  setSit('side');
  assert.equal(game().setup.sit, 'side');
});

test('a rack in order with a chain wins; the next round starts with the other player', () => {
  startDuo({ names: ['', ''], sit: 'face', target: 500 });
  almost();
  assert.ok(duoMove(0, { type: 'swap', source: 'drawn', slot: 5 }));
  assert.equal(game().round.winner, SEATS[0]);
  assert.equal(totals(game())[0], 75);
  assert.equal(roundNumber(game()), 1);
  assert.equal(game().matchWinner, null);
  assert.ok(!duoMove(1, { type: 'draw' }), 'no move after a win');
  dealDuo();
  assert.equal(game().round.turn, SEATS[1]);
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
