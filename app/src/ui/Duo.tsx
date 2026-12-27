// Two on this device (Gameplay canvas, "Two on this device, open racks"): the setup sheet, the table, the round's
// result and the saved game's card. Four layouts from two choices: face to face or side by side, on a phone or on a
// wide screen (foldable, tablet).
import { useEffect, useRef, useState } from 'preact/hooks';
import { cartOf, dealDuo, duoGame, duoMove, endDuo, isPowerful, peekAlone, peekOn, pointsLeft, roundNumber, seatOf, SEATS, setSit, startDuo, totals, type DuoGame, type DuoPower, type DuoSetup, type Seat, type Sit } from '../core/duo';
import { t } from '../core/messages';
import { feedback, prefs } from '../core/prefs';
import { runLength } from '../core/rack';
import { closeSheet, go, openSheet, replace, sheet } from '../core/router';
import { bestInOrder, chainPoints, deckSize, inOrder, isJoker, PILE_REACH, powerScore, RACK_SIZE, roundScores, scoreParts, type Move, type Round } from '../core/rules';
import { Bolt, Icon, RMark, Sheet } from './common';
import { Chips, DuoShop } from './DuoPowers';
import { CardFace, CardMarks, Flights, fly, reducedMotion, spotOf, type FlightSpec } from './Flights';
import { placeOf, Rack } from './Rack';

const SETUP_KEY = 'rungly.duo.setup';
const TARGETS = [200, 500, 1000, 0];
const POINTS = [5, 10, 15, 20];
const DECK = deckSize(2);
const cardName = (card: number) => (isJoker(card) ? t('joker') : card);

function lastSetup(): DuoSetup {
  const first: DuoSetup = { names: ['', ''], sit: 'face', target: 500, mode: 'powerful', points: 10 };
  try { return { ...first, ...(JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') as Partial<DuoSetup>) }; }
  catch { return first; }
}

const nameOf = (g: DuoGame, seat: Seat) => g.setup.names[seat] || t('playerN', { n: seat + 1 });
const targetText = (n: number) => (n === 0 ? t('oneRoundMatch') : t('playToN', { n }));

/** Wide enough for two racks with the cards between them (a foldable opened, a tablet, a phone on its side). */
function useWide(): boolean {
  const [query] = useState(() => matchMedia('(min-width: 640px)'));
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return wide;
}

// ---- Setup ----

function SitPicture({ sit }: { sit: Sit }) {
  const rows = (x: number, y: number, w: number) => [0, 1, 2, 3].map((i) => (
    <g key={`${x}-${y}-${i}`}>
      <rect x={x} y={y + i * 6} width={w} height="4" rx="1.5" fill="var(--mark)" />
      <rect x={x + ((3 - i) * (w - 6)) / 3} y={y + i * 6} width="6" height="4" rx="1.5" fill="#fff" />
    </g>
  ));
  return (
    <svg width="50" height="70" viewBox="0 0 56 78" aria-hidden="true">
      <rect x="4" y="1" width="48" height="76" rx="6" fill="var(--bg)" stroke="var(--violet-2)" stroke-width="1.5" />
      {sit === 'face' ? rows(13, 7, 30) : rows(9, 28, 17)}
      {sit === 'face' ? rows(13, 49, 30) : rows(30, 28, 17)}
      <rect x="18" y={sit === 'face' ? 33 : 8} width="8" height="11" rx="1.5" fill="#d9d4ff" />
      <rect x="30" y={sit === 'face' ? 33 : 8} width="8" height="11" rx="1.5" fill="var(--card)" />
    </svg>
  );
}

function SitChoice({ sit, onPick, small }: { sit: Sit; onPick: (sit: Sit) => void; small?: boolean }) {
  return (
    <div class="field">
      <span class="label">{t('howSit')}</span>
      <div class={'choices two' + (small ? ' small' : '')} role="radiogroup" aria-label={t('howSit')}>
        {(['face', 'side'] as const).map((s) => (
          <button type="button" key={s} class="choice text sit" role="radio" aria-checked={sit === s} onClick={() => onPick(s)}>
            <SitPicture sit={s} />{t(s === 'face' ? 'sitFace' : 'sitSide')}
          </button>
        ))}
      </div>
      {!small && <span class="note">{t(sit === 'face' ? 'sitFaceNote' : 'sitSideNote')}</span>}
    </div>
  );
}

let pending: DuoSetup | null = null;

export function DuoSetupSheet() {
  const [setup, setSetup] = useState<DuoSetup>(lastSetup);
  const set = (part: Partial<DuoSetup>) => setSetup((s) => ({ ...s, ...part }));
  const setName = (seat: Seat, name: string) => setSetup((s) => ({ ...s, names: seat === 0 ? [name, s.names[1]] : [s.names[0], name] }));
  const start = (e: Event) => {
    e.preventDefault();
    const ready: DuoSetup = { ...setup, names: setup.names.map((n) => n.trim()) as [string, string] };
    try { localStorage.setItem(SETUP_KEY, JSON.stringify(ready)); } catch { /* not kept */ }
    if (duoGame.value) { pending = ready; openSheet('replace-duo'); return; }
    startDuo(ready);
    // The game takes the sheet's place in the history, so back goes to the rooms.
    replace('#/duo');
  };
  return (
    <Sheet title={t('playTwo')}>
      <form class="duo-setup" onSubmit={start}>
        <div class="duo-names">
          {([0, 1] as const).map((seat) => (
            <div class="field" key={seat}>
              <label for={`duo-${seat}`}>{t(seat === 0 ? 'playsFirstLabel' : 'playsSecondLabel')}</label>
              <input id={`duo-${seat}`} class="input" type="text" maxLength={12} autocomplete="off" placeholder={t('playerN', { n: seat + 1 })}
                value={setup.names[seat]} onInput={(e) => setName(seat, e.currentTarget.value)} />
            </div>
          ))}
        </div>
        <div class="field">
          <span class="label">{t('modeLabel')}</span>
          <div class="choices two" role="radiogroup" aria-label={t('modeLabel')}>
            {(['classic', 'powerful'] as const).map((m) => (
              <button type="button" key={m} class="choice text" role="radio" aria-checked={setup.mode === m} onClick={() => set({ mode: m })}>
                {t(m === 'classic' ? 'modeClassic' : 'modePowerful')}
              </button>
            ))}
          </div>
        </div>
        {setup.mode === 'powerful' && (
          <div class="field">
            <span class="label">{t('powerPointsLabel')}</span>
            <div class="choices" role="radiogroup" aria-label={t('powerPointsLabel')}>
              {POINTS.map((n) => <button type="button" key={n} class="choice" role="radio" aria-checked={setup.points === n} onClick={() => set({ points: n })}>{n}</button>)}
            </div>
          </div>
        )}
        <SitChoice small sit={setup.sit} onPick={(sit) => set({ sit })} />
        <div class="field">
          <span class="label">{t('playTo')}</span>
          <div class="choices" role="radiogroup" aria-label={t('playTo')}>
            {TARGETS.map((n) => (
              <button type="button" key={n} class={'choice' + (n === 0 ? ' text' : '')} role="radio" aria-checked={setup.target === n} onClick={() => set({ target: n })}>
                {n === 0 ? t('oneRound') : n}
              </button>
            ))}
          </div>
        </div>
        <button type="submit" class="btn primary">{t(setup.mode === 'powerful' ? 'pickPowerups' : 'dealBots')}</button>
        <p class="note" style={{ textAlign: 'center' }}>{t('duoNote')}</p>
      </form>
    </Sheet>
  );
}

const bothNames = (g: DuoGame) => `${nameOf(g, 0)} & ${nameOf(g, 1)}`;

/** Deal on a new game while one is saved: one game at a time. */
export function ReplaceDuoSheet() {
  const g = duoGame.value;
  const replaceGame = () => {
    if (pending) startDuo(pending);
    pending = null;
    replace('#/duo');
  };
  return (
    <Sheet title={t('replaceAsk')}>
      {g && <p class="muted">{t('duoReplaceInfo', { names: bothNames(g) })}</p>}
      <button type="button" class="btn primary" onClick={replaceGame}>{t('replaceConfirm')}</button>
      <button type="button" class="btn ghost" onClick={closeSheet}>{t('cancel')}</button>
    </Sheet>
  );
}

/** The saved game, as a card in the rooms list. */
export function DuoCard() {
  const g = duoGame.value;
  if (!g) return null;
  const [a, b] = totals(g);
  return (
    <button type="button" class="room-card" onClick={() => go('#/duo')}>
      <span class="info">
        <span class="name">{bothNames(g)}</span>
        <span class="muted">{t('round')} {roundNumber(g)} · {a} : {b}</span>
      </span>
      <span class="pill">{!g.round ? t('powerups') : g.round.status === 'playing' ? t('playing') : t('roundOver')}</span>
    </button>
  );
}

export function PlayTwo() {
  return (
    <button type="button" class="btn" onClick={() => openSheet('duo')}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M9.5 6h5M9.5 9h5M9.5 15h5M9.5 18h5" />
      </svg>
      {t('playTwo')}
    </button>
  );
}

// ---- The game's screen ----

/** How long a finished rack stays on the table before the result shows. */
const RESULT_MS = 1300;
/** The move is seen first; then the turn passes and the table settles before a tap counts again. */
const SEEN_MS = 350;
const SETTLE_MS = 450;
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

export function Duo() {
  const g = duoGame.value;
  const wide = useWide();
  const playing = g?.round?.status === 'playing';
  const [over, setOver] = useState(!playing);
  useEffect(() => {
    if (playing) { setOver(false); return; }
    const id = setTimeout(() => setOver(true), RESULT_MS);
    return () => clearTimeout(id);
  }, [playing]);
  if (!g) {
    return (
      <main class="screen center">
        <p class="muted">{t('duoNote')}</p>
        <PlayTwo />
        <button type="button" class="btn ghost" onClick={() => replace('#/')}>{t('backToRooms')}</button>
        {sheet.value === 'duo' && <DuoSetupSheet />}
      </main>
    );
  }
  const face = g.setup.sit === 'face';
  const cls = `duo ${wide ? 'wide' : 'narrow'} ${face ? 'face' : 'side'}`;
  return (
    <>
      {!g.round || (over && !playing) ? <Result key={g.rounds.length} g={g} cls={cls} /> : <Table g={g} round={g.round} cls={cls} />}
      <DuoSheets g={g} />
    </>
  );
}

function Header({ g }: { g: DuoGame }) {
  return (
    <header class="bar">
      <button type="button" class="icon-btn" aria-label={t('back')} onClick={() => go('#/')}><Icon name="back" /></button>
      <div class="title">
        <h1>{bothNames(g)}</h1>
        <span class="small">{t('onThisDevice')} · {targetText(g.setup.target)} · {t('round')} {roundNumber(g)}</span>
      </div>
      <MenuButton />
    </header>
  );
}

function MenuButton() {
  return <button type="button" class="icon-btn duo-menu" aria-label={t('gameMenu')} onClick={() => openSheet('duo-menu')}><Icon name="more" /></button>;
}

/** What the table shows instead of the latest state while cards fly (so nothing lands before its card). */
interface Hold { slots?: number[]; hideDrawn?: boolean; pileTop?: number | null; /** The deck's top card is on its way (Peek). */ deckNext?: boolean; /** Numbers glide to a new order. */ glide?: boolean }

function Table({ g, round, cls }: { g: DuoGame; round: Round; cls: string }) {
  const power = !!round.powers;
  const face = g.setup.sit === 'face';
  // The side the table is turned to: it follows the turn a moment later, so the move is seen first.
  const [seat, setSeat] = useState<Seat>(seatOf(round.turn ?? round.winner));
  const [locked, setLocked] = useState(false);
  const lock = useRef(false);
  const [hold, setHold] = useState<Hold>({});
  const [selected, setSelected] = useState<number | null>(null);
  // The powerup in use: the rows tapped for it and, for From the discards, the card (how far under the top one).
  const [mode, setMode] = useState<DuoPower | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [card, setCard] = useState<number | null>(null);
  const enter = (k: DuoPower | null) => { setMode(k); setPicks([]); setCard(null); setSelected(null); };
  const fan = useRef<HTMLDivElement>(null);
  const [just, setJust] = useState<[number | null, number | null]>([null, null]);
  const deck = useRef<HTMLButtonElement>(null);
  const pile = useRef<HTMLSpanElement>(null);
  const drawnSpot = useRef<HTMLSpanElement>(null);
  const racks = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)] as const;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const uid = SEATS[seat];
  const playing = round.status === 'playing';
  const won = !playing;
  const free = playing && !locked && round.turn === uid;
  const top = round.discards[0] ?? null;
  const drawn = round.drawn;
  const canDraw = free && !mode && drawn === null && (round.deck.length > 0 || round.discards.length > 1);

  // Where a number sits in a rack row on screen; a rack turned to the far side is mirrored.
  const slotSpot = (slot: number, v: number, rack = round.racks[uid]!) => {
    const tile = racks[seat].current?.querySelector(`[data-slot="${slot}"] .tile`)?.getBoundingClientRect();
    if (!tile) return null;
    const x = (tile.width - 46) * placeOf(rack.map((c, i) => (i === slot ? v : c)), slot, DECK, power) + 23;
    return { x: face && seat === 1 ? tile.right - x : tile.left + x, y: tile.top + tile.height / 2, scale: 0.45 };
  };

  const run = async (move: Move, flights: (FlightSpec | null)[], h: Hold, landed: () => void) => {
    if (lock.current) return;
    lock.current = true;
    setLocked(true);
    enter(null);
    setHold(h);
    const f = fly(flights);
    await f.landed;
    const ok = duoMove(round.move_no, move);
    f.remove();
    if (!alive.current) return;
    if (h.glide) { await wait(reducedMotion() ? 0 : 460); if (!alive.current) return; }
    setHold({});
    if (ok) landed();
    const now = duoGame.value?.round;
    if (ok && now?.status === 'playing' && now.turn !== round.turn) {
      await wait(SEEN_MS);
      if (!alive.current) return;
      setSeat(seatOf(now.turn));
      await wait(reducedMotion() ? 150 : SETTLE_MS);
      if (!alive.current) return;
    }
    lock.current = false;
    setLocked(false);
  };
  const draw = () => {
    if (!canDraw) return;
    const from = spotOf(deck.current), to = spotOf(drawnSpot.current);
    // The deck's next card (an empty deck gives the oldest discard, as in the rules).
    const value = round.deck[0] ?? round.discards.at(-1)!;
    void run({ type: 'draw' }, [from && to && { from, to, look: 'new', flip: !peek, value, ms: 520 }], { deckNext: true }, feedback.draw);
  };
  const discard = () => {
    if (!free || drawn === null) return;
    const from = spotOf(drawnSpot.current), to = spotOf(pile.current);
    void run({ type: 'discard' }, [from && to && { from, to, look: 'new', value: drawn, ms: 320 }], { hideDrawn: true }, feedback.place);
  };
  const swap = (slot: number) => {
    if (!free) return;
    if (mode === 'shift') { setPicks(picks.includes(slot) ? picks.filter((p) => p !== slot) : picks.length > 1 ? [slot] : [...picks, slot]); return; }
    if (mode === 'pile') { setPicks([slot]); return; }
    if (mode || (drawn === null && top === null)) return;
    if (prefs.value.tapTwice && selected !== slot) { setSelected(slot); return; }
    const fromDrawn = drawn !== null;
    const incoming = fromDrawn ? drawn : top!;
    const outgoing = round.racks[uid]![slot]!;
    const from = spotOf(fromDrawn ? drawnSpot.current : pile.current), into = slotSpot(slot, incoming);
    const out = slotSpot(slot, outgoing), to = spotOf(pile.current);
    void run({ type: 'swap', source: fromDrawn ? 'drawn' : 'discard', slot }, [
      from && into && { from, to: into, look: fromDrawn ? 'new' : 'face', value: incoming, ms: 560 },
      out && to && { from: out, to, look: 'face', value: outgoing, ms: 560 },
    ], { slots: [slot], ...(fromDrawn ? { hideDrawn: true } : { pileTop: round.discards[1] ?? null }) }, () => placed(slot));
  };
  const placed = (slot: number | null) => { setJust((j) => (seat === 0 ? [slot, j[1]] : [j[0], slot])); feedback.place(); };

  // ---- Powerups: tap the icon, tap the rows, then the button ----
  const peek = power && peekOn(round) && playing;
  const bag = round.powers?.[uid] ?? {};
  const usable = (s: Seat) => (k: DuoPower) => s === seat && free && (k === 'second' ? drawn !== null && !round.redrawn && round.deck.length > 0
    : k !== 'last' && drawn === null && (k === 'shuffle' ? !round.moved![uid] : k === 'redeal' ? !round.moved![uid] && round.deck.length >= RACK_SIZE : k !== 'pile' || round.discards.length > 1));
  const mine = round.racks[uid]!;
  const use: Partial<Record<DuoPower, { hint: string; button: string | null; go: () => void }>> = !mode ? {} : {
    shuffle: { hint: t('confirmShuffleLead'), button: t('pws_shuffle'), go: () => void run({ type: 'shuffle' }, [], { glide: true }, () => placed(null)) },
    redeal: { hint: t('pw_redealText'), button: t('pws_redeal'), go: () => void run({ type: 'redeal' }, [], { glide: true }, () => placed(null)) },
    second: { hint: t('duoAgainNote', { n: drawn === null ? '' : cardName(drawn) }), button: t('duoAgain'), go: () => {
      const from = spotOf(drawnSpot.current), to = spotOf(pile.current), deckAt = spotOf(deck.current), next = round.deck[0]!;
      void run({ type: 'redraw' }, [from && to && { from, to, look: 'new', value: drawn, ms: 520 }, deckAt && from && { from: deckAt, to: from, look: 'new', flip: !peek, value: next, ms: 520 }],
        { hideDrawn: true, deckNext: true }, feedback.draw);
    } },
    shift: { hint: t('duoShift'), button: picks.length === 2 ? t('shiftSwap', { a: cardName(mine[picks[0]!]!), b: cardName(mine[picks[1]!]!) }) : null, go: () => {
      const [a, b] = picks as [number, number], next = [...mine];
      [next[a], next[b]] = [next[b]!, next[a]!];
      const A = slotSpot(a, mine[a]!, mine), B = slotSpot(b, mine[b]!, mine), toB = slotSpot(b, mine[a]!, next), toA = slotSpot(a, mine[b]!, next);
      void run({ type: 'shift', slot: a, slot2: b }, [A && toB && { from: A, to: toB, look: 'face', value: mine[a]!, ms: 560 }, B && toA && { from: B, to: toA, look: 'face', value: mine[b]!, ms: 560 }],
        { slots: [a, b] }, () => placed(null));
    } },
    pile: { hint: t('duoPile'), button: card !== null && picks.length === 1 ? t('duoPileFor', { a: cardName(round.discards[card]!), b: cardName(mine[picks[0]!]!) }) : null, go: () => {
      const slot = picks[0]!, value = round.discards[card!]!, out = mine[slot]!;
      const from = spotOf(fan.current?.children[card! - 1]), into = slotSpot(slot, value), outAt = slotSpot(slot, out), to = spotOf(pile.current);
      void run({ type: 'pile', index: card!, slot }, [from && into && { from, to: into, look: 'face', value, ms: 560 }, outAt && to && { from: outAt, to, look: 'face', value: out, ms: 560 }],
        { slots: [slot] }, () => placed(slot));
    } },
  };
  const act = mode ? use[mode]! : null;
  // Last chances: someone is in order and the player on turn may still beat them, or play on for more.
  const order = power && playing ? inOrder(round) : [];
  const late = order.length > 0;
  // Who would win if nobody played on: the one to beat, or the player on turn themself.
  const leader = late ? bestInOrder(round, order) : null;
  const rival = leader === uid ? null : leader;
  const inOrderWith = (p: string) => powerScore(round.racks[p]!, 2, true).total;
  const giveUp = () => void run({ type: 'give_up' }, [], {}, feedback.place);
  const now = (s: Seat) => powerScore(round.racks[SEATS[s]]!, 2, won ? round.winner === SEATS[s] : leader === SEATS[s]).total;

  const pileTop = hold.pileTop !== undefined ? hold.pileTop : top;
  const showDrawn = drawn !== null && !hold.hideDrawn;
  const all = totals(g);
  const deckTop = peek ? round.deck[hold.deckNext && locked ? 1 : 0] ?? null : null;
  const hint = won || locked ? '' : act ? (act.button && mode !== 'shuffle' && mode !== 'redeal' && mode !== 'second' ? '' : act.hint)
    : late && drawn === null && selected === null ? (rival ? t('duoBeat', { name: nameOf(g, seatOf(rival)), n: inOrderWith(rival) }) : t('duoKeep', { n: inOrderWith(uid) })) : selected !== null ? t('hintConfirm') : drawn !== null ? t('duoPlace', { n: cardName(drawn) })
    : top !== null ? t('duoDraw', { n: cardName(top) }) : t('hintStartEmpty');
  const side = (s: Seat) => {
    const on = s === seat;
    const cards = round.racks[SEATS[s]]!;
    const picking = mode === 'shift' || mode === 'pile';
    const chips = power && <Chips bag={round.powers![SEATS[s]]!} usable={usable(s)} mode={on ? mode : null} onUse={(k) => enter(mode === k ? null : k)} />;
    return (
      <section class={`duo-side s${s}` + (on ? ' on' : '')} aria-label={nameOf(g, s)}>
        <div class="duo-name">
          <b>{nameOf(g, s)}</b>{power ? <span class="now" aria-label={t('nowChip', { n: now(s) })}>+{now(s)}</span> : <span class="order">{t('inOrder', { n: runLength(cards) })}</span>}
          {chips}
          <span class="total">{all[s] - (won ? roundScores(round)[SEATS[s]]! : 0)}</span>
        </div>
        <div class="duo-rack" ref={racks[s]}>
          <Rack cards={cards} deckSize={DECK} powerful={power} half={power && won && round.winner !== SEATS[s]} just={just[s]} selected={!on ? null : picking ? picks : selected} hidden={on ? hold.slots ?? null : null}
            onSlot={on && free && (picking || !mode) && (drawn !== null || top !== null) ? swap : undefined} />
        </div>
      </section>
    );
  };
  const under = (n: number, look: 'back' | 'face') => Array.from({ length: Math.max(0, Math.min(2, n)) }, (_, k) => {
    const off = (2 - Math.min(2, n) + k) * 3;
    return <span key={k} class={'pc under ' + look} style={{ left: `${off}px`, top: `${off}px` }} aria-hidden="true" />;
  });
  return (
    <main class={cls + (won ? ' won' : '') + (power ? ' power' : '') + (mode ? ' using' : '') + (hold.glide ? ' glide' : '')}>
      {!face && <Header g={g} />}
      {side(0)}
      <div class="duo-mid">
        <div class={'duo-cards' + (mode === 'pile' ? ' fanned' : '')}>
          <div class="stack deck-stack">
            {under(round.deck.length > 14 ? 2 : round.deck.length > 1 ? 1 : 0, 'back')}
            <button type="button" ref={deck} class={(deckTop !== null ? `pc face peeked top${isJoker(deckTop) ? ' joker' : ''}` : 'pc back top') + (canDraw ? ' can' : '') + (round.deck.length === 0 ? ' gone' : '')} disabled={!canDraw}
              aria-label={t('deckCards', { n: round.deck.length }) + (deckTop !== null ? `, ${t('peekTop', { n: cardName(deckTop) })}` : '') + (canDraw ? `, ${t('draw')}` : '')} onClick={draw}>
              {deckTop !== null ? <><CardMarks value={deckTop} /><span class="peek-eye" aria-hidden="true"><Icon name="eye" /></span></>
                : <><RMark /><i class="left" aria-hidden="true">{round.deck.length}</i><i class="left far" aria-hidden="true">{round.deck.length}</i></>}
            </button>
          </div>
          <div class="stack pile-stack">
            {under(round.discards.length > 4 ? 2 : round.discards.length > 1 ? 1 : 0, 'face')}
            <span ref={pile} class="spot top">{pileTop !== null ? <CardFace value={pileTop} label={`${t('discard')} ${cardName(pileTop)}`} /> : <span class="pc empty" />}</span>
            <span ref={drawnSpot} class="spot drawn">{showDrawn && <CardFace value={drawn} look="new" label={t('drawnCard', { n: cardName(drawn) })} />}</span>
          </div>
          {mode === 'pile' && (
            <div class="duo-fan" ref={fan}>
              {round.discards.slice(1, 1 + PILE_REACH).map((v, i) => (
                <button type="button" key={v} class={'pc face' + (isJoker(v) ? ' joker' : '')} aria-pressed={card === i + 1} aria-label={String(cardName(v))} onClick={() => setCard(i + 1)}><CardMarks value={v} /></button>
              ))}
            </div>
          )}
        </div>
        <div class={'duo-hint' + (face && seat === 1 ? ' far' : '') + (drawn === null && !locked && (mode ? mode !== 'pile' : late) ? ' roomy' : '')}>
          {(drawn === null || locked) && !act && <b class={late ? 'late' : undefined}>{won ? t('rackComplete') : late ? t('pw_last') : face ? t('yourTurn') : t('turnOf', { name: nameOf(g, seat) })}</b>}
          <span aria-live="polite">{hint}</span>
          {act?.button && <button type="button" class="btn primary" onClick={act.go}>{act.button}</button>}
          {!act && drawn !== null && !locked && <button type="button" class="btn" onClick={discard}>{t('discardIt')}</button>}
          {!act && late && drawn === null && !locked && <button type="button" class="btn" onClick={giveUp}>{t(rival ? 'giveUp' : 'stopHere')}</button>}
        </div>
        {mode && <button type="button" class={'icon-btn duo-cancel' + (face && seat === 1 ? ' far' : '')} aria-label={t('cancel')} onClick={() => enter(null)}><Icon name="close" /></button>}
        {face && <MenuButton />}
      </div>
      {side(1)}
      <Flights />
    </main>
  );
}

/** The round's result, turned to each player; the next round is dealt when both are ready. In Powerful each half also
 *  holds that player's powerups for the next round, and before the first round (no round yet) only those. */
function Result({ g, cls }: { g: DuoGame; cls: string }) {
  const [ready, setReady] = useState<[boolean, boolean]>([false, false]);
  const [shop, setShop] = useState<[boolean, boolean]>([false, false]);
  const round = g.round, power = isPowerful(g);
  const all = totals(g);
  const scores = round && roundScores(round);
  const winner = !round || round.winner === null ? null : seatOf(round.winner);
  const match = g.matchWinner === null ? null : seatOf(g.matchWinner);
  const names: [string, string] = [nameOf(g, 0), nameOf(g, 1)];
  const alone = power ? peekAlone(g) : null;
  useEffect(() => { if (round) feedback.win(); }, []);
  useEffect(() => {
    if (!ready[0] || !ready[1]) return;
    const id = setTimeout(dealDuo, 450);
    return () => clearTimeout(id);
  }, [ready]);
  const flip = (v: [boolean, boolean], s: Seat, to = !v[s]): [boolean, boolean] => (s === 0 ? [to, v[1]] : [v[0], to]);
  const half = (s: Seat) => {
    const other: Seat = s === 0 ? 1 : 0;
    const rows = [s, other] as const;
    const picking = !round || (power && shop[s]);
    const parts = round && !power ? scoreParts(round.racks[SEATS[s]]!, 2) : null;
    const points = round && power ? powerScore(round.racks[SEATS[s]]!, 2, winner === s) : null;
    return (
      <section class={`duo-half s${s}` + (winner === s && !picking ? ' winner' : '')} aria-label={names[s]}>
        {picking ? (
          <DuoShop g={g} seat={s} names={names} locked={ready[s]}
            onLess={(k) => { if (k === 'peek' && cartOf(g, other).peek) setReady((v) => flip(v, other, false)); }} />
        ) : (
          <>
            <div class="duo-title">
              <h1>{match !== null && <Icon name="trophy" />}{match !== null ? t('winsMatch', { name: names[match] }) : winner === s ? t('rackComplete') : t('winsRound', { name: names[winner ?? other], n: roundNumber(g) })}</h1>
            </div>
            <div class="duo-body">
              <Rack cards={round!.racks[SEATS[s]]!} deckSize={DECK} powerful={power} half={power && winner !== s} small signs={false} />
              <div class="duo-points">
                <span class="big">+{scores![SEATS[s]]}</span>
                {parts && <span class="line"><span>{t('inOrder', { n: parts.ordered })}</span><b>{parts.ordered * 5}</b></span>}
                {parts && parts.chain > 0 && <span class="line"><span>{t('chainBonus', { n: parts.longest })}</span><b>{parts.chain}</b></span>}
                {points && <span class="line"><span>{t('inOrder', { n: points.ordered })}</span><b>{points.orderPoints}</b></span>}
                {points?.chains.map((n, i) => <span class="line" key={i}><span>{t(points.won ? 'pChainFull' : 'pChainHalf', { n })}</span><b>{chainPoints(n) / (points.won ? 1 : 2)}</b></span>)}
                {points?.won && <span class="line"><span>{t('pWin', { n: 2 })}</span><b>{points.bonus}</b></span>}
                <div class="duo-totals">
                  {rows.map((r) => <span key={r} class={'line' + (r === s ? ' me' : '')}><span>{names[r]}</span><b>{all[r]}</b></span>)}
                  <span class="small">{targetText(g.setup.target)}</span>
                </div>
              </div>
            </div>
          </>
        )}
        <div class="duo-foot">
          {round && power && (
            <button type="button" class="btn" onClick={() => setShop((v) => flip(v, s))}>
              {picking ? t('myResult') : <>{t('powerups')}<span class="price"><Bolt />{pointsLeft(g, s)}</span></>}
            </button>
          )}
          <button type="button" class={'btn' + (ready[s] || alone === s ? '' : ' primary')} aria-pressed={ready[s]} disabled={(ready[0] && ready[1]) || alone === s}
            onClick={() => setReady((v) => flip(v, s))}>
            {alone === s ? t('duoPeekMissing', { name: names[other] }) : ready[s] ? t('duoWaiting', { name: names[other] })
              : !round ? t('duoReadyDeal') : match !== null ? t('duoReadyMatch') : t('duoReady', { n: roundNumber(g) + 1 })}
          </button>
        </div>
      </section>
    );
  };
  return (
    <main class={cls + ' result-screen' + (power ? ' power' : '')}>
      {half(0)}
      <div class="duo-mid"><MenuButton /></div>
      {half(1)}
    </main>
  );
}

function DuoSheets({ g }: { g: DuoGame }) {
  if (sheet.value !== 'duo-menu' && sheet.value !== 'end-duo') return null;
  // Face to face, the sheet opens toward the player whose turn it is.
  const far = g.setup.sit === 'face' && g.round?.turn === SEATS[1];
  const [a, b] = totals(g);
  return (
    <div class={'duo-sheets' + (far ? ' far' : '')}>
      {sheet.value === 'duo-menu' ? (
        <Sheet title={t('gameMenu')}>
          <div class="duo-menu-scores">
            <span class="line"><span>{nameOf(g, 0)}</span><b>{a}</b></span>
            <span class="line"><span>{nameOf(g, 1)}</span><b>{b}</b></span>
            <span class="small">{targetText(g.setup.target)} · {t('round')} {roundNumber(g)}</span>
          </div>
          <SitChoice sit={g.setup.sit} onPick={setSit} />
          <button type="button" class="btn" onClick={() => replace('#/')}>{t('backToRooms')}</button>
          <button type="button" class="btn danger" onClick={() => openSheet('end-duo')}>{t('endGame')}</button>
        </Sheet>
      ) : (
        <Sheet title={t('endGameAsk')}>
          <p class="muted">{t('endGameInfo')}</p>
          <button type="button" class="btn danger" onClick={() => { replace('#/'); endDuo(); }}>{t('endGame')}</button>
          <button type="button" class="btn ghost" onClick={closeSheet}>{t('cancel')}</button>
        </Sheet>
      )}
    </div>
  );
}
