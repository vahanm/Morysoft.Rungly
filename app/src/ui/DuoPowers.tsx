// Powerful for two on this device (Gameplay canvas, "Powerful for two on this device"): the powerups in a player's
// name bar and each player's half of the shop. Each one opens the same sheet as in the rooms (Powers.tsx, Duo.tsx).
import { useState } from 'preact/hooks';
import { buy, cartOf, DUO_POWERS, DUO_PRICES, pointsLeft, type DuoGame, type DuoPower, type Seat } from '../core/duo';
import { t, type Key } from '../core/messages';
import { feedback } from '../core/prefs';
import { POWER_LIMITS, type PowerBag } from '../core/rules';
import { Bolt, Icon } from './common';
import { ICONS, name, whenKey } from './Powers';

const short = (k: DuoPower) => t(`pws_${k}` as Key);

/** What a player holds this round. Peek isn't here: the eye on the deck shows it. */
export function Chips({ bag, usable, onUse }: { bag: PowerBag; usable: (k: DuoPower) => boolean; onUse: (k: DuoPower) => void }) {
  return (
    <span class="duo-chips">
      {DUO_POWERS.filter((k) => k !== 'peek' && (bag[k] ?? 0) > 0).map((k) => {
        const n = bag[k]!, can = usable(k);
        return (
          <button type="button" key={k} class={'duo-chip' + (can ? ' can' : '')} disabled={!can}
            aria-label={`${name(k)}, ×${n}`} title={name(k)} onClick={() => onUse(k)}>
            <span><Icon name={ICONS[k]} />{n > 1 && <b class="count" aria-hidden="true">{n}</b>}</span>
          </button>
        );
      })}
    </span>
  );
}

/** One player's powerups for the next round. Peek works for both or not at all, so its tile says where the other is. */
export function DuoShop({ g, seat, names, locked, onLess }: { g: DuoGame; seat: Seat; names: [string, string]; locked: boolean; onLess: (k: DuoPower) => void }) {
  const cart = cartOf(g, seat), other = names[seat === 0 ? 1 : 0], theirs = !!cartOf(g, seat === 0 ? 1 : 0).peek;
  const left = pointsLeft(g, seat);
  const [at, setAt] = useState<DuoPower>('peek');
  const count = (k: DuoPower) => cart[k] ?? 0;
  const can = (k: DuoPower) => !locked && DUO_PRICES[k] <= left && count(k) < POWER_LIMITS[k];
  const add = (k: DuoPower) => { if (can(k) && buy(seat, k, 1)) feedback.place(); };
  const less = (k: DuoPower) => { if (!locked && buy(seat, k, -1)) onLess(k); };
  // A powerup there is only one of (Peek, Second draw) goes on and off with a tap. Of the others a tap buys the first
  // one or picks the tile, and a tap on the picked tile buys one more.
  const tap = (k: DuoPower) => {
    const again = at === k, n = count(k);
    setAt(k);
    if (n && POWER_LIMITS[k] === 1) less(k);
    else if (again || !n) add(k);
  };
  return (
    <>
      <div class="duo-title shop">
        <h1>{t('duoPick', { name: names[seat] })}</h1>
        <span class="price big" role="img" aria-label={t('pointsLeft', { n: left })}><Bolt />{left}</span>
      </div>
      <div class="duo-tiles">
        {DUO_POWERS.map((k) => {
          const n = count(k), alone = k === 'peek' && n > 0 !== theirs;
          const peek = k !== 'peek' ? null : n && theirs ? t('duoPeekOn') : n ? t('duoPeekNeeds', { name: other }) : theirs ? t('duoPeekWants', { name: other }) : t('duoPeekBoth');
          return (
            <button type="button" key={k} class={'duo-tile' + (peek ? ' wide' : '') + (n ? ' has' : '') + (alone ? ' alone' : '') + (at === k ? ' at' : '') + (n || can(k) ? '' : ' dim')}
              aria-pressed={n > 0} aria-label={`${name(k)}, ${t('oneMore', { name: name(k), n: DUO_PRICES[k] })}, ×${n}${peek ? `, ${peek}` : ''}`}
              onClick={() => tap(k)}>
              <Icon name={ICONS[k]} />
              <span class="what">{short(k)}</span>
              <span class="cost"><Bolt />{DUO_PRICES[k]}{peek && <i class={n && theirs ? 'ok' : alone ? 'wait' : ''}>{peek}</i>}</span>
              {n > 0 && <b class="count" aria-hidden="true">{n}</b>}
            </button>
          );
        })}
      </div>
      <div class="duo-about">
        <span aria-live="polite">
          <b>{name(at)}.</b> {at === 'peek' ? t('duoPeekText') : t(`pw_${at}Text` as Key) + '.'}{at !== 'peek' && at !== 'last' && <i> {t(whenKey(at))}.</i>}
        </span>
        <button type="button" disabled={locked || !count(at)} aria-label={t('oneLess', { name: name(at) })} onClick={() => less(at)}><Icon name="minus" /></button>
        <button type="button" disabled={!can(at)} aria-label={t('oneMore', { name: name(at), n: DUO_PRICES[at] })} onClick={() => add(at)}><Icon name="plus" /></button>
      </div>
    </>
  );
}
