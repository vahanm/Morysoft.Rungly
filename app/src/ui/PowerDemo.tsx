// How each powerup works: a short looping animation per powerup, for its info sheet in the shop (Gameplay canvas,
// "how each powerup works (animations)"). Pure CSS keyframes (index.css, "Powerup demos"); still for reduced motion.
import type { JSX } from 'preact';
import { t } from '../core/messages';
import type { PowerKey } from '../core/rules';
import { Icon } from './common';

type Style = JSX.CSSProperties & Record<`--${string}`, string>;
const loop = (name: string) => `demo-${name} 4.5s ease-in-out infinite`;

function Card({ x, y, n, kind = 'f', style }: { x: number; y: number; n?: number | string; kind?: 'f' | 'b' | 'new' | 'peek'; style?: Style }) {
  return (
    <span class={`d-card ${kind}`} style={{ left: `${x}px`, top: `${y}px`, ...style }}>
      {kind === 'b' ? <i>R</i> : <b>{n}</b>}
    </span>
  );
}
const Row = ({ x, y, w, style }: { x: number; y: number; w: number; style?: Style }) =>
  <span class="d-row" style={{ left: `${x}px`, top: `${y}px`, width: `${w}px`, ...style }} />;
const Num = ({ x, y, n, gold, style }: { x: number; y: number; n: number | string; gold?: boolean; style?: Style }) =>
  <span class={'d-num' + (gold ? ' gold' : '')} style={{ left: `${x}px`, top: `${y}px`, ...style }}>{n}</span>;
const Label = ({ x, y, text }: { x: number; y: number; text: string }) =>
  <span class="d-label" style={{ left: `${x}px`, top: `${y}px` }}>{text}</span>;
/** A number's place along a row (1 far left, 50 far right), as on the rack. */
const at = (v: number, x0 = 30, w = 190) => Math.round(x0 + ((v - 1) / 49) * (w - 24));

function Peek() {
  return <>
    <Card x={44} y={34} kind="b" /><Card x={47} y={37} kind="b" />
    <Card x={50} y={40} kind="b" style={{ animation: loop('pk-back') }} />
    <Card x={50} y={40} n={34} kind="peek" style={{ animation: loop('pk-face') }} />
    <span class="d-eye" style={{ animation: loop('fade-in') }}><Icon name="eye" /></span>
    <Label x={38} y={90} text={t('deck')} />
    <Card x={130} y={40} n={9} /><Label x={127} y={90} text={t('discard')} />
  </>;
}

function Second() {
  return <>
    <Card x={30} y={40} kind="b" /><span class="d-slot" style={{ left: '110px', top: '40px' }} /><Card x={190} y={40} n={9} />
    <Card x={30} y={40} n={41} kind="new" style={{ animation: loop('sd-a') }} />
    <Card x={30} y={40} n={12} kind="new" style={{ animation: loop('sd-b') }} />
    <Label x={30} y={90} text={t('deck')} /><Label x={108} y={90} text={t('demoDrawn')} /><Label x={185} y={90} text={t('discard')} />
  </>;
}

function Rack4({ nums, dys, taps }: { nums: number[]; dys: (number | null)[]; taps?: boolean }) {
  const tops = [10, 36, 62, 88];
  return <>
    {tops.map((y, i) => <Row key={`r${i}`} x={30} y={y} w={190} style={taps && (i === 1 || i === 3) ? { animation: loop(i === 1 ? 'tap1' : 'tap2') } : undefined} />)}
    {nums.map((n, i) => (
      <Num key={`n${i}`} x={at(n)} y={tops[i]!} n={n}
        style={dys[i] === null ? undefined : { '--dy': `${dys[i]}px`, animation: loop(taps ? 'arc' : 'mv') }} />
    ))}
  </>;
}

function Redeal() {
  const tops = [14, 46, 78];
  const x = (n: number) => Math.round(70 + ((n - 1) / 49) * 136);
  return <>
    <Card x={20} y={40} kind="b" />
    {tops.map((y) => <Row key={y} x={70} y={y} w={160} />)}
    {[31, 8, 22].map((n, i) => <Num key={`o${n}`} x={x(n)} y={tops[i]!} n={n} style={{ '--dx': `${20 - x(n)}px`, '--dy': `${44 - tops[i]!}px`, opacity: 0, animation: loop('rd-out') }} />)}
    {[37, 26, 14].map((n, i) => <Num key={`n${n}`} x={x(n)} y={tops[i]!} n={n} style={{ '--dx': `${20 - x(n)}px`, '--dy': `${44 - tops[i]!}px`, animation: loop('rd-in') }} />)}
    <Label x={20} y={90} text={t('deck')} />
  </>;
}

function Pile() {
  // The top card is free anyway: it stays dimmed. The 3 under it fan out; one turns gold and goes into a row, and
  // that row's card goes on top of the pile.
  const rx = 165, rw = 75;
  const px = (n: number) => rx + Math.round(((n - 1) / 49) * (rw - 24));
  return <>
    {[22, 48, 74].map((y) => <Row key={y} x={rx} y={y} w={rw} />)}
    <Num x={px(40)} y={22} n={40} /><Num x={px(10)} y={74} n={10} />
    <Num x={px(35)} y={48} n={35} style={{ '--tx': `${15 - px(35)}px`, '--ty': '-4px', opacity: 0, animation: loop('back-out') }} />
    <Card x={15} y={44} n={9} style={{ '--dx': '74px', animation: loop('fan') }} />
    <Card x={15} y={44} n={33} style={{ '--dx': '40px', animation: loop('fan') }} />
    <Card x={15} y={44} n={17} style={{ '--dx': '108px', '--tx': `${px(17) - 12}px`, '--ty': '-12px', animation: loop('pick') }} />
    <Card x={15} y={44} n={41} style={{ opacity: 0.4 }} />
    <Label x={8} y={92} text={t('pileTop')} />
    <Label x={60} y={92} text={`${t('pile2')} · ${t('pile3')} · ${t('pile4')}`} />
    <Label x={180} y={100} text={t('yours')} />
  </>;
}

function Take() {
  return <>
    <Label x={40} y={2} text={t('you')} /><Label x={170} y={2} text="B" />
    {[22, 48, 74].flatMap((y) => [<Row key={`a${y}`} x={15} y={y} w={95} />, <Row key={`b${y}`} x={140} y={y} w={95} />])}
    <Num x={20} y={22} n={44} /><Num x={80} y={74} n={3} />
    <Num x={55} y={48} n={8} style={{ '--dx': '130px', '--dy': '0px', animation: loop('mv') }} />
    <Num x={180} y={48} n={23} gold style={{ '--dx': '-130px', '--dy': '0px', animation: loop('mv') }} />
    <Num x={180} y={22} n="?" style={{ color: '#6b6984' }} /><Num x={180} y={74} n="?" style={{ color: '#6b6984' }} />
  </>;
}

function Look() {
  return <>
    <span class="d-tab" style={{ left: '80px', animation: loop('tab-a') }}>A</span>
    <span class="d-tab" style={{ left: '130px', animation: loop('tab-b') }}>B</span>
    {[26, 52, 78].map((y) => <Row key={y} x={40} y={y} w={170} />)}
    {[[44, 26], [27, 52], [12, 78]].map(([n, y]) => <Num key={`a${n}`} x={at(n!, 40, 170)} y={y!} n={n!} style={{ opacity: 0, animation: loop('lk-a') }} />)}
    {[[49, 26], [31, 52], [6, 78]].map(([n, y]) => <Num key={`b${n}`} x={at(n!, 40, 170)} y={y!} n={n!} style={{ opacity: 0, animation: loop('lk-b') }} />)}
    <Label x={40} y={106} text={t('demoLookAgain')} />
  </>;
}

function Last() {
  // Ann's rack is in order (green, ✓); Bo plays on: a card comes in, the order is complete, the rows turn green too.
  return <>
    <Label x={30} y={2} text="A ✓" />
    {[22, 48, 74].map((y) => <Row key={`a${y}`} x={15} y={y} w={95} style={{ background: 'var(--green-bg)' }} />)}
    <Num x={at(41, 15, 95)} y={22} n={41} /><Num x={at(23, 15, 95)} y={48} n={23} /><Num x={at(6, 15, 95)} y={74} n={6} />
    <span class="d-tab" style={{ left: '150px', top: '-1px', animation: loop('fade-in') }}>{t('demoLastWait')}</span>
    {[22, 48, 74].map((y) => <Row key={`b${y}`} x={140} y={y} w={95} style={{ animation: loop('ok') }} />)}
    <Num x={at(47, 140, 95)} y={22} n={47} /><Num x={at(3, 140, 95)} y={74} n={3} />
    <Num x={at(44, 140, 95)} y={48} n={44} style={{ animation: loop('lk-a') }} />
    <Num x={at(30, 140, 95)} y={48} n={30} gold style={{ opacity: 0, animation: loop('lk-b') }} />
  </>;
}

const STAGES: Record<PowerKey, () => JSX.Element> = {
  peek: Peek,
  second: Second,
  shuffle: () => <Rack4 nums={[40, 27, 18, 5]} dys={[52, 52, -52, -52]} />,
  redeal: Redeal,
  shift: () => <Rack4 nums={[45, 12, 26, 30]} dys={[null, 52, null, -52]} taps />,
  pile: Pile,
  take: Take,
  look: Look,
  last: Last,
};

/** The powerup's animation in a 250 × 130 stage (scaled up a little in the sheet). */
export function PowerDemo({ power, label }: { power: PowerKey; label: string }) {
  const Stage = STAGES[power];
  return <div class="power-demo" role="img" aria-label={label}><div class="stage"><Stage /></div></div>;
}
