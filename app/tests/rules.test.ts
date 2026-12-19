// The app's copy of the rules (src/core/rules.ts) against the same cases as server/tests/rules_test.php, and the
// bots playing whole rounds. Run: npm test (Node runs the TypeScript directly).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { botMove, type Level } from '../src/core/bots.ts';
import { applyMove, chainPoints, deal, deckSize, endRound, matchWinner, nextRandom, powerScore, resolveJokers, RuleError, score, scoreParts, shuffleCards, type Move, type Round } from '../src/core/rules.ts';

function orderedRack(run: number): number[] {
  const cards = Array.from({ length: run }, (_, i) => 10 + i);
  for (let card = 30; cards.length < 10; card += 2) cards.push(card);
  return cards;
}
function roundWith(racks: Record<string, number[]>, deck: number[], discards: number[], turn?: string): Round {
  const players = Object.keys(racks);
  return { players, seed: 1, status: 'playing', turn: turn ?? players[0]!, deck, discards, drawn: null, racks, move_no: 0, winner: null };
}
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function refused(reason: string, run: () => unknown): void {
  assert.throws(run, (e: unknown) => e instanceof RuleError && e.reason === reason);
}

test('scores full racks like the server', () => {
  const two: Record<number, number> = { 1: 50, 3: 75, 4: 100, 5: 150, 6: 250 };
  const more: Record<number, number> = { 1: 75, 3: 125, 4: 175, 5: 275, 6: 475 };
  for (const [run, points] of Object.entries(two)) {
    const rack = run === '1' ? [1, 3, 5, 7, 9, 11, 13, 15, 17, 19] : orderedRack(Number(run));
    assert.equal(score(rack, 2), points, `2 players, run ${run}`);
    assert.equal(score(rack, 3), more[Number(run)], `3 players, run ${run}`);
    assert.equal(score(rack, 4), more[Number(run)], `4 players, run ${run}`);
  }
  assert.equal(score([5, 9, 3, 1, 2, 3, 4, 5, 6, 7], 2), 10);
  assert.equal(score([40, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3), 5);
  assert.equal(score([1, 2, 3, 4, 5, 6, 7, 8, 9, 0], 4), 45);
  assert.deepEqual(scoreParts(orderedRack(3), 3), { ordered: 10, longest: 3, full: 25, chain: 50 });
});

test('deck, random and shuffle match the server', () => {
  assert.equal(deckSize(2), 40);
  assert.equal(deckSize(4), 60);
  refused('bad_player_count', () => deckSize(5));
  let state = 0;
  for (let i = 0; i < 10000; i++) { state = nextRandom(state); assert.ok(state > 0 && state <= 0xffffffff); }
  // Pinned in the server tests: the same order for seed 1.
  assert.deepEqual(shuffleCards(range(1, 40), 1).slice(0, 10), [14, 30, 9, 27, 28, 15, 1, 2, 5, 13]);
});

test('deal gives ten cards each, one discard and the rest as deck', () => {
  for (const [count, size] of [[2, 40], [3, 50], [4, 60]] as const) {
    const players = ['ann', 'bob', 'cat', 'dan'].slice(0, count);
    const round = deal(players, 99);
    for (const uid of players) assert.equal(round.racks[uid]!.length, 10);
    assert.equal(round.discards.length, 1);
    assert.equal(round.deck.length, size - 10 * count - 1);
    assert.equal(round.turn, 'ann');
  }
  assert.equal(deal(['ann', 'bob'], 5, 'bob').turn, 'bob');
  refused('bad_player', () => deal(['ann', 'ann'], 5));
});

test('moves', () => {
  let r = roundWith({ ann: range(11, 20), bob: range(21, 30) }, [1, 2, 3], [40, 39]);
  [r] = applyMove(r, 'ann', { type: 'swap', source: 'discard', slot: 0 });
  assert.equal(r.racks.ann![0], 40);
  assert.deepEqual(r.discards, [11, 39]);
  assert.equal(r.turn, 'bob');
  r = roundWith({ ann: range(11, 20), bob: range(21, 30) }, [1, 2], [40]);
  [r] = applyMove(r, 'ann', { type: 'draw' });
  assert.equal(r.drawn, 1);
  assert.equal(r.turn, 'ann');
  [r] = applyMove(r, 'ann', { type: 'discard' });
  assert.deepEqual(r.discards, [1, 40]);
  assert.equal(r.turn, 'bob');
  refused('not_your_turn', () => applyMove(r, 'ann', { type: 'draw' }));
  refused('nothing_drawn', () => applyMove(r, 'bob', { type: 'discard' }));
  refused('bad_slot', () => applyMove(r, 'bob', { type: 'swap', source: 'discard', slot: 10 }));
});

test('an empty deck is refilled from the discards when the turn ends', () => {
  let r = roundWith({ ann: range(11, 20), bob: range(21, 30) }, [5], [40, 39, 38]);
  [r] = applyMove(r, 'ann', { type: 'draw' });
  assert.deepEqual(r.deck, []);
  [r] = applyMove(r, 'ann', { type: 'discard' });
  assert.deepEqual(r.discards, [5]);
  assert.deepEqual(r.deck, [38, 39, 40]);
});

test('a winning swap ends the round; end round and match winner', () => {
  const r = roundWith({ ann: [10, 11, 12, 1, 30, 32, 34, 36, 38, 39], bob: range(21, 30) }, [5], [13]);
  const [won] = applyMove(r, 'ann', { type: 'swap', source: 'discard', slot: 3 });
  assert.equal(won.status, 'won');
  assert.equal(won.winner, 'ann');
  assert.equal(won.turn, null);
  assert.equal(endRound(r).status, 'ended');
  assert.equal(matchWinner([['ann', 480], ['bob', 520], ['cat', 520]], 500), 'bob');
  assert.equal(matchWinner([['ann', 480]], 500), null);
});

test('bots finish whole rounds at every level, and good bots win more', () => {
  const wins: Record<Level, number> = { easy: 0, normal: 0, hard: 0 };
  let longest = 0;
  for (let game = 1; game <= 60; game++) {
    const levels: Level[] = ['easy', 'normal', 'hard'];
    let r = deal(levels, game * 7919, levels[game % 3]!);
    let moves = 0, luck = game;
    while (r.status === 'playing') {
      const uid = r.turn!;
      luck = nextRandom(luck);
      const m: Move = botMove({ rack: r.racks[uid]!, top: r.discards[0] ?? null, drawn: r.drawn, deck: 50, players: 3, level: uid as Level, canDraw: true, luck: luck / 0xffffffff });
      [r] = applyMove(r, uid, m);
      assert.ok(++moves < 2000, `game ${game} ends`);
    }
    longest = Math.max(longest, moves);
    wins[r.winner as Level]++;
  }
  assert.ok(wins.hard + wins.normal > wins.easy, JSON.stringify(wins));
  assert.ok(longest < 600, `rounds end in a sensible time (longest ${longest} moves)`);
});

test('a Joker counts as the number that fits and carries a chain, like the server', () => {
  const rack = [3, 6, 11, 14, 15, 19, 20, 101, 22, 40];
  assert.deepEqual(resolveJokers(rack, 3), [3, 6, 11, 14, 15, 19, 20, 21, 22, 40]);
  assert.equal(score(rack, 3), 175);
  assert.deepEqual(resolveJokers([1, 2, 101, 102, 5, 6, 7, 8, 9, 10], 2), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(score([2, 5, 9, 14, 20, 102, 21, 30, 35, 40], 3), 30);
  assert.equal(score(orderedRack(1), 3), 75);
});

test('Powerful scoring matches the server', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map(chainPoints), [20, 30, 50, 80, 120, 170, 230, 300]);
  const win = powerScore([2, 3, 4, 11, 22, 27, 28, 29, 30, 38], 3, true);
  assert.deepEqual([win.ordered, win.chains, win.bonus, win.total], [10, [3, 4], 75, 175]);
  assert.equal(powerScore([2, 3, 4, 11, 22, 27, 28, 29, 30, 38], 2, true).total, 140);
  assert.equal(powerScore([2, 3, 4, 11, 22, 27, 28, 29, 30, 38], 4, true).total, 210);
  assert.equal(powerScore([5, 9, 14, 15, 16, 31, 26, 40, 41, 42], 3, false).total, 50);
  assert.equal(powerScore([3, 8, 11, 19, 20, 21, 27, 35, 44, 40], 3, false).total, 55);
  assert.equal(powerScore([40, 1, 20, 3, 30, 5, 10, 7, 25, 9], 3, false).total, 5);
  const joker = powerScore([3, 6, 11, 101, 15, 19, 20, 102, 22, 18], 3, false);
  assert.deepEqual([joker.ordered, joker.chains, joker.total], [9, [4], 60]);
});
