import { signal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { RMark, Star } from './common';

/** A point on screen (the centre of a card) and how the card looks there. */
export interface Spot { x: number; y: number; scale?: number; rotate?: number }
export interface FlightSpec {
  from: Spot;
  to: Spot;
  /** back: face down; face: an open card; new: a card just drawn (white, cyan outline). */
  look: 'back' | 'face' | 'new';
  value?: number | null;
  /** Turns over on the way: true from face down to open, 'down' from open to face down. */
  flip?: boolean | 'down';
  ms?: number;
}
interface Flight extends FlightSpec { id: number; landed: () => void }

const flights = signal<Flight[]>([]);
let nextId = 1;

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The centre of an element, as a spot; null when it is not on screen. */
export function spotOf(el: Element | null | undefined, scale?: number): Spot | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, scale } : null;
}

/** Sends cards flying. Each stays where it lands until remove(), so a slow server answer shows no gap. */
export function fly(specs: (FlightSpec | null)[]): { landed: Promise<void>; remove: () => void } {
  // A hidden page draws no frames, so its animations would never end: no flights there.
  const list = typeof document !== 'undefined' && document.hidden ? [] : specs.filter((s): s is FlightSpec => s !== null);
  const ids: number[] = [];
  const landed = Promise.all(list.map((spec) => new Promise<void>((resolve) => {
    const id = nextId++;
    ids.push(id);
    flights.value = [...flights.value, { ...spec, id, landed: resolve }];
  }))).then(() => undefined);
  return { landed, remove: () => { flights.value = flights.value.filter((f) => !ids.includes(f.id)); } };
}

export function Flights() {
  return <div class="flights" aria-hidden="true">{flights.value.map((f) => <Flyer key={f.id} f={f} />)}</div>;
}

function Flyer({ f }: { f: Flight }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ms = reducedMotion() ? 1 : f.ms ?? 520;
    const move = outer.current!.animate([
      { transform: `translate(${f.from.x - f.to.x}px, ${f.from.y - f.to.y}px) rotate(${f.from.rotate ?? 0}deg) scale(${f.from.scale ?? 1})` },
      { transform: `translate(0, 0) rotate(${f.to.rotate ?? 0}deg) scale(${f.to.scale ?? 1})` },
    ], { duration: ms, easing: 'cubic-bezier(.3, .75, .25, 1)', fill: 'forwards' });
    if (f.flip) {
      const turn = [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }];
      inner.current!.animate(f.flip === 'down' ? turn.reverse() : turn, { duration: ms, easing: 'ease-in-out', fill: 'forwards' });
    }
    move.onfinish = () => f.landed();
    move.oncancel = () => f.landed();
    // Lands anyway if the animation stalls (the page went to the background mid-flight).
    const id = setTimeout(() => f.landed(), ms + 400);
    return () => clearTimeout(id);
  }, []);
  return (
    <div ref={outer} class="flyer" style={{ left: `${f.to.x}px`, top: `${f.to.y}px` }}>
      <div ref={inner} class="flip" style={f.look === 'back' && !f.flip ? { transform: 'rotateY(180deg)' } : undefined}>
        <span class={'pc front ' + (f.look === 'new' ? 'new' : 'face') + (f.value && f.value > 100 ? ' joker' : '')}><CardMarks value={f.value ?? null} /></span>
        <span class="pc back rear"><RMark /></span>
      </div>
    </div>
  );
}

/** An open card: the number in the top left corner (still readable under a card lying on it) and small at the bottom right. */
export function CardFace({ value, look = 'face', label, class: cls = '' }: { value: number; look?: 'face' | 'new'; label?: string; class?: string }) {
  return <span class={`pc ${look} ${cls}` + (value > 100 ? ' joker' : '')} role="img" aria-label={label ?? String(value)}><CardMarks value={value} /></span>;
}

/** The corners of an open card: its number, or the Joker's star (Powerful mode) with a large star in the middle. */
export function CardMarks({ value }: { value: number | null }) {
  if (value !== null && value > 100) return <><b><Star /></b><Star class="mid" /><small><Star /></small></>;
  // 6 and 9: underlined on a table read from two sides (.duo).
  const cls = value === 6 || value === 9 ? 'six-nine' : undefined;
  return <><b class={cls}>{value ?? ''}</b><small class={cls}>{value ?? ''}</small></>;
}

export function CardBack({ label, class: cls = '' }: { label?: string; class?: string }) {
  return <span class={`pc back ${cls}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}><RMark /></span>;
}
