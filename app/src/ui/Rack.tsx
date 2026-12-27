import { along, chains, fit, runLength, valuesOf } from '../core/rack';
import { isJoker } from '../core/rules';
import { t } from '../core/messages';
import { Icon, Star } from './common';

interface Props {
  cards: number[];
  deckSize: number;
  small?: boolean;
  /** Slot index of the card just placed (cyan). */
  just?: number | null;
  /** When set, the rows are buttons. */
  onSlot?: (slot: number) => void;
  /** One row, or Shift's rows. */
  selected?: number | number[] | null;
  signs?: boolean;
  /** Slots whose numbers are hidden while cards fly to or from them. */
  hidden?: number | number[] | null;
  /** Powerful mode: Jokers count as Powerful scoring wants them. */
  powerful?: boolean;
  /** Powerful mode, a rack that did not win: its chains scored half (a dimmer gold edge). */
  half?: boolean;
}

/** The rack, lowest at the bottom: points on the left, the number along its row, one sign on the right. */
export function Rack({ cards, deckSize, small, just = null, onSlot, selected: sel = null, signs = true, hidden = null, powerful = false, half = false }: Props) {
  const isSel = (i: number) => (Array.isArray(sel) ? sel.includes(i) : sel === i);
  // A Joker shows as a star with the number it counts as (Powerful mode), and counts as that number everywhere.
  const values = valuesOf(cards, deckSize, powerful);
  // Points per row: 5 in Classic, a tenth of the deck in Powerful (rules: rowPoints).
  const step = powerful ? deckSize / 10 : 5;
  const run = runLength(values);
  const ch = chains(values);
  // Two next numbers side by side: the same line, in a plain colour (no bonus, no badge).
  const pairs = chains(values, 2);
  const width = small ? 30 : 46;
  return (
    <ol class={'rack' + (small ? ' small' : '') + (half ? ' half' : '')} aria-label="Rack, lowest at the bottom">
      {values.map((card, i) => {
        const joker = isJoker(cards[i]!);
        const c = ch[i];
        const line = c ?? pairs[i];
        const up = !!line && i < line[1];
        const down = !!line && i > line[0];
        const f = fit(card, i, deckSize);
        const state = c ? t('inChain', { n: c[1] - c[0] + 1 }) : f === 'ok' ? t('fitsHere') : f === 'up' ? t('tooBig') : t('tooSmall');
        // A Joker that fills no gap (outside the ordered part and every chain) scores nothing yet: it shows, dimmed,
        // the number that would fit between its neighbours as a hint, with no sign (2026-12-19).
        const free = joker && i >= run && !line;
        // No number fits between its neighbours (37, Joker, 38): an error instead of a number (2026-12-20).
        const fits = free ? fitting(cards, values, i, deckSize) : card;
        const stuck = free && fits === null;
        const shown = fits ?? card;
        const label = stuck ? t('rackRowJokerStuck', { slot: i + 1 }) : free ? t('rackRowJokerFree', { slot: i + 1, card: shown }) : joker ? t('rackRowJoker', { slot: i + 1, card, state }) : t('rackRow', { slot: i + 1, card, state });
        const at = stuck ? 0.5 : along(shown, deckSize);
        const cls = 'tile' + (line ? ' chain' : '') + (line && !c ? ' pair' : '') + (up ? ' join-up' : '') + (down ? ' join-down' : '')
          + (onSlot ? ' can' : '') + (isSel(i) ? ' selected' : '') + (joker ? ' joker' : '') + (stuck ? ' stuck' : '');
        const inner = (
          <>
            <span class="mark" style={{ visibility: hidden === i || (Array.isArray(hidden) && hidden.includes(i)) ? 'hidden' : undefined, left: `calc((100% - ${width}px) * ${at.toFixed(3)})` }}>
              <i />{stuck ? <b class="joker stuck"><Star class="alone" /></b> : free ? <b class="joker hint"><Star />{shown}</b> : joker ? <b class="joker"><Star />{card}</b> : <b class={card === 6 || card === 9 ? 'six-nine' : undefined}>{card}</b>}<i />
            </span>
            {up && <span class="bridge" aria-hidden="true" />}
          </>
        );
        return (
          <li key={i} data-slot={i} class={'slot' + (i < run ? ' earned' : '') + (just === i ? ' just' : '')}>
            <span class="pts" aria-hidden="true">{step * (i + 1)}</span>
            {onSlot
              ? <button type="button" class={cls} aria-label={label} aria-pressed={isSel(i)} onClick={() => onSlot(i)}>{inner}</button>
              : <div class={cls} role="img" aria-label={label}>{inner}</div>}
            {signs && (
              <span class="sign" aria-hidden="true">
                {stuck ? <Icon name="close" class="stuck" /> : free ? null : c ? (i === Math.floor((c[0] + c[1]) / 2) ? <span class="chain-n">×{c[1] - c[0] + 1}</span> : null)
                  : <Icon name={f === 'ok' ? 'tick' : f} class={f} />}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Where a row's number stands along it, 0 to 1, as the rack draws it (a card flies there). */
export function placeOf(cards: number[], slot: number, deckSize: number, powerful = false): number {
  const values = valuesOf(cards, deckSize, powerful);
  if (!isJoker(cards[slot]!) || slot < runLength(values) || chains(values, 2)[slot]) return along(values[slot]!, deckSize);
  const fits = fitting(cards, values, slot, deckSize);
  return fits === null ? 0.5 : along(fits, deckSize);
}

/** For a Joker that scores nothing yet: the number nearest its row's place in the deck that fits between its
 *  neighbours; null when they leave no gap (37, Joker, 38), as a Joker is a real number. Neighbours that are Jokers
 *  too don't limit it. */
function fitting(cards: number[], values: number[], i: number, deckSize: number): number | null {
  const top = Math.max(2, Math.min(4, Math.round((deckSize - 20) / 10))) * 10 + 20;
  const below = i > 0 && !isJoker(cards[i - 1]!) ? values[i - 1]! : 0;
  const above = i < values.length - 1 && !isJoker(cards[i + 1]!) ? values[i + 1]! : top + 1;
  const want = Math.min(top, Math.max(1, Math.round((top * (i + 0.5)) / values.length)));
  return below + 1 <= above - 1 ? Math.min(above - 1, Math.max(below + 1, want)) : null;
}
