import { ONLINE, webBase } from '../core/native';
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { api, prettyCode } from '../core/api';
import { errorText, t } from '../core/messages';
import { along, runLength, valuesOf } from '../core/rack';
import { ME, OFFLINE, offlineGame } from '../core/offline';
import { feedback, prefs } from '../core/prefs';
import { act, busy, closeRoom, hand, history, notice, openRoom, play, refresh, roomError, table } from '../core/room';
import { closeSheet, go, openSheet, replace, sheet } from '../core/router';
import { chainPoints, POWERS, powerScore, score, scoreParts, type PowerKey } from '../core/rules';
import { cardHidden, hideCard, pushState, turnOn } from '../core/push';
import { user } from '../core/session';
import type { RoomState, RoundView, Seat, TableView } from '../core/types';
import { BotMark, EndGameSheet, PlayWithBots } from './Bots';
import { Avatar, BACK_HOME, ErrorBox, Icon, RMark, Sheet, Star } from './common';
import { CardBack, CardFace, Flights, fly, spotOf, type FlightSpec } from './Flights';
import { bestInOrder, ConfirmSheet, GiveUpSheet, ICONS, isPowerful, LookSheet, name as powerName, roomOn, roomPoints, PileSheet, PowerBar, powerMove, ShiftSheet, ShopButton, ShopSheet, TakeSheet, type PowerMove } from './Powers';
import { QrCode } from './Qr';
import { Rack } from './Rack';

/** 'Play to 500', or 'One round' for a room whose match is one round (target 0). */
const targetText = (n: number) => (n === 0 ? t('oneRoundMatch') : t('playToN', { n }));
/** How long the round's result shows online before anyone can deal the next round. */
const DEAL_LOCK_MS = 5000;
const isBot = (tbl: TableView, uid: string | null) => tbl.room.code === OFFLINE && uid !== null && uid !== ME;

const nameOf = (tbl: TableView, uid: string | null, me: string) =>
  uid === me ? t('you') : tbl.seats.find((s) => s.uid === uid)?.name ?? history.value?.players[uid ?? '']?.name ?? t('deletedPlayer');

export function Room({ code }: { code: string }) {
  useEffect(() => { openRoom(code); return closeRoom; }, [code]);
  const tbl = table.value;
  const offline = code === OFFLINE;
  const me = offline ? ME : user.value?.uid ?? '';
  if (offline && !offlineGame.value) {
    return (
      <main class="screen center">
        <p class="muted">{t('botsNote')}</p>
        <PlayWithBots primary />
        <button type="button" class="btn ghost" onClick={() => replace('#/')}>{t(BACK_HOME)}</button>
      </main>
    );
  }
  if (roomError.value) {
    return (
      <main class="screen center">
        <ErrorBox reason={roomError.value} />
        <button type="button" class="btn" onClick={() => replace('#/')}>{t(BACK_HOME)}</button>
      </main>
    );
  }
  if (!tbl) return <main class="screen center"><p class="muted">{t('loading')}</p></main>;
  const round = tbl.round;
  return (
    <main class={'screen room' + (round?.status === 'playing' ? ' playing' : '')}>
      <header class="bar">
        <button type="button" class="icon-btn" aria-label={t('back')} onClick={() => go('#/')}><Icon name="back" /></button>
        <div class="title">
          <h1>{tbl.room.name}</h1>
          <span class="small">
            {offline && offlineGame.value ? `${t('botsSubtitle', { level: t(offlineGame.value.setup.level) })} · ` : ''}
            {isPowerful(tbl) ? `${t('modePowerful')} · ` : ''}
            {isPowerful(tbl) && !round ? `${t('pointsEachRound', { n: roomPoints(tbl) })} · ` : ''}
            {round && <><span class="deck-n" role="img" aria-label={t('deckRange', { n: round.deck_size })}>{round.deck_size}</span>{' · '}</>}
            {targetText(tbl.room.target_score)}{round ? ` · ${t('round')} ${round.number}` : ''}
          </span>
        </div>
        {offline && prefs.value.dev && prefs.value.devRacks && round?.status === 'playing' && (
          <button type="button" class="icon-btn" aria-label={t('everyRack')} onClick={() => openSheet('every-rack')}><Icon name="deck" /></button>
        )}
        {tbl.match && <button type="button" class="icon-btn" aria-label={t('scores')} onClick={() => { void refresh(); openSheet('scores'); }}><Icon name="chart" /></button>}
      </header>
      {round === null ? ONLINE && <Lobby tbl={tbl} me={me} />
        : round.status === 'playing' ? <Table tbl={tbl} round={round} me={me} />
        : <RoundOver tbl={tbl} round={round} me={me} />}
      {notice.value && <div class="toast" role="status">{notice.value === 'stale_move' ? t('moveTooLate') : errorText(notice.value)}</div>}
      {sheet.value === 'scores' && <ScoresSheet tbl={tbl} me={me} />}
      {sheet.value === 'every-rack' && round && <EveryRackSheet tbl={tbl} round={round} me={me} />}
      {ONLINE && sheet.value === 'leave' && <LeaveSheet code={tbl.room.code} />}
      {sheet.value === 'end-game' && <EndGameSheet />}
      {sheet.value === 'shop' && isPowerful(tbl) && <ShopSheet tbl={tbl} />}
      {sheet.value === 'pile' && round && <PileSheet round={round} />}
      {sheet.value === 'take' && round && <TakeSheet tbl={tbl} round={round} me={me} />}
      {sheet.value === 'look' && round && <LookSheet tbl={tbl} round={round} me={me} drawn={round.turn === me ? hand.value?.drawn ?? null : null} />}
      {sheet.value === 'p-shift' && round && <ShiftSheet round={round} />}
      {(sheet.value === 'p-shuffle' || sheet.value === 'p-redeal' || sheet.value === 'p-second') && round && (
        <ConfirmSheet kind={sheet.value === 'p-shuffle' ? 'shuffle' : sheet.value === 'p-redeal' ? 'redeal' : 'second'} round={round} code={tbl.room.code}
          drawn={round.turn === me ? hand.value?.drawn ?? null : null} />
      )}
      {sheet.value === 'p-giveup' && round && <GiveUpSheet round={round} code={tbl.room.code} me={me} />}
    </main>
  );
}

/** The lobby of a Powerful room: the powerups that are on here, before the first deal. */
function RoomPowers({ tbl }: { tbl: TableView }) {
  const on = (Object.keys(POWERS) as PowerKey[]).filter((k) => roomOn(tbl, k));
  return (
    <div class="room-powers">
      <span class="label">{t('powerupsHere')}</span>
      <ul>{on.map((k) => <li key={k}><Icon name={ICONS[k]} />{powerName(k)}</li>)}</ul>
    </div>
  );
}

function Lobby({ tbl, me }: { tbl: TableView; me: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${webBase()}#/join/${tbl.room.code}`;
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: tbl.room.name, url: link }); return; } catch { /* closed */ }
    }
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const organizer = tbl.room.organizer === me;
  const free = Math.max(0, tbl.room.max_players - tbl.seats.length);
  return (
    <>
      <p class="muted">{t('lobbyLead')}</p>
      <div class="code-box">
        <QrCode text={link} />
        <span class="small">{t('roomCode')}</span>
        <span class="code">{prettyCode(tbl.room.code)}</span>
      </div>
      <button type="button" class="btn" onClick={share}><Icon name="share" />{copied ? t('copied') : t('shareLink')}</button>
      <SeatList tbl={tbl} me={me} free={free} />
      {isPowerful(tbl) && <RoomPowers tbl={tbl} />}
      {isPowerful(tbl) && <ShopButton tbl={tbl} />}
      <span class="spacer" />
      {organizer
        ? <button type="button" class="btn primary" disabled={busy.value || tbl.seats.length < 2} onClick={() => act(() => play.deal(tbl.room.code))}>{t('deal')}</button>
        : <p class="note" style={{ textAlign: 'center' }}>{t('waitingForHost', { name: nameOf(tbl, tbl.room.organizer, me) })}</p>}
      {organizer && tbl.seats.length < 2 && <p class="note" style={{ textAlign: 'center' }}>{t('needTwo')}</p>}
      <button type="button" class="btn ghost" onClick={() => openSheet('leave')}><Icon name="exit" />{t('leaveRoom')}</button>
    </>
  );
}

function SeatList({ tbl, me, free }: { tbl: TableView; me: string; free: number }) {
  return (
    <div class="list">
      <h2>{t('players')}</h2>
      {tbl.seats.map((s) => (
        <div class="seat" key={s.uid}>
          <Avatar name={s.name} emoji={s.emoji} />
          <span class="who">{s.uid === me ? `${s.name} (${t('you')})` : s.name}</span>
          {s.uid === tbl.room.organizer && <span class="tag">{t('host')}</span>}
        </div>
      ))}
      {Array.from({ length: free }, (_, i) => <div class="seat free" key={`free-${i}`}><span class="avatar" aria-hidden="true">+</span>{t('freeSeat')}</div>)}
    </div>
  );
}

/** What the table shows instead of the latest state while cards fly (so nothing lands before its card). */
interface Hold {
  /** The discard pile's top while a card flies onto or off it: a number, null (empty) or 'none' (only the cards under it). */
  pileTop?: number | null | 'none';
  hideDrawn?: boolean;
  slot?: number;
  /** Shift: the other row whose card is in the air. */
  slot2?: number;
  hideOther?: boolean;
}

/** Cards under the top one in a stack: at most 2 (3 cards shown), each 3px further left and up. */
function Under({ n, look }: { n: number; look: 'back' | 'face' }) {
  return <>{Array.from({ length: Math.max(0, Math.min(2, n)) }, (_, k) => {
    const off = (2 - Math.min(2, n) + k) * 3; // back card first, so each card covers the one behind it
    return <span key={k} class={'pc under ' + look} style={{ left: `${off}px`, top: `${off}px` }} aria-hidden="true" />;
  })}</>;
}

function Table({ tbl, round, me }: { tbl: TableView; round: RoundView; me: string }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [just, setJust] = useState<number | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const deckRef = useRef<HTMLButtonElement>(null);
  const pileRef = useRef<HTMLSpanElement>(null);
  const drawnRef = useRef<HTMLSpanElement>(null);
  const rackRef = useRef<HTMLDivElement>(null);
  const prev = useRef<RoundView>(round);
  // Flights play one after another: a move first, then the pile turned over into the deck.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const deckBefore = useRef({ round: round.number, count: round.deck_count });
  const [deckRefilling, setDeckRefilling] = useState(false);
  const my = hand.value;
  const myTurn = round.turn === me;
  const drawn = myTurn ? my?.drawn ?? null : null;
  const canTake = myTurn && drawn === null && round.discard_top !== null;
  const canDraw = myTurn && !round.has_drawn && (round.deck_count > 0 || (round.discards?.length ?? 2) > 1);
  const touch = prefs.value.tapTwice;
  const code = tbl.room.code;
  useEffect(() => { setSelected(null); }, [round.move_no]);
  useEffect(() => { if (just === null) return; const id = setTimeout(() => setJust(null), 2500); return () => clearTimeout(id); }, [just]);

  const spots = () => ({ deck: spotOf(deckRef.current), pile: spotOf(pileRef.current), drawn: spotOf(drawnRef.current) });
  // Where a card sits in rack slot i with number v (its number's place along the row), at half size.
  const slotSpot = (slot: number, v: number) => {
    const tile = rackRef.current?.querySelector(`[data-slot="${slot}"] .tile`);
    if (!tile) return null;
    const r = tile.getBoundingClientRect();
    return { x: r.left + (r.width - 46) * along(Math.min(v, round.deck_size), round.deck_size) + 23, y: r.top + r.height / 2, scale: 0.5 };
  };
  // A side of the screen at a player's chip: their cards come in from there and go out there.
  const side = (uid: string) => {
    const chip = document.querySelector(`.opp[data-uid="${uid}"]`)?.getBoundingClientRect();
    return { x: innerWidth + 50, y: chip ? chip.top + chip.height / 2 : 80, rotate: 25 };
  };

  // My moves: the cards fly at once, while the server answers; the table shows the answer when they have landed.
  const run = async (flights: (FlightSpec | null)[], h: Hold, call: () => Promise<RoomState>) => {
    setHold(h);
    const f = fly(flights);
    queue.current = f.landed;
    const ok = await act(call);
    await f.landed;
    f.remove();
    setHold(null);
    return ok;
  };
  // With Peek the deck's top card is already open: it flies face up and doesn't turn over again.
  const peekedDraw = useRef<number | null>(null);
  const draw = () => {
    if (!canDraw || busy.value) return;
    const s = spots();
    const open = isPowerful(tbl) && typeof my?.peek === 'number' ? my.peek : null;
    peekedDraw.current = open;
    void run([s.deck && s.drawn && (open !== null
      ? { from: { ...s.deck, rotate: -4 }, to: s.drawn, look: 'new', value: open, ms: 480 }
      : { from: { ...s.deck, rotate: -4 }, to: s.drawn, look: 'back', ms: 480 })], { hideDrawn: true },
      () => play.move(code, round.move_no, { type: 'draw' })).then((ok) => ok && feedback.draw());
  };
  const discard = () => {
    if (drawn === null || busy.value) return;
    const s = spots();
    void run([s.drawn && s.pile && { from: s.drawn, to: s.pile, look: 'new', value: drawn, ms: 320 }],
      { hideDrawn: true, pileTop: round.discard_top ?? 'none' }, () => play.move(code, round.move_no, { type: 'discard' })).then((ok) => ok && feedback.place());
  };
  // A powerup confirmed in its sheet (Powers.tsx). Shift: the two cards fly past each other to their new rows.
  const playPower = (m: PowerMove) => {
    if (!my || busy.value) return;
    const just = m.type === 'shift' ? m.slot2 : m.slot;
    if (m.type === 'shift') {
      const v = valuesOf(my.cards, round.deck_size, true);
      const a = m.slot, b = m.slot2;
      const fromA = slotSpot(a, v[a]!), toA = slotSpot(b, v[a]!), fromB = slotSpot(b, v[b]!), toB = slotSpot(a, v[b]!);
      void run([
        fromA && toA && { from: fromA, to: { ...toA, scale: 0.5 }, look: 'face', value: my.cards[a], ms: 560 },
        fromB && toB && { from: fromB, to: { ...toB, scale: 0.5 }, look: 'face', value: my.cards[b], ms: 560 },
      ], { slot: a, slot2: b }, () => play.move(code, round.move_no, m)).then((ok) => { if (ok) { setJust(just); feedback.place(); } });
      return;
    }
    void act(() => play.move(code, round.move_no, m)).then((ok) => { if (ok) { setJust(just); feedback.place(); } });
  };
  const pending = powerMove.value;
  useEffect(() => {
    if (!pending) return;
    powerMove.value = null;
    // The sheet closes first (a history step back): the move waits a moment so the table is the screen again.
    if (myTurn) setTimeout(() => playPower(pending), 60);
  }, [pending]);
  const swap = (slot: number) => {
    if (!myTurn || busy.value || (drawn === null && !canTake) || !my) return;
    if (touch && selected !== slot) { setSelected(slot); return; }
    const s = spots();
    const fromDrawn = drawn !== null;
    const incoming = fromDrawn ? drawn : round.discard_top!;
    const outgoing = my.cards[slot] ?? 0;
    const into = slotSpot(slot, incoming), out = slotSpot(slot, outgoing);
    const from = fromDrawn ? s.drawn : s.pile;
    void run([
      from && into && { from, to: into, look: fromDrawn ? 'new' : 'face', value: incoming, ms: 560 },
      out && s.pile && { from: out, to: s.pile, look: 'face', value: outgoing, ms: 560 },
    ], { hideDrawn: fromDrawn, slot, pileTop: fromDrawn ? round.discard_top ?? 'none' : 'none' },
    () => play.move(code, round.move_no, { type: 'swap', source: fromDrawn ? 'drawn' : 'discard', slot })).then((ok) => { if (ok) { setJust(slot); feedback.place(); } });
  };

  // The other players' moves, as they arrive: the same flights, so everyone sees each move.
  useLayoutEffect(() => {
    const p = prev.current;
    prev.current = round;
    const lm = round.last_move;
    if (p === round || p.number !== round.number || round.move_no !== p.move_no + 1 || !lm || lm.uid === me) return;
    // Powerful moves change racks without a card on the table to follow: no flight.
    if (lm.type !== 'draw' && lm.type !== 'discard' && lm.type !== 'swap') return;
    const s = spots();
    if (!s.deck || !s.pile || !s.drawn) return;
    const known = round.drawn !== undefined || p.drawn !== undefined;
    // With Peek I saw the card on the deck: it flies open, without turning over.
    const peeked = lm.type === 'draw' && round.drawn === undefined ? hand.value?.peeked_drawn : undefined;
    let flights: FlightSpec[] = [];
    let h: Hold = {};
    if (lm.type === 'draw') {
      h = { hideOther: true };
      flights = [peeked !== undefined
        ? { from: s.deck, to: s.drawn, look: 'face', value: peeked, ms: 480 }
        : { from: s.deck, to: s.drawn, look: known ? 'face' : 'back', flip: known, value: round.drawn, ms: 480 }];
    } else if (lm.type === 'discard') {
      h = { pileTop: p.discard_top ?? 'none', hideOther: true };
      flights = [{ from: s.drawn, to: s.pile, look: 'face', flip: p.drawn === undefined, value: round.discard_top, ms: 420 }];
    } else if (lm.source === 'drawn') {
      h = { pileTop: p.discard_top ?? 'none', hideOther: true };
      flights = [
        { from: s.drawn, to: side(lm.uid), look: p.drawn === undefined ? 'back' : 'face', value: p.drawn, ms: 520 },
        { from: side(lm.uid), to: s.pile, look: 'face', value: round.discard_top, ms: 560 },
      ];
    } else {
      h = { pileTop: 'none' };
      flights = [
        { from: s.pile, to: side(lm.uid), look: 'face', value: p.discard_top, ms: 520 },
        { from: { ...side(lm.uid), y: side(lm.uid).y + 60 }, to: s.pile, look: 'face', value: round.discard_top, ms: 560 },
      ];
    }
    setHold(h);
    const f = fly(flights);
    queue.current = f.landed;
    void f.landed.then(() => { f.remove(); setHold(null); });
  }, [round.number, round.move_no]);

  // The deck ran out and the discards under the top card were turned over into a new deck: cards fly from the
  // pile to the deck, turning face down; the deck shows empty until they land.
  useLayoutEffect(() => {
    const before = deckBefore.current;
    deckBefore.current = { round: round.number, count: round.deck_count };
    if (before.round !== round.number || round.deck_count <= before.count) return;
    setDeckRefilling(true);
    queue.current = queue.current.then(async () => {
      const s = spots();
      if (s.pile && s.deck) {
        const f = fly([0, 1, 2].map((k) => ({ from: { ...s.pile!, x: s.pile!.x - 3 * k, y: s.pile!.y - 3 * k }, to: s.deck!, look: 'face' as const, flip: 'down' as const, ms: 380 + 90 * k })));
        await f.landed;
        f.remove();
      }
      setDeckRefilling(false);
    });
  }, [round.number, round.deck_count]);

  // A sound and a buzz when the turn comes to me (not for my own draw, which keeps the turn).
  const turnBefore = useRef(round.turn);
  useEffect(() => {
    if (round.turn === me && turnBefore.current !== me) feedback.yourTurn();
    turnBefore.current = round.turn;
  }, [round.turn, round.number]);

  const turnName = nameOf(tbl, round.turn, me);
  const inRound = !!round.players[me];
  const pileTop = hold?.pileTop !== undefined ? hold.pileTop : round.discard_top;
  const deckCount = deckRefilling ? 0 : round.deck_count;
  const players = Object.keys(round.players).length;
  // Cards in the discard pile: the deck's cards that are in no rack, not in the deck and not drawn.
  const inPile = round.discards?.length ?? Math.max(0, round.deck_size - round.deck_count - 10 * players - (round.has_drawn ? 1 : 0));
  const showMine = drawn !== null && !hold?.hideDrawn;
  const peek = isPowerful(tbl) && deckCount > 0 && typeof my?.peek === 'number' ? my.peek : null;
  const showOther = !myTurn && round.has_drawn && !hold?.hideOther;
  // Powerful: what each player gets if someone else wins now (the others' only in rooms that show scores), and mine
  // spelled out above my rack.
  const powerful = isPowerful(tbl);
  const nowOf = (uid: string): number | null => (!powerful || round.status !== 'playing' ? null
    : uid === me ? my?.score ?? null : round.players[uid]?.score ?? null);
  const now = powerful && my && round.status === 'playing' ? powerScore(my.cards, players, false) : null;
  // Last chance (Powerful): a rack is in order and someone still holds a chance.
  const lastOn = !!round.last_chances;
  const mineInOrder = lastOn && round.players[me]?.in_order !== undefined;
  const rival = lastOn ? bestInOrder(round, me) : null;
  const hint = myTurn
    ? (drawn !== null ? (selected !== null ? t('hintConfirm') : t('hintDrawnN', { n: drawn }))
      : selected !== null ? t('hintConfirm') : round.discard_top !== null ? t('hintStart', { n: round.discard_top }) : t('hintStartEmpty'))
    : round.has_drawn ? t('theyDrew', { name: turnName }) + '.'
    : isBot(tbl, round.turn) ? t('isThinking', { name: turnName }) : t('isPlaying', { name: turnName });
  return (
    <div class="table-area">
      {myTurn && <div class="turn-glow" aria-hidden="true" />}
      <div class="opponents">
        {tbl.seats.map((s: Seat) => (
          <div key={s.uid} data-uid={s.uid} class={'opp' + (round.turn === s.uid ? ' turn' : '') + (round.players[s.uid] ? '' : ' out')
            + (lastOn && !round.players[s.uid]?.last ? (round.players[s.uid]?.in_order ? ' done' : ' skip') : '')}>
            {isBot(tbl, s.uid) && <BotMark />}
            <span>{s.uid === me ? t('you') : s.name}</span>
            {lastOn && round.players[s.uid]?.in_order !== undefined && <span class="in-order" role="img" aria-label={t('inOrderChip')}>✓</span>}
            {lastOn && (round.players[s.uid]?.last ?? 0) > 0 && (
              <span class="chances" aria-label={t('chancesChip', { n: round.players[s.uid]!.last! })}><Icon name="last" />{round.players[s.uid]!.last}</span>
            )}
            {isBot(tbl, s.uid) && round.turn === s.uid && !round.has_drawn && <span class="dots" aria-hidden="true">···</span>}
            <span class="total">{s.total}</span>
            {nowOf(s.uid) !== null && <span class="now" aria-label={t('nowChip', { n: nowOf(s.uid)! })}>+{nowOf(s.uid)}</span>}
          </div>
        ))}
      </div>
      <div class="table-top">
        <div class="stack deck-stack">
          <Under n={deckCount > 14 ? 2 : deckCount > 1 ? 1 : 0} look="back" />
          <button type="button" ref={deckRef} class={(peek !== null ? 'pc face peeked' + (peek > 100 ? ' joker' : '') : 'pc back') + ' top' + (canDraw ? ' can' : '') + (deckCount === 0 ? ' gone' : '')}
            disabled={!canDraw || busy.value} aria-label={t('deckCards', { n: round.deck_count }) + (peek !== null ? `, ${t('peekTop', { n: peek })}` : '') + (canDraw ? `, ${t('draw')}` : '')} onClick={draw}>
            {peek === null
              ? <RMark />
              : <>
                  {peek > 100 ? <><b><Star /></b><Star class="mid" /><small><Star /></small></> : <><b>{peek}</b><small>{peek}</small></>}
                  <span class="peek-eye" aria-hidden="true"><Icon name="eye" /></span>
                </>}
          </button>
          <span class={'cap' + (peek !== null ? ' peek' : '')}>{t('deckLeft', { n: deckCount })}{peek !== null && ` · ${t('pw_peek')}`}</span>
        </div>
        <div class="stack pile-stack">
          <Under n={pileTop === 'none' ? Math.min(2, inPile - 1) : inPile > 4 ? 2 : inPile > 1 ? 1 : 0} look="face" />
          <span ref={pileRef} class="spot top">
            {typeof pileTop === 'number' ? <CardFace value={pileTop} label={`${t('discard')} ${pileTop}`} />
              : pileTop === null ? <span class="pc empty" /> : null}
          </span>
          <span ref={drawnRef} class="spot drawn">
            {showMine && <CardFace value={drawn!} look="new" class={peekedDraw.current === drawn ? '' : 'flip-in'} label={t('drawnCard', { n: drawn! })} />}
            {showOther && (round.drawn !== undefined
              ? <CardFace value={round.drawn} label={`${t('theirCard', { name: turnName })} ${round.drawn}`} />
              : typeof my?.peeked_drawn === 'number'
              ? <CardFace value={my.peeked_drawn} class="peeked" label={`${t('theirCard', { name: turnName })} ${my.peeked_drawn > 100 ? t('joker') : my.peeked_drawn}`} />
              : <CardBack label={t('theirCard', { name: turnName })} />)}
          </span>
          <span class="cap">{t('discard')}</span>
        </div>
        <div class={'table-hint' + (myTurn ? ' mine' : '')}>
          {myTurn ? <b class="turn-head">{t(lastOn ? 'yourLastChance' : 'yourTurn')}</b> : lastOn && <b class="last-head">{t('lastChances')}</b>}
          <span aria-live="polite">{hint}</span>
          {drawn !== null && <button type="button" class="btn" disabled={busy.value} onClick={discard}>{t('discardIt')}</button>}
        </div>
      </div>
      {lastOn && myTurn && my && (
        <div class={'last-banner' + (mineInOrder ? ' mine' : '')} role="status">
          {mineInOrder ? <span aria-hidden="true">✓</span> : <Icon name="last" />}
          <span>
            {mineInOrder ? t('lastMine', { n: round.players[me]?.if_won ?? 0 })
              : rival ? t('lastBeat', { name: rival.name, n: rival.score }) : t('lastGetInOrder')}
            {' '}{(my.powers?.last ?? 1) > 1 ? t('lastMore', { n: (my.powers?.last ?? 1) - 1 }) : t('lastOnly')}
          </span>
          <button type="button" class="btn" disabled={busy.value} onClick={() => openSheet('p-giveup')}>{t(mineInOrder ? 'stopHere' : 'giveUp')}</button>
        </div>
      )}
      <div ref={rackRef} class="rack-area">
        {ONLINE && code !== OFFLINE && inRound && !myTurn && round.move_no > 0 && pushState.value === 'off' && !cardHidden.value && <PushCard />}
        {!inRound && <p class="note join-next">{t('joinNextRound')}</p>}
        {now && (
          <p class="now-line">
            {t('nowIf')} <b>{now.orderPoints}</b> {t('nowOrdered')}
            {now.chains.map((n, i) => <Fragment key={i}> + <b class="gold">{chainPoints(n) / 2}</b> {t('nowChain', { n })} <span class="gold">½</span></Fragment>)}
            {now.chains.length > 0 && <> = <b class="sum">{now.total}</b></>}
          </p>
        )}
        {my && <Rack cards={my.cards} deckSize={round.deck_size} just={just} powerful={powerful}
          selected={selected} hidden={hold?.slot2 !== undefined ? [hold.slot!, hold.slot2] : hold?.slot ?? null}
          onSlot={myTurn && (drawn !== null || canTake) && !busy.value ? swap : undefined} />}
        {my && isPowerful(tbl) && round.status === 'playing' && <PowerBar round={round} drawn={drawn} myTurn={myTurn} />}
      </div>
      <Flights />
    </div>
  );
}

/** Once per device, in an online room while the others play (Interface canvas "Room: turn on notifications"). */
function PushCard() {
  return (
    <section class="push-card" aria-labelledby="push-card-title">
      <div class="head">
        <span class="badge"><Icon name="bell" /></span>
        <div>
          <h2 id="push-card-title">{t('pushCardTitle')}</h2>
          <p>{t('pushCardText')}</p>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="btn ghost" onClick={hideCard}>{t('notNow')}</button>
        <button type="button" class="btn primary" onClick={() => void turnOn()}>{t('turnOn')}</button>
      </div>
    </section>
  );
}

function RoundOver({ tbl, round, me }: { tbl: TableView; round: RoundView; me: string }) {
  const organizer = tbl.room.organizer === me;
  const matchWinner = tbl.match?.winner ?? null;
  const myRack = round.players[me]?.rack ?? hand.value?.cards ?? null;
  const winner = round.winner;
  const players = Object.keys(round.players).length;
  const title = winner === null ? t('roundStopped', { n: round.number }) : winner === me ? t('youWinRound', { n: round.number }) : t('winsRound', { name: nameOf(tbl, winner, me), n: round.number });
  // Once, when the round's result shows: a fanfare for my win, a short fall for anyone else's.
  useEffect(() => {
    if (winner === null || !round.players[me]) return;
    if (winner === me) feedback.win(); else feedback.lose();
  }, [round.number, tbl.match?.number]);
  const winnerRack = winner ? round.players[winner]?.rack ?? null : null;
  // Last chance: more than one rack in order, the highest won (the Classic test of a rack in order).
  const inOrderCount = isPowerful(tbl) ? Object.values(round.players).filter((p) => p.rack && score(p.rack, players) > 50).length : 0;
  const parts = winnerRack ? scoreParts(winnerRack, players) : null;
  // Powerful: my round's points part by part (chains at half unless I won).
  const myPower = isPowerful(tbl) && myRack ? powerScore(myRack, players, winner === me) : null;
  const target = tbl.room.target_score;
  const leader = [...tbl.seats].sort((a, b) => b.total - a.total)[0];
  const next = round.next_first;
  // Online, anyone may deal the next round, after 5 s on this screen so everyone sees the result first.
  const online = tbl.room.code !== OFFLINE;
  const [locked, setLocked] = useState(online);
  useEffect(() => {
    if (!online) return;
    setLocked(true);
    const timer = setTimeout(() => setLocked(false), DEAL_LOCK_MS);
    return () => clearTimeout(timer);
  }, [round.number, tbl.match?.number]);
  // The round that ends a match shows first; its button opens the match result, which can go back to it.
  const [showMatch, setShowMatch] = useState(false);
  useEffect(() => setShowMatch(false), [tbl.match?.number, round.number]);
  if (matchWinner && showMatch) {
    const ranked = [...tbl.seats].sort((a, b) => b.total - a.total);
    const rounds = history.value?.matches.at(-1)?.rounds ?? [];
    const mine = rounds.map((r) => r.scores[me]).filter((s): s is number => typeof s === 'number');
    const won = rounds.filter((r) => r.winner === me).length;
    // The longest chain I scored, read back from the bonus of my full racks (a chain only counts in a full rack).
    const chain = isPowerful(tbl) ? 0 : Math.max(0, ...mine.filter((s) => s > 50).map((s) => chainFromScore(s, players)));
    return (
      <>
        <div class="result">
          <Icon name="trophy" />
          <span class="muted">{rounds.length === 1 ? t('matchAfterOne') : t('matchAfter', { n: rounds.length || round.number })}</span>
          <h1>{matchWinner === me ? t('youWinMatch') : t('winsMatch', { name: nameOf(tbl, matchWinner, me) })}</h1>
          <span class="small">{target === 0 ? t('oneRoundMatch') : t('firstToPass', { n: target })}</span>
        </div>
        <ol class="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {ranked.map((s, i) => (
            <li key={s.uid} class={'place' + (s.uid === matchWinner ? ' first' : '')}>
              <span class="n">{i + 1}</span><span class="who">{s.uid === me ? t('you') : s.name}</span><span class="pts">{s.total}</span>
            </li>
          ))}
        </ol>
        {mine.length > 0 && (
          <div class="stats">
            <div><b class="num">{won}</b><span>{t('statRoundsWon')}</span></div>
            <div><b class="num">{Math.max(...mine)}</b><span>{t('statBest')}</span></div>
            {chain >= 3 && <div><b class="num">×{chain}</b><span>{t('statChain')}</span></div>}
          </div>
        )}
        <button type="button" class="btn ghost" onClick={() => setShowMatch(false)}>{t('lastRound')}</button>
        <span class="spacer" />
        {organizer
          ? <button type="button" class="btn primary" disabled={busy.value || tbl.seats.length < 2} onClick={() => act(() => play.deal(tbl.room.code))}>{t('newMatch')}</button>
          : <p class="note" style={{ textAlign: 'center' }}>{t('waitingNewMatch')}</p>}
        <button type="button" class="btn ghost" onClick={() => go('#/')}>{t(BACK_HOME)}</button>
      </>
    );
  }
  return (
    <>
      <div class="result">
        {winner !== null && <Icon name="trophy" />}
        {winner !== null && <h1>{t('rackComplete')}</h1>}
        <span class={winner === null ? '' : 'muted'}>{winner === null ? <h1>{title}</h1> : title}</span>
        {winner !== null && round.turns?.[winner] !== undefined && <span class="small">{round.turns[winner] === 1 ? t('inOneTurn') : t('inTurns', { n: round.turns[winner]! })}</span>}
        {inOrderCount > 1 && <span class="small">{t('racksInOrder', { n: inOrderCount })}</span>}
      </div>
      <RackStrip tbl={tbl} round={round} me={me} fallback={myRack} />
      {!myPower && winner === me && parts && parts.ordered === 10 && (
        <dl class="breakdown">
          <div><dt>{t('allInOrder')}</dt><dd class="num">50</dd></div>
          {parts.full > 0 && <div><dt>{t('fullBonus')}</dt><dd class="num">+{parts.full}</dd></div>}
          {parts.chain > 0 && <div><dt>{t('chainBonus', { n: parts.longest })}</dt><dd class="num">+{parts.chain}</dd></div>}
          <div class="sum"><dt>{t('thisRound')}</dt><dd class="num">{50 + parts.full + parts.chain}</dd></div>
        </dl>
      )}
      {myPower && (
        <dl class="breakdown">
          <div><dt>{myPower.ordered === 10 ? t('allInOrder') : t('inOrder', { n: myPower.ordered })}</dt><dd class="num">{myPower.orderPoints}</dd></div>
          {myPower.chains.map((n, i) => (
            <div key={i}><dt>{myPower.won ? t('pChainFull', { n }) : t('pChainHalf', { n })}</dt><dd class="num gold">+{myPower.won ? chainPoints(n) : chainPoints(n) / 2}</dd></div>
          ))}
          {myPower.won && <div><dt>{t('pWin', { n: players })}</dt><dd class="num">+{myPower.bonus}</dd></div>}
          <div class="sum"><dt>{t('thisRound')}</dt><dd class="num">{myPower.total}</dd></div>
        </dl>
      )}
      {myPower && !myPower.won && myPower.chains.length > 0 && <p class="note" style={{ textAlign: 'center' }}>{t('pHalfNote')}</p>}
      <table class="scores-table round-scores">
        <thead><tr><th scope="col">{t('players')}</th><th scope="col">{t('thisRound')}</th><th scope="col">{t('scores')}</th></tr></thead>
        <tbody>
          {tbl.seats.map((s) => (
            <tr key={s.uid}>
              <th scope="row" class={s.uid === winner ? 'win' : ''}>{s.uid === me ? t('you') : s.name}</th>
              <td class={'num' + (s.uid === winner ? ' win' : '')}>{round.players[s.uid]?.score ?? '–'}</td>
              <td class="num">{s.total}{target > 0 ? ` / ${target}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {target > 0 && leader && !matchWinner && (
        <p class="note" style={{ textAlign: 'center' }}>
          {targetText(target)} · {leader.uid === me ? t('youNeedMore', { n: target - leader.total }) : t('needsMore', { name: nameOf(tbl, leader.uid, me), n: target - leader.total })}
        </p>
      )}
      <span class="spacer" />
      {isPowerful(tbl) && !matchWinner && <ShopButton tbl={tbl} />}
      {matchWinner
        ? <button type="button" class="btn primary" onClick={() => setShowMatch(true)}>{t('matchResult')}</button>
        : <button type="button" class="btn primary" disabled={busy.value || locked} onClick={() => act(() => play.deal(tbl.room.code))}>{t('dealNext')}</button>}
      {!matchWinner && next && <p class="note" style={{ textAlign: 'center' }}>{next === me ? t('youPlayFirst') : t('playsFirst', { name: nameOf(tbl, next, me) })}</p>}
    </>
  );
}

/** The longest chain behind a full rack's score (rules: scoreParts), or 0 when its score had no chain bonus. */
function chainFromScore(points: number, players: number): number {
  const chain = points - 50 - (players === 2 ? 0 : 25);
  if (chain <= 0) return 0;
  const steps = Math.round(Math.log2(chain / 25));
  return players === 2 ? steps + 3 : steps + 2;
}

/** The round's racks side by side, scrolling sideways: mine first, then the winner's, then the rest by round score.
 *  As many show as the screen fits; dots and a hint show only when some are out of view. */
function RackStrip({ tbl, round, me, fallback }: { tbl: TableView; round: RoundView; me: string; fallback: number[] | null }) {
  const strip = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<boolean[] | null>(null);
  const racks = Object.entries(round.players)
    .filter(([, p]) => p.rack)
    .map(([uid, p]) => ({ uid, cards: p.rack!, score: p.score ?? 0 }));
  if (!racks.some((r) => r.uid === me) && fallback) racks.push({ uid: me, cards: fallback, score: round.players[me]?.score ?? 0 });
  const rank = (uid: string) => (uid === me ? 0 : uid === round.winner ? 1 : 2);
  racks.sort((a, b) => rank(a.uid) - rank(b.uid) || b.score - a.score);
  const key = racks.map((r) => r.uid).join();
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const measure = () => {
      if (el.scrollWidth <= el.clientWidth + 1) { setSeen(null); return; }
      const box = el.getBoundingClientRect();
      setSeen([...el.children].map((c) => {
        const r = c.getBoundingClientRect();
        return r.left >= box.left - 2 && r.right <= box.right + 2;
      }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener('scroll', measure); };
  }, [key]);
  if (racks.length === 0) return null;
  return (
    <div class="rack-strip-wrap">
      <div class="rack-strip racks" ref={strip} role="region" aria-label={t('everyRack')} tabIndex={0}>
        {racks.map((r) => {
          const n = runLength(valuesOf(r.cards, round.deck_size, isPowerful(tbl)));
          return (
            <section key={r.uid} class={r.uid === round.winner ? 'winner' : r.uid === me ? 'mine' : ''}>
              <header>
                <strong>{nameOf(tbl, r.uid, me)}</strong>
                <span class="num" style={{ fontSize: '22px', fontWeight: 800, color: r.uid === round.winner ? 'var(--green)' : undefined }}>{r.score}</span>
                <span class="small">{n === 10 ? t('complete') : t('inOrder', { n })}</span>
              </header>
              <Rack cards={r.cards} deckSize={round.deck_size} small signs={false} powerful={isPowerful(tbl)} half={isPowerful(tbl) && r.uid !== round.winner} />
            </section>
          );
        })}
      </div>
      {seen && (
        <div class="strip-hint">
          <span class="dots" aria-hidden="true">{seen.map((on, i) => <span key={i} class={on ? 'on' : ''} />)}</span>
          <span>{t('swipeRacks')}</span>
        </div>
      )}
    </div>
  );
}

function EveryRackSheet({ tbl, round, me }: { tbl: TableView; round: RoundView; me: string }) {
  return (
    <Sheet title={t('everyRack')}>
      <div class="racks">
        {Object.entries(round.players).map(([uid, p]) => p.rack && (
          <section key={uid} class={uid === round.winner ? 'winner' : ''}>
            <header>
              <strong>{nameOf(tbl, uid, me)}</strong>
              <span class="num" style={{ fontSize: '20px', fontWeight: 700 }}>{p.score ?? 0}</span>
              <span class="small">{runLength(valuesOf(p.rack, round.deck_size, isPowerful(tbl))) === 10 ? t('complete') : t('inOrder', { n: runLength(valuesOf(p.rack, round.deck_size, isPowerful(tbl))) })}</span>
            </header>
            <Rack cards={p.rack} deckSize={round.deck_size} small signs={false} powerful={isPowerful(tbl)} half={isPowerful(tbl) && uid !== round.winner} />
          </section>
        ))}
      </div>
    </Sheet>
  );
}

function ScoresSheet({ tbl, me }: { tbl: TableView; me: string }) {
  const match = history.value?.matches.at(-1);
  const best = Math.max(0, ...tbl.seats.map((s) => s.total));
  return (
    <Sheet title={t('scores')}>
      <div class="list">
        {tbl.seats.map((s) => (
          <div key={s.uid} class="field" style={{ gap: '5px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ fontWeight: s.uid === me ? 600 : 400 }}>{s.uid === me ? t('you') : s.name}</span>
              <span class="num" style={{ fontWeight: 700 }}>{s.total}{tbl.room.target_score > 0 && <span class="small"> / {tbl.room.target_score}</span>}</span>
            </div>
            {tbl.room.target_score > 0 && (
              <div class="bar-track" role="img" aria-label={`${s.total} / ${tbl.room.target_score}`}>
                <div style={{ width: `${Math.min(100, (100 * s.total) / tbl.room.target_score)}%`, opacity: s.total === best ? 1 : 0.55 }} />
              </div>
            )}
          </div>
        ))}
      </div>
      {match && match.rounds.length > 0 && (
        <>
          <table class="scores-table">
            <thead><tr><th scope="col">{t('round')}</th>{tbl.seats.map((s) => <th scope="col" key={s.uid}>{s.uid === me ? t('you') : s.name}</th>)}</tr></thead>
            <tbody>
              {match.rounds.map((r) => (
                <tr key={r.number}>
                  <th scope="row">{r.number}</th>
                  {tbl.seats.map((s) => <td key={s.uid} class={'num' + (r.winner === s.uid ? ' win' : '')}>{r.scores[s.uid] ?? '–'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p class="small">{t('roundWinnerBold')}</p>
        </>
      )}
      {tbl.room.code === OFFLINE && <button type="button" class="btn danger" onClick={() => openSheet('end-game')}>{t('endGame')}</button>}
    </Sheet>
  );
}

function LeaveSheet({ code }: { code: string }) {
  const [error, setError] = useState<string | null>(null);
  const leave = async () => {
    try { await api.leave(code); closeSheet(); setTimeout(() => replace('#/'), 0); }
    catch (e) { setError((e as { reason?: string }).reason ?? 'generic'); }
  };
  return (
    <Sheet title={t('leaveRoom')}>
      <ErrorBox reason={error} />
      <button type="button" class="btn danger" onClick={leave}>{t('leaveRoom')}</button>
      <button type="button" class="btn ghost" onClick={closeSheet}>{t('cancel')}</button>
    </Sheet>
  );
}