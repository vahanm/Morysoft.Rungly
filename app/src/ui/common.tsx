import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { errorText, t, type Key } from '../core/messages';
import { ONLINE } from '../core/native';
import { closeSheet } from '../core/router';

/** The way out of a game: the rooms list, or the first screen of the build without rooms. */
export const BACK_HOME: Key = ONLINE ? 'backToRooms' : 'backHome';

const paths = {
  back: 'M15 18l-6-6 6-6',
  next: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  chevron: 'M6 9l6 6 6-6',
  enter: 'M10 17l5-5-5-5M15 12H3M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  share: 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13',
  deck: 'M5 7h14M5 12h14M5 17h14',
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  alert: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16.5v.5',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  more: 'M12 6v.01M12 12v.01M12 18v.01',
  exit: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17v.01',
  offline: 'M2 8.5a15 15 0 0 1 4.5-2.8M10 5.1A15 15 0 0 1 22 8.5M5 12a10 10 0 0 1 3.5-2M15 10.5a10 10 0 0 1 4 1.5M8.5 15.5a5 5 0 0 1 7 0M12 19v.01M3 3l18 18',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2',
  install: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 7v7M9 11l3 3 3-3',
  update: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  spin: 'M12 3a9 9 0 1 0 9 9',
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 0 0 4 0',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  second: 'M8 4h9a2 2 0 0 1 2 2v12M5 8h9a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z',
  shuffle: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  redeal: 'M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5',
  shift: 'M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4',
  pile: 'M4 7h12a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM8 3h11a2 2 0 0 1 2 2v11M10 11v6M7 14l3 3 3-3',
  take: 'M4 9h13l-4-4M20 15H7l4 4',
  last: 'M6 3h12M6 21h12M7 3c0 5 10 7 10 12v6M17 3c0 5-10 7-10 12v6',
  look: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7M22 21a7 7 0 0 0-4-6.3',
  minus: 'M5 12h14',
  bellOff: 'M8.5 4.2A6 6 0 0 1 18 9c0 3 .6 4.9 1.3 6M6.1 7.6A6 6 0 0 0 6 9c0 6-2.5 7.5-2.5 7.5h13M10 20a2 2 0 0 0 4 0M3 3l18 18',
};
export type IconName = keyof typeof paths;

export function Icon({ name, class: cls }: { name: IconName; class?: string }) {
  return (
    <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

/** A bottom sheet. A powerup's sheet passes its icon (and price), shown in a tile before the title as in the shop. */
/** onClose: a sheet over another sheet (not a history entry) closes itself only, Escape included. */
export function Sheet({ title, icon, price, class: cls, onClose, children }: { title: string; icon?: IconName; price?: number; class?: string; onClose?: () => void; children: ComponentChildren }) {
  const close = onClose ?? closeSheet;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (onClose) e.stopPropagation(); close(); };
    addEventListener('keydown', key, { capture: !!onClose });
    return () => removeEventListener('keydown', key, { capture: !!onClose });
  }, []);
  return (
    <div class="scrim" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section class={'sheet' + (cls ? ` ${cls}` : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div class="grip" aria-hidden="true" />
        <div class="head">
          {icon && <span class="power-tile" aria-hidden="true"><Icon name={icon} /></span>}
          <h1>{title}{price !== undefined && <span class="price"><Bolt />{price}</span>}</h1>
          <button type="button" class="icon-btn" aria-label={t('close')} onClick={close}><Icon name="close" /></button>
        </div>
        {children}
      </section>
    </div>
  );
}

/** The Joker's star (Powerful mode): filled, in the text colour. */
export function Star({ class: cls }: { class?: string }) {
  return (
    <svg class={'star' + (cls ? ` ${cls}` : '')} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2.5l2.6 6.3 6.8.5-5.2 4.4 1.6 6.6L12 16.8 6.2 20.3l1.6-6.6L2.6 9.3l6.8-.5z" />
    </svg>
  );
}

/** A power point: the lightning bolt on every price in the shop (Powerful mode). */
export function Bolt() {
  return <svg class="bolt" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 2L4 14h7l-1.5 8L20 10h-7z" /></svg>;
}

export function ErrorBox({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return <div class="error" role="alert"><Icon name="alert" /><span>{errorText(reason)}</span></div>;
}

export function Avatar({ name, emoji }: { name: string | null; emoji?: string | null }) {
  return <span class="avatar" aria-hidden="true">{emoji || (name ?? '?').slice(0, 1).toUpperCase()}</span>;
}
/** The card back's mark: the R of the app icon (same shapes as public/icon.svg), cut into rows, gold line on its upright.
 *  `cut` is the colour behind it, so the rows read as gaps. Size and tilt come from CSS. */
export function RMark({ fill = '#3d2fb0', cut = '#d9d4ff' }: { fill?: string; cut?: string }) {
  return (
    <svg viewBox="164 158 186 200" aria-hidden="true">
      <path fill-rule="evenodd" fill={fill} d="M181 164H272A58 58 0 0 1 272 280H181ZM229 206H268A16 16 0 0 1 268 238H229Z" />
      <rect x="181" y="270" width="48" height="82" fill={fill} /><path fill={fill} d="M244 270H296L344 352H292Z" />
      {[194, 232, 270, 308].map((y) => <rect key={y} x="181" y={y} width="170" height="9" fill={cut} />)}
      <rect x="170" y="164" width="11" height="188" fill="#e0a632" />
    </svg>
  );
}