// The app of the store build without online play (Interface canvas, "Store app without online play").
import { useEffect, useState } from 'preact/hooks';
import { t } from '../core/messages';
import { duoGame } from '../core/duo';
import { OFFLINE, offlineGame } from '../core/offline';
import { go, openSheet, route, sheet, type Sheet as SheetName } from '../core/router';
import { About } from '../ui/About';
import { BotMark, BotSetupSheet, OfflineCard, ReplaceBotsSheet } from '../ui/Bots';
import { Icon } from '../ui/common';
import { Doc } from '../ui/Doc';
import { Duo, DuoCard, DuoMark, DuoSetupSheet, ReplaceDuoSheet } from '../ui/Duo';
import { Room } from '../ui/Room';
import { Rules } from '../ui/Rules';
import { Settings } from '../ui/Settings';

const WIDE = '(min-width: 900px), (orientation: landscape) and (min-width: 640px)';
function useWide(): boolean {
  const [query] = useState(() => matchMedia(WIDE));
  const [wide, setWide] = useState(query.matches);
  useEffect(() => {
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return wide;
}

/** A game was set up on this device before: How to play is no longer offered on the first screen. */
function played(): boolean {
  try { return ['rungly.offline.setup', 'rungly.duo.setup'].some((k) => localStorage.getItem(k) !== null); } catch { return false; }
}

function Mode({ kind, primary }: { kind: 'bots' | 'duo'; primary: boolean }) {
  return (
    <button type="button" class={'mode-card' + (primary ? ' primary' : '')} onClick={() => openSheet(kind satisfies SheetName)}>
      <span class="mode-icon">{kind === 'bots' ? <BotMark size={26} /> : <DuoMark />}</span>
      <span class="two-line"><b>{t(kind === 'bots' ? 'playWithBots' : 'playTwo')}</b><span class="mode-sub">{t(kind === 'bots' ? 'homeBotsSub' : 'homeTwoSub')}</span></span>
      <Icon name="next" />
    </button>
  );
}

function Home() {
  const wide = useWide();
  const saved = !!(offlineGame.value || duoGame.value);
  const hero = (
    <div class="home-hero">
      <img src="./icon.svg" alt="" />
      <h1>{t('appName')}</h1>
      <p>{t('signInLead')}</p>
    </div>
  );
  const foot = <p class="home-foot">{t('homeNoInternet')}<br />{t('homeSaved')}</p>;
  const how = !saved && !played() && (
    <button type="button" class="home-how" onClick={() => go('#/rules')}><Icon name="help" />{t('homeHow')}</button>
  );
  const games = (
    <>
      {saved && <section class="list"><h2>{t('homeContinue')}</h2><OfflineCard /><DuoCard /></section>}
      <section class="list">
        {saved && <h2>{t('homeNew')}</h2>}
        <Mode kind="bots" primary={!saved} />
        <Mode kind="duo" primary={false} />
      </section>
    </>
  );
  return (
    <main class={'screen home' + (wide ? ' wide' : '')}>
      <header class="bar">
        <div class="title">{saved && !wide && <h1 class="home-name"><img src="./icon.svg" alt="" />{t('appName')}</h1>}</div>
        <button type="button" class="icon-btn" aria-label={t('howToPlay')} onClick={() => go('#/rules')}><Icon name="help" /></button>
        <button type="button" class="icon-btn" aria-label={t('settings')} onClick={() => go('#/settings')}><Icon name="gear" /></button>
      </header>
      {wide ? <div class="home-cols"><div class="home-side">{hero}{foot}</div><div class="home-games">{games}{how}</div></div>
        : saved ? <>{games}<span class="spacer" />{foot}</>
        : <><div class="home-middle">{hero}</div>{games}{how}{foot}</>}
      {sheet.value === 'bots' && <BotSetupSheet />}
      {sheet.value === 'replace-bots' && <ReplaceBotsSheet />}
      {sheet.value === 'duo' && <DuoSetupSheet />}
      {sheet.value === 'replace-duo' && <ReplaceDuoSheet />}
    </main>
  );
}

export function App() {
  switch (route.value) {
    case '#/rules': return <Rules />;
    case '#/about': return <About />;
    case '#/settings': return <Settings />;
    case '#/duo': return <Duo />;
    case '#/offline': return <Room code={OFFLINE} />;
    case '#/privacy': return <Doc file="privacy.html" title={t('privacy')} />;
    case '#/licences': return <Doc file="licenses.txt" title={t('licences')} />;
    default: return <Home />;
  }
}
