// Powerful mode (Gameplay canvas, "Powerful mode" and "a dialog for every powerup"): the shop before a round, the
// powerup bar under the rack, and a sheet for every powerup, which asks before it is used. The server checks every use
// (rules.php); these only ask. The sheets named ...View only take what they show, so two players on one device use the
// same ones (Duo.tsx).
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../core/api';
import { errorText, t, type Key } from '../core/messages';
import { act, busy, cart, hand, notice, play, table } from '../core/room';
import { closeSheet, openSheet, type Sheet as SheetName } from '../core/router';
import { PILE_REACH, POWER_BUDGET, POWER_LIMITS, POWERS, ROUND_POWERS, type PowerKey } from '../core/rules';
import type { Powers, RoundView, TableView } from '../core/types';
import { Bolt, Icon, Sheet, type IconName } from './common';
import { CardBack, CardFace } from './Flights';
import { PowerDemo } from './PowerDemo';
import { Rack } from './Rack';

/** A powerup move confirmed in its sheet; the table plays it (with its flights) and clears it. */
export type PowerMove =
  | { type: 'shift'; slot: number; slot2: number }
  | { type: 'pile'; index: number; slot: number }
  | { type: 'take'; target: string; slot: number; slot2: number };
export const powerMove = signal<PowerMove | null>(null);

export const ICONS: Record<PowerKey, IconName> = {
  peek: 'eye', second: 'second', shuffle: 'shuffle', redeal: 'redeal', shift: 'shift', pile: 'pile', take: 'take', look: 'look', last: 'last',
};
export const GROUPS: [Key, string, PowerKey[]][] = [
  ['shopAllRound', 'round', ['peek', 'second']],
  ['shopBeforeFirst', 'once', ['shuffle', 'redeal']],
  ['shopOnce', 'once', ['shift', 'pile', 'take', 'look', 'last']],
];
const empty = (): Powers => ({ peek: 0, second: 0, shuffle: 0, redeal: 0, shift: 0, pile: 0, take: 0, look: 0, last: 0 });
export const cost = (c: Partial<Powers>) => (Object.keys(POWERS) as PowerKey[]).reduce((n, k) => n + (c[k] ?? 0) * POWERS[k], 0);
export const isPowerful = (tbl: TableView | null) => tbl?.room.mode === 'powerful';
export const name = (k: PowerKey) => t(`pw_${k}` as Key);
/** A room's power points each round, and whether a powerup is on there (Look is off by itself when racks show). */
export const roomPoints = (tbl: TableView) => tbl.room.power_points ?? POWER_BUDGET;
export const roomOn = (tbl: TableView, k: PowerKey) => !(tbl.room.powers_off ?? []).includes(k) && !(k === 'look' && tbl.room.settings.show_racks);
/** When a powerup works, for the shop's info sheet and the New room list. */
export const whenKey = (k: PowerKey): Key => (k === 'look' ? 'whenLook' : k === 'last' ? 'whenLast' : ROUND_POWERS.includes(k) ? 'shopAllRound'
  : k === 'shuffle' || k === 'redeal' ? 'shopBeforeFirst' : 'whenTurn');

/** The shop button for the lobby and the round's result: opens the shop, shows the points left. */
export function ShopButton({ tbl }: { tbl: TableView }) {
  const left = roomPoints(tbl) - cost(cart.value ?? {});
  return (
    <button type="button" class="btn shop-btn" onClick={() => openSheet('shop')}>
      <Icon name="take" />{t('powerups')}<span class="price"><Bolt />{left}</span>
    </button>
  );
}

export function ShopSheet({ tbl }: { tbl: TableView }) {
  const picks = cart.value ?? empty();
  const [error, setError] = useState<string | null>(null);
  const budget = roomPoints(tbl);
  const left = budget - cost(picks);
  const noLook = !!tbl.room.settings.show_racks;
  const off = tbl.room.powers_off ?? [];
  const save = (next: Powers) => {
    const before = cart.value;
    cart.value = next;
    setError(null);
    api.cart(tbl.room.code, next).then((r) => { cart.value = r.cart; }, (e: { reason?: string }) => { cart.value = before; setError(e.reason ?? 'generic'); });
  };
  const change = (k: PowerKey, n: number) => save({ ...picks, [k]: Math.max(0, n) });
  const [info, setInfo] = useState<PowerKey | null>(null);
  return (
    <>
    <Sheet title={t('shopTitle')}>
      <p class="muted" style={{ margin: 0 }}><Bolt />{t('shopLead')}</p>
      <div class="meter" role="img" aria-label={t('pointsLeft', { n: left })}>
        {budget <= 20 && <span class="dots" aria-hidden="true">{Array.from({ length: budget }, (_, i) => <span key={i} class={i < left ? 'on' : ''} />)}</span>}
        <span class="price big"><Bolt />{left}</span><span class="small">{t('leftOf', { n: budget })}</span>
      </div>
      {GROUPS.map(([title, kind, all]) => [title, kind, all.filter((k) => !off.includes(k))] as const).filter(([, , keys]) => keys.length > 0).map(([title, kind, keys]) => (
        <div key={title} class="shop-group">
          <h2 class={kind}>{t(title)}</h2>
          <ul>
            {keys.map((k) => {
              const n = picks[k] ?? 0, price = POWERS[k], can = price <= left && n < POWER_LIMITS[k] && !(k === 'look' && noLook);
              const toggle = ROUND_POWERS.includes(k);
              return (
                <li key={k} class={'power-row' + (n > 0 ? ' on' : '') + (n > 0 || can ? '' : ' dim')}>
                  <button type="button" class="icon" aria-label={t('howWorks', { name: name(k) })} onClick={() => setInfo(k)}>
                    <Icon name={ICONS[k]} /><span class="info" aria-hidden="true">i</span>
                  </button>
                  <span class="text">
                    <span class="name">{name(k)}<span class="price"><Bolt />{price}</span></span>
                    <span class="what">{k === 'look' && noLook ? t('pw_lookNo') : t(`pw_${k}Text` as Key)}</span>
                  </span>
                  {toggle
                    ? <button type="button" class="tick" aria-pressed={n > 0} disabled={!n && !can} aria-label={name(k)} onClick={() => change(k, n ? 0 : 1)}>
                        <span>{n > 0 && <Icon name="tick" />}</span>
                      </button>
                    : <span class="stepper">
                        <button type="button" disabled={!n} aria-label={t('oneLess', { name: name(k) })} onClick={() => change(k, n - 1)}><span><Icon name="minus" /></span></button>
                        <b aria-live="polite">{n}</b>
                        <button type="button" class="more" disabled={!can} aria-label={t('oneMore', { name: name(k), n: price })} onClick={() => change(k, n + 1)}><span><Icon name="plus" /></span></button>
                      </span>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {off.length > 0 && <p class="note" style={{ margin: 0 }}>{t('shopOff', { names: off.map(name).join(', ') })}</p>}
      {error && <p class="note" role="alert" style={{ color: 'var(--coral)' }}>{errorText(error)}</p>}
      <p class="small" style={{ textAlign: 'center', margin: 0 }}>{t('shopKept')}</p>
      <div style={{ display: 'flex', gap: '10px' }}>
        <button type="button" class="btn ghost" style={{ flex: 1 }} onClick={() => save(empty())}>{t('clear')}</button>
        <button type="button" class="btn primary" style={{ flex: 2 }} onClick={closeSheet}>{t('ready')}</button>
      </div>
    </Sheet>
    {info && <InfoSheet power={info} onClose={() => setInfo(null)} />}
    </>
  );
}

/** How a powerup works (the info badge on its icon in the shop): when it works, its animation, how to use it. */
function InfoSheet({ power, onClose }: { power: PowerKey; onClose: () => void }) {
  const when: Key = whenKey(power);
  return (
    <Sheet title={name(power)} icon={ICONS[power]} price={POWERS[power]} class="power-info" onClose={onClose}>
      <p class="when">{t(when)}</p>
      <PowerDemo power={power} label={t(`pw_${power}Text` as Key)} />
      <p style={{ margin: 0, lineHeight: 1.45 }}>{t(`info_${power}` as Key)}</p>
      {!ROUND_POWERS.includes(power) && <p class="note" style={{ margin: 0 }}>{t('infoMore')}</p>}
      <button type="button" class="btn primary" onClick={onClose}>{t('gotIt')}</button>
    </Sheet>
  );
}

/** Under the rack in a Powerful round: what I bought for this round, each a button that opens its sheet while it can
 *  be used now. Look stays after it is used, to open again until my turn ends. */
export function PowerBar({ round, drawn, myTurn }: { round: RoundView; drawn: number | null; myTurn: boolean }) {
  const my = hand.value;
  const powers = my?.powers;
  if (!my || !powers) return null;
  const looked = !!powers.looked && myTurn;
  const keys = (Object.keys(POWERS) as PowerKey[]).filter((k) => (powers[k] ?? 0) > 0 || (k === 'look' && looked));
  if (!keys.length) return null;
  const free = myTurn && drawn === null && !busy.value;
  const usable: Record<PowerKey, boolean> = {
    peek: false,
    second: myTurn && drawn !== null && !my.redrawn && round.deck_count > 0 && !busy.value,
    shuffle: free && !my.moved,
    redeal: free && !my.moved && round.deck_count >= 10,
    shift: free,
    pile: free && pileCards(round).length > 1,
    take: free && !round.last_chances,
    last: false,
    look: myTurn && !busy.value && round.status === 'playing',
  };
  const SHEETS: Record<PowerKey, SheetName | null> = {
    peek: null, second: 'p-second', shuffle: 'p-shuffle', redeal: 'p-redeal', shift: 'p-shift', pile: 'pile', take: 'take', look: 'look', last: null,
  };
  const use = (k: PowerKey) => { const sh = SHEETS[k]; if (usable[k] && sh) openSheet(sh); };
  return (
    <div class="power-bar" aria-label={t('powerupsThisRound')}>
      {keys.map((k) => {
        // Icons only, so every powerup fits on one row (Gameplay canvas, "Whose turn · highest number"); the name and
        // state are in the label, and the count shows when it is more than one.
        const n = powers[k] ?? 0;
        if (k === 'peek') return <div key={k} class="power-chip on" role="img" aria-label={`${name(k)}, ${t('peekOn')}`} title={name(k)}><Icon name="eye" /></div>;
        if (k === 'last') return (
          <div key={k} class="power-chip on" role="img" aria-label={`${name(k)}, ×${n}`} title={name(k)}>
            <Icon name="last" />{n > 1 && <b class="count" aria-hidden="true">{n}</b>}
          </div>
        );
        const again = k === 'look' && looked;
        const state = k === 'second' ? t('secondOn') : again ? t('lookAgainChip') : `×${n}`;
        return (
          <button key={k} type="button" class={'power-chip' + (usable[k] ? ' can' : '') + (again ? ' on' : '')} disabled={!usable[k]}
            aria-label={`${name(k)}, ${state}`} title={name(k)} onClick={() => use(k)}>
            <Icon name={ICONS[k]} />
            {n > 1 && !again && <b class="count" aria-hidden="true">{n}</b>}
          </button>
        );
      })}
    </div>
  );
}

/** The discard pile as far as I may see it: the room's pile, or the top cards my hand carries for From the discards. */
const pileCards = (round: RoundView) => round.discards ?? hand.value?.discards ?? [];
const left = (k: PowerKey) => hand.value?.powers?.[k] ?? 0;

/** A powerup sheet's foot: a note, a banner offering another powerup, then Cancel and the button that uses it. */
function Foot({ note, offer, ok, ready = true, cancel = t('cancel'), onOk }: { note?: string; offer?: ComponentChildren; ok?: string; ready?: boolean; cancel?: string; onOk?: () => void }) {
  return (
    <>
      {note && <p class="note" style={{ margin: 0 }}>{note}</p>}
      {offer}
      <div style={{ display: 'flex', gap: '10px' }}>
        <button type="button" class="btn ghost" style={{ flex: 1 }} onClick={closeSheet}>{cancel}</button>
        {ok !== undefined && <button type="button" class="btn primary" style={{ flex: 2 }} disabled={!ready || busy.value} onClick={onOk}>{ok}</button>}
      </div>
    </>
  );
}

/** A banner offering a powerup I still hold (Look from Take a card, Take a card from Look). */
function Offer({ icon, text, button, onGo }: { icon: IconName; text: string; button: string; onGo: () => void }) {
  return (
    <div class="power-offer">
      <Icon name={icon} />
      <span>{text}</span>
      <button type="button" class="btn small primary" onClick={onGo}>{button}</button>
    </div>
  );
}

const usesOne = (k: PowerKey, n: number) => t('usesOne', { n, name: name(k) });

/** Shuffle my rack, Redeal my rack and Second draw: one confirm sheet, my rack (or the drawn card) as it is now. */
export function ConfirmSheet({ kind, round, code, drawn }: { kind: 'shuffle' | 'redeal' | 'second'; round: RoundView; code: string; drawn: number | null }) {
  const my = hand.value;
  if (!my) return null;
  const go = () => { closeSheet(); void act(() => play.move(code, round.move_no, { type: kind === 'second' ? 'redraw' : kind })); };
  return <ConfirmView kind={kind} cards={my.cards} deckSize={round.deck_size} held={left(kind)} drawn={drawn} onOk={go} />;
}

export function ConfirmView({ kind, cards, deckSize, held, drawn, onOk }: { kind: 'shuffle' | 'redeal' | 'second'; cards: number[]; deckSize: number; held: number; drawn: number | null; onOk: () => void }) {
  const title = kind === 'second' ? t('confirmSecond', { n: drawn !== null && drawn > 100 ? t('joker') : drawn ?? '' }) : t(kind === 'shuffle' ? 'confirmShuffle' : 'confirmRedeal');
  return (
    <Sheet title={title} icon={ICONS[kind]} price={POWERS[kind]} class="power-sheet">
      <p class="muted" style={{ margin: 0 }}>{t(kind === 'shuffle' ? 'confirmShuffleLead' : kind === 'redeal' ? 'confirmRedealLead' : 'confirmSecondLead')}</p>
      {kind === 'second' && drawn !== null
        ? <div class="drawn-show"><CardFace value={drawn} look="new" /></div>
        : <Rack cards={cards} deckSize={deckSize} powerful />}
      <Foot note={kind === 'second' ? t('secondNote') : `${usesOne(kind, held)} ${t('beforeFirst')}`} ok={name(kind)} onOk={onOk} />
    </Sheet>
  );
}

/** Give up my last chances (or Stop here, when my rack is in order): every chance I have left ends, and my turn. */
export function GiveUpSheet({ round, code, me }: { round: RoundView; code: string; me: string }) {
  const my = hand.value;
  if (!my) return null;
  const left = my.powers?.last ?? 0;
  const mine = round.players[me]?.in_order !== undefined;
  const best = bestInOrder(round, me);
  const go = () => { closeSheet(); void act(() => play.move(code, round.move_no, { type: 'give_up' })); };
  return <GiveUpView mine={mine} left={left} best={best} onOk={go} />;
}

export function GiveUpView({ mine, left, best, onOk }: { mine: boolean; left: number; best: { name: string; score: number } | null; onOk: () => void }) {
  return (
    <Sheet title={t(mine ? 'stopAsk' : 'giveUpAsk')} icon="last" class="power-sheet">
      <p style={{ margin: 0, lineHeight: 1.45 }}>
        {t(mine ? 'stopLead' : 'giveUpLead', { n: left })}{' '}
        {!mine && best && t('giveUpBest', { name: best.name, n: best.score })}
      </p>
      <div style={{ display: 'flex', gap: '10px' }}>
        <button type="button" class="btn ghost" style={{ flex: 1 }} onClick={closeSheet}>{t('keepPlaying')}</button>
        <button type="button" class={'btn ' + (mine ? 'primary' : 'danger')} style={{ flex: 1.4 }} disabled={busy.value} onClick={onOk}>{t(mine ? 'stopHere' : 'giveUp')}</button>
      </div>
    </Sheet>
  );
}

/** The best rack in order other than mine during the last chances: who, and their score as the winner's. */
export function bestInOrder(round: RoundView, me: string): { uid: string; name: string; score: number } | null {
  let best: { uid: string; name: string; score: number } | null = null;
  for (const [uid, p] of Object.entries(round.players)) {
    if (uid === me || p.in_order === undefined || p.if_won === undefined) continue;
    if (!best || p.if_won > best.score) best = { uid, name: table.value?.seats.find((s) => s.uid === uid)?.name ?? '', score: p.if_won };
  }
  return best;
}

/** Shift: tap rows to select them (a second tap unselects, a third row starts again from it), then swap. */
export function ShiftSheet({ round }: { round: RoundView }) {
  const my = hand.value;
  if (!my) return null;
  return <ShiftView cards={my.cards} deckSize={round.deck_size} held={left('shift')} onOk={(slot, slot2) => { closeSheet(); powerMove.value = { type: 'shift', slot, slot2 }; }} />;
}

export function ShiftView({ cards, deckSize, held, onOk }: { cards: number[]; deckSize: number; held: number; onOk: (slot: number, slot2: number) => void }) {
  const [rows, setRows] = useState<number[]>([]);
  const tap = (slot: number) => setRows((r) => (r.includes(slot) ? r.filter((x) => x !== slot) : r.length >= 2 ? [slot] : [...r, slot]));
  const shown = (i: number) => { const c = cards[i]!; return c > 100 ? t('joker') : String(c); };
  return (
    <Sheet title={name('shift')} icon="shift" price={POWERS.shift} class="power-sheet">
      <p class="muted" style={{ margin: 0 }}>{t('shiftLead')}</p>
      <Rack cards={cards} deckSize={deckSize} powerful selected={rows} onSlot={tap} />
      <Foot note={`${usesOne('shift', held)} ${t('yourTurnEnds')}`} ready={rows.length === 2}
        ok={rows.length === 2 ? t('shiftSwap', { a: shown(rows[0]!), b: shown(rows[1]!) }) : name('shift')} onOk={() => onOk(rows[0]!, rows[1]!)} />
    </Sheet>
  );
}

/** From the discards: one of the PILE_REACH cards under the top one (the top card shows dimmed: it is free anyway),
 *  then the row of my rack it goes to. */
export function PileSheet({ round }: { round: RoundView }) {
  const my = hand.value;
  if (!my) return null;
  return <PileView cards={my.cards} deckSize={round.deck_size} pile={pileCards(round)} onOk={(index, slot) => { closeSheet(); powerMove.value = { type: 'pile', index, slot }; }} />;
}

export function PileView({ cards, deckSize, pile, onOk }: { cards: number[]; deckSize: number; /** Top first. */ pile: number[]; onOk: (index: number, slot: number) => void }) {
  const [index, setIndex] = useState<number | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const nth: Key[] = ['pile2', 'pile3', 'pile4'];
  const num = (c: number) => (c > 100 ? t('joker') : String(c));
  return (
    <Sheet title={name('pile')} icon="pile" price={POWERS.pile} class="power-sheet">
      <p class="muted" style={{ margin: 0 }}>{t('pileLead', { n: PILE_REACH })}</p>
      <ol class="pile-pick" aria-label={t('pileTopFirst')}>
        {pile[0] !== undefined && (
          <li class="free"><CardFace value={pile[0]} label={t('pileTopFree', { n: num(pile[0]) })} /><span>{t('pileTop')}</span></li>
        )}
        <li class="split" aria-hidden="true" />
        {pile.slice(1, PILE_REACH + 1).map((card, k) => (
          <li key={k + 1} class={index === k + 1 ? 'on' : ''}>
            <button type="button" class="pick" aria-pressed={index === k + 1} onClick={() => setIndex(k + 1)}>
              <CardFace value={card} label={`${num(card)}, ${t(nth[k]!)}`} />
            </button>
            <span>{t(nth[k]!)}</span>
          </li>
        ))}
      </ol>
      <Rack cards={cards} deckSize={deckSize} powerful selected={slot} onSlot={setSlot} />
      <Foot note={slot !== null ? t('pileGoes', { n: num(cards[slot]!) }) : t('yourTurnEnds')} ready={index !== null && slot !== null}
        ok={index !== null && slot !== null ? t('pilePut', { n: num(pile[index]!), slot: slot + 1 }) : name('pile')} onOk={() => onOk(index!, slot!)} />
    </Sheet>
  );
}

/** The other racks seen with Look this turn (asked again from the server, free until my turn ends). */
const looked = signal<{ round: number; move: number; racks: Record<string, number[]> } | null>(null);
/** The player Look and Take a card open on, so one can hand over to the other on the same rack. */
const target = signal<string | null>(null);

async function fetchLook(code: string, round: RoundView): Promise<boolean> {
  try {
    const r = await api.look(code);
    if (hand.value) hand.value = { ...hand.value, powers: r.powers };
    looked.value = { round: round.number, move: round.move_no, racks: r.racks };
    return true;
  } catch (e) {
    notice.value = (e as { reason?: string }).reason ?? 'generic';
    closeSheet();
    return false;
  }
}

/** Racks seen this turn: the room's (when it shows racks) or Look's. Fetched again when Look was used this turn. */
function useSeen(tbl: TableView, round: RoundView): Record<string, number[]> | null {
  const powers = hand.value?.powers;
  const fresh = looked.value?.round === round.number && looked.value.move === round.move_no ? looked.value.racks : null;
  useEffect(() => { if (powers?.looked && !fresh) void fetchLook(tbl.room.code, round); }, [powers?.looked, round.move_no]);
  return fresh;
}

function PlayerTabs({ others, value, onPick }: { others: { uid: string; name: string }[]; value: string; onPick: (uid: string) => void }) {
  return (
    <div class="choices" role="tablist" style={{ gridTemplateColumns: `repeat(${Math.max(1, others.length)}, minmax(0, 1fr))` }}>
      {others.map((s) => (
        <button key={s.uid} type="button" role="tab" class="choice text" aria-selected={value === s.uid} aria-checked={value === s.uid} onClick={() => onPick(s.uid)}>{s.name}</button>
      ))}
    </div>
  );
}

/** Look: my turn only. The first time it asks (Look is used up when the racks show); then one player's rack at a
 *  time, again for free until my turn ends. Offers Take a card on the same player while I hold one. */
export function LookSheet({ tbl, round, me, drawn }: { tbl: TableView; round: RoundView; me: string; drawn: number | null }) {
  const powers = hand.value?.powers;
  const others = tbl.seats.filter((s) => s.uid !== me && round.players[s.uid]);
  const [who, setWho] = useState(target.value && others.some((s) => s.uid === target.value) ? target.value : others[0]?.uid ?? '');
  const seen = useSeen(tbl, round);
  const rack = seen?.[who];
  const whoName = others.find((s) => s.uid === who)?.name ?? '';
  if (!powers?.looked) {
    return (
      <Sheet title={name('look')} icon="look" price={POWERS.look} class="power-sheet">
        <p class="muted" style={{ margin: 0 }}>{t('lookAsk')}</p>
        <Foot note={usesOne('look', left('look'))} ok={t('lookNow')} onOk={() => void fetchLook(tbl.room.code, round)} />
      </Sheet>
    );
  }
  const canTake = (powers.take ?? 0) > 0 && drawn === null;
  return (
    <Sheet title={name('look')} icon="look" price={POWERS.look} class="power-sheet">
      <p class="muted" style={{ margin: 0 }}>{t('lookLead', { name: whoName })}</p>
      <PlayerTabs others={others} value={who} onPick={setWho} />
      {rack ? <Rack cards={rack} deckSize={round.deck_size} powerful /> : <p class="muted">{t('loading')}</p>}
      <Foot cancel={t('close')}
        offer={canTake && <Offer icon="take" text={t('offerTake', { name: whoName })} button={name('take')} onGo={() => { target.value = who; openSheet('take'); }} />} />
    </Sheet>
  );
}

/** Take a card: another player's rack beside mine; pick their row and mine, then trade. Their numbers show when the
 *  room shows racks or I looked this turn; while I hold an unused Look, a banner offers it first. */
export function TakeSheet({ tbl, round, me }: { tbl: TableView; round: RoundView; me: string }) {
  const my = hand.value;
  const others = tbl.seats.filter((s) => s.uid !== me && round.players[s.uid]);
  const [who, setWho] = useState(target.value && others.some((s) => s.uid === target.value) ? target.value : others[0]?.uid ?? '');
  const [theirs, setTheirs] = useState<number | null>(null);
  const [mine, setMine] = useState<number | null>(null);
  const looks = useSeen(tbl, round);
  if (!my) return null;
  const seen = round.players[who]?.rack ?? looks?.[who];
  const whoName = others.find((s) => s.uid === who)?.name ?? '';
  const num = (c: number) => (c > 100 ? t('joker') : String(c));
  const canLook = (my.powers?.look ?? 0) > 0 && !my.powers?.looked && !round.players[who]?.rack;
  const ready = theirs !== null && mine !== null;
  const ok = !ready ? t('pickBoth') : seen ? t('takeFor', { n: num(seen[theirs]!), m: num(my.cards[mine]!) }) : t('takeRowFor', { slot: theirs + 1, m: num(my.cards[mine]!) });
  const go = () => { closeSheet(); powerMove.value = { type: 'take', target: who, slot: mine!, slot2: theirs! }; };
  return (
    <Sheet title={name('take')} icon="take" price={POWERS.take} class="power-sheet">
      <p class="muted" style={{ margin: 0 }}>{seen ? (looks ? t('takeLeadLooked', { name: whoName }) : t('takeLeadSeen')) : t('takeLeadBlind', { name: whoName })}</p>
      <PlayerTabs others={others} value={who} onPick={(uid) => { setWho(uid); setTheirs(null); }} />
      <div class="two-racks">
        <div>
          <span class="small">{t('theirRack', { name: whoName })}</span>
          {seen
            ? <Rack cards={seen} deckSize={round.deck_size} small signs={false} powerful selected={theirs} onSlot={setTheirs} />
            : <ol class="take-rows">
                {Array.from({ length: 10 }, (_, i) => (
                  <li key={i}>
                    <button type="button" class={'take-row' + (theirs === i ? ' on' : '')} aria-pressed={theirs === i}
                      aria-label={t('theirSlotHidden', { slot: i + 1 })} onClick={() => setTheirs(i)}><CardBack class="mini" /></button>
                  </li>
                ))}
              </ol>}
        </div>
        <div>
          <span class="small">{t('yours')}</span>
          <Rack cards={my.cards} deckSize={round.deck_size} small signs={false} powerful selected={mine} onSlot={setMine} />
        </div>
      </div>
      <Foot note={mine !== null ? t('takeGets', { name: whoName, n: num(my.cards[mine]!) }) : t('yourTurnEnds')}
        offer={canLook && <Offer icon="look" text={t('offerLook')} button={t('lookFirst')} onGo={() => { target.value = who; openSheet('look'); }} />}
        ready={ready} ok={ok} onOk={go} />
    </Sheet>
  );
}
