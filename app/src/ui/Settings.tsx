import { NATIVE, ONLINE } from '../core/native';
import { useRef, useState } from 'preact/hooks';
import { api, ApiError } from '../core/api';
import { lang, LANGUAGES, setLang, t } from '../core/messages';
import { canVibrate, prefs, setDev, setPref, type Prefs } from '../core/prefs';
import { back, closeSheet, go, openSheet, replace, sheet } from '../core/router';
import { forgetDevice, pushState, setEvent, turnOff, turnOn } from '../core/push';
import { logOut, profile, user } from '../core/session';
import type { NotifyEvent } from '../core/types';
import { applyUpdate, checkForUpdate, checkState, download, install, installApp, installed, online, reloadApp, updatedTo, updateReady, updateState } from '../core/update';
import { ErrorBox, Icon, Sheet, type IconName } from './common';

function Toggle({ k, label, hint }: { k: keyof Prefs; label: string; hint?: string }) {
  return (
    <label class="check menu-row">
      <span class="two-line">{label}{hint && <span class="note">{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={prefs.value[k]} onChange={(e) => setPref(k, e.currentTarget.checked)} />
    </label>
  );
}

/** Settings (Interface canvas): profile and account when signed in, the game's own settings always. */
export function Settings() {
  const signedIn = ONLINE && !!user.value;
  const [name, setName] = useState(profile.value?.name ?? '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: Event) => {
    e.preventDefault();
    setError(null);
    try { profile.value = await api.profile({ name: name.trim() }); setSaved(true); setTimeout(() => setSaved(false), 1500); }
    catch (err) { setError(err instanceof ApiError ? err.reason : 'generic'); }
  };
  const current = LANGUAGES.find((l) => l.code === lang.value)!;
  const subject = encodeURIComponent(`Rungly ${__APP_VERSION__}: `);
  return (
    <main class="screen">
      <header class="bar">
        <button type="button" class="icon-btn" aria-label={t('back')} onClick={back}><Icon name="back" /></button>
        <div class="title"><h1>{t('settings')}</h1></div>
      </header>
      {signedIn && (
        <form class="list" onSubmit={save}>
          <div class="field">
            <label for="name">{t('name')}</label>
            <div class="row inline">
              <input id="name" class="input" maxLength={40} value={name || profile.value?.name || ''} onInput={(e) => setName(e.currentTarget.value)} />
              <button type="submit" class="btn">{saved ? t('saved') : t('save')}</button>
            </div>
          </div>
          <ErrorBox reason={error} />
        </form>
      )}
      <h2>{t('game')}</h2>
      <div class="group">
        <Toggle k="sound" label={t('sound')} />
        {canVibrate && <Toggle k="vibration" label={t('vibration')} />}
        <Toggle k="tapTwice" label={t('tapTwice')} hint={t('tapTwiceHint')} />
        <button type="button" class="menu-row split" onClick={() => openSheet('language')}>
          <span>{t('language')}</span>
          <span class="muted with-chevron">{current.name}<Icon name="next" /></span>
        </button>
      </div>
      {signedIn && pushState.value !== 'hidden' && (
        <>
          <h2>{t('notifications')}</h2>
          <div class="group"><NotifyRows /></div>
        </>
      )}
      <h2>{t('appGroup')}</h2>
      <div class="group">
        <AppRows />
      </div>
      <h2>{t('helpPrivacy')}</h2>
      <div class="group">
        <button type="button" class="menu-row" onClick={() => go('#/rules')}>{t('howToPlay')}</button>
        {ONLINE ? <a class="menu-row" href="./privacy.html" target="_blank" rel="noopener">{t('privacy')}</a>
          : <button type="button" class="menu-row" onClick={() => go('#/privacy')}>{t('privacy')}</button>}
        <a class="menu-row" href={`mailto:support@mory-soft.com?subject=${subject}`}>{t('support')}</a>
        <button type="button" class="menu-row split" onClick={() => go('#/about')}><span>{t('about')}</span><Icon name="next" /></button>
      </div>
      {ONLINE && <><h2>{t('account')}</h2>
      <div class="group">
        {signedIn ? (
          <>
            <span class="menu-row muted">{user.value?.email}</span>
            <button type="button" class="menu-row" onClick={() => { void forgetDevice(true).finally(() => logOut()); replace('#/'); }}>{t('signOut')}</button>
            <button type="button" class="menu-row" style={{ color: 'var(--coral)' }} onClick={() => openSheet('delete')}>{t('deleteAccount')}</button>
          </>
        ) : <button type="button" class="menu-row" onClick={() => replace('#/')}>{t('signInOnline')}</button>}
      </div></>}
      {prefs.value.dev && <DeveloperSection />}
      {ONLINE && sheet.value === 'delete' && <DeleteSheet />}
      {sheet.value === 'language' && <LanguageSheet />}
    </main>
  );
}

function RowText({ label, detail, children }: { label: preact.ComponentChildren; detail: string; children?: preact.ComponentChildren }) {
  return <span class="two-line row-text"><span>{label}</span><span class="note">{detail}</span>{children}</span>;
}

function RowIcon({ name, tone }: { name: IconName; tone?: 'done' | 'busy' | 'muted' | 'warn' | 'bad' }) {
  return <span class={'row-icon' + (tone ? ` ${tone}` : '')}><Icon name={name} class={name === 'spin' ? 'spinning' : undefined} /></span>;
}

const EVENTS: { key: NotifyEvent; label: 'evTurn' | 'evRound' | 'evResults' | 'evJoined'; hint: 'evTurnHint' | 'evRoundHint' | 'evResultsHint' | 'evJoinedHint' }[] = [
  { key: 'turn', label: 'evTurn', hint: 'evTurnHint' },
  { key: 'round', label: 'evRound', hint: 'evRoundHint' },
  { key: 'results', label: 'evResults', hint: 'evResultsHint' },
  { key: 'joined', label: 'evJoined', hint: 'evJoinedHint' },
];

/** The Notifications group (docs/push.md): the main switch for this device, then, when it is on, one switch per
 *  event, kept for the account. Blocked and iPhone-in-Safari say what to do instead. */
function NotifyRows() {
  const state = pushState.value;
  const notify = profile.value?.notify;
  if (state === 'ios') return <div class="menu-row app-row"><RowIcon name="install" /><RowText label={t('notifications')} detail={t('notifyIos')} /></div>;
  if (state === 'blocked') return <div class="menu-row app-row"><RowIcon name="bellOff" tone="warn" /><RowText label={t('notifyBlocked')} detail={t('notifyBlockedHint')} /></div>;
  const busy = state === 'asking' || state === 'connecting';
  const on = state === 'on' || busy;
  const detail = state === 'on' ? t('notifyOnDevice') : state === 'asking' ? t('notifyAsking') : state === 'connecting' ? t('notifyConnecting')
    : state === 'failed' ? t('notifyFailed') : t('notifyOffHint');
  return (
    <>
      <label class="check menu-row app-row">
        <RowIcon name={state === 'connecting' ? 'spin' : on ? 'bell' : 'bellOff'} tone={busy ? 'busy' : state === 'failed' ? 'bad' : on ? undefined : 'muted'} />
        <RowText label={t('notifications')} detail={detail} />
        <input type="checkbox" role="switch" checked={on} disabled={busy}
          onChange={(e) => void (e.currentTarget.checked ? turnOn() : turnOff())} />
      </label>
      {state === 'on' && notify && EVENTS.map((ev) => (
        <label key={ev.key} class="check menu-row event-row">
          <span class="two-line">{t(ev.label)}<span class="note">{t(ev.hint)}</span></span>
          <input type="checkbox" role="switch" checked={notify[ev.key]} onChange={(e) => void setEvent(ev.key, e.currentTarget.checked)} />
        </label>
      ))}
    </>
  );
}

/** The App group (Morysoft.Studio docs/web/pwa.md): Install app where it can happen, the Version row with its
 *  update state and one action (7 taps on the row turn developer mode on), Reload game in the installed app. */
function AppRows() {
  const taps = useRef<{ n: number; at: number }>({ n: 0, at: 0 });
  const [hint, setHint] = useState<string | null>(null);
  const tap = (e: MouseEvent) => {
    if (prefs.value.dev || (e.target as HTMLElement).closest('button')) return;
    const now = Date.now();
    const n = now - taps.current.at < 1000 ? taps.current.n + 1 : 1;
    taps.current = { n, at: now };
    if (n >= 7) { setDev(true); taps.current = { n: 0, at: 0 }; setHint('Developer mode on'); }
    else if (n >= 4) setHint(`${7 - n} more ${7 - n === 1 ? 'tap' : 'taps'}`);
    else return;
    setTimeout(() => setHint(null), 1500);
  };
  const label = <>{t('versionWord')} <span class="num version-num">{__APP_VERSION__}</span></>;
  const ready = updateReady.value;
  const d = download.value;
  const check = checkState.value;
  const checkButton = (
    <button type="button" class="btn ghost small" aria-label={t('checkForUpdates')} disabled={check === 'checking'} onClick={() => void checkForUpdate()}>{t('check')}</button>
  );
  let row;
  if (ready !== null) {
    const state = updateState.value;
    row = <>
      <RowIcon name={state === 'failed' ? 'alert' : 'update'} tone={state === 'failed' ? 'muted' : 'busy'} />
      <RowText label={label} detail={state === 'failed' ? t('updateFailedRow') : state === 'updating' ? (ready ? t('updatingTo', { v: ready }) : t('updating')) : ready ? t('updateReadyV', { v: ready }) : t('updateReady')} />
      <button type="button" class="btn primary small" disabled={state === 'updating'} onClick={applyUpdate}>
        {state === 'updating' && <Icon name="spin" class="spinning" />}{t('update')}
      </button>
    </>;
  } else if (d) {
    const p = d.total > 0 ? Math.round((d.done / d.total) * 100) : 0;
    const v = d.version ?? '';
    if (d.state === 'failed') {
      row = <><RowIcon name="alert" tone="muted" /><RowText label={label} detail={t('downloadFailed', { v })} />{online.value && checkButton}</>;
    } else {
      const paused = d.state === 'paused';
      row = <>
        <RowIcon name={paused ? 'offline' : 'download'} tone={paused ? 'muted' : 'busy'} />
        <RowText label={label} detail={paused ? t('downloadPaused') : t('downloading', { v, p })}>
          <span class={'progress' + (paused ? ' paused' : '')}><span style={{ width: `${p}%` }} /></span>
        </RowText>
      </>;
    }
  } else if (NATIVE) {
    row = <><RowIcon name="tick" tone="done" /><RowText label={label} detail={t('nativeVersion')} /></>;
  } else if (!online.value) {
    row = <><RowIcon name="offline" tone="muted" /><RowText label={label} detail={t('offlineVersion')} /></>;
  } else {
    row = <>
      <RowIcon name={check === 'checking' ? 'spin' : check === 'failed' ? 'alert' : 'tick'} tone={check === 'checking' ? 'busy' : check === 'failed' ? 'muted' : 'done'} />
      <RowText label={label} detail={check === 'checking' ? t('checking') : check === 'failed' ? t('checkFailed') : t('upToDate')} />
      {check !== 'unavailable' && checkButton}
    </>;
  }
  return (
    <>
      {install.value === 'prompt' && (
        <button type="button" class="menu-row app-row" onClick={() => void installApp()}>
          <RowIcon name="install" /><RowText label={t('installApp')} detail={t('installHint')} /><Icon name="next" />
        </button>
      )}
      {install.value === 'ios' && (
        <div class="menu-row app-row"><RowIcon name="install" /><RowText label={t('installApp')} detail={t('installIos')} /></div>
      )}
      <div class="menu-row app-row version-row" onClick={tap}>{row}</div>
      {installed.value && (
        <button type="button" class="menu-row app-row" onClick={reloadApp}>
          <RowIcon name="update" /><RowText label={t('reloadGame')} detail={t('reloadHint')} />
        </button>
      )}
      {hint && <div class="toast" role="status">{hint}</div>}
    </>
  );
}
/** Developer options, English only (Morysoft.Studio docs/developer-mode.md). Only bot games are touched. */
function DeveloperSection() {
  return (
    <>
      <h2>Developer</h2>
      <div class="group dev-group">
        <label class="check menu-row">
          <span class="two-line">Developer mode<span class="note">Off hides this section; 7 taps on Version bring it back.</span></span>
          <input type="checkbox" role="switch" checked={prefs.value.dev} onChange={(e) => setDev(e.currentTarget.checked)} />
        </label>
        <Toggle k="devRacks" label="Show bots' racks" hint="In bot games, every rack is open." />
        <Toggle k="devSorted" label="Deal nearly sorted racks" hint="Bot games: rounds end in a few turns." />
      </div>
    </>
  );
}

function LanguageSheet() {
  return (
    <Sheet title={t('language')}>
      <div class="group" role="radiogroup" aria-label={t('language')}>
        {LANGUAGES.map((l) => (
          <button type="button" key={l.code} role="radio" aria-checked={lang.value === l.code} lang={l.code}
            class={'menu-row split' + (lang.value === l.code ? ' chosen' : '')} onClick={() => { setLang(l.code); closeSheet(); }}>
            <span class="two-line">{l.name}<span class="note" lang="en">{l.english}</span></span>
            {lang.value === l.code && <Icon name="tick" />}
          </button>
        ))}
      </div>
      <p class="note">{t('languageNote')}</p>
    </Sheet>
  );
}

function DeleteSheet() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true); setError(null);
    try { await api.deleteAccount(); await forgetDevice(false); await logOut(); closeSheet(); setTimeout(() => replace('#/'), 0); }
    catch (e) { setError(e instanceof ApiError ? e.reason : 'generic'); }
    finally { setBusy(false); }
  };
  return (
    <Sheet title={t('deleteAsk')}>
      <p class="muted">{t('deleteInfo')}</p>
      <ErrorBox reason={error} />
      <button type="button" class="btn danger" disabled={busy} onClick={remove}>{t('deleteConfirm')}</button>
      <button type="button" class="btn ghost" onClick={closeSheet}>{t('cancel')}</button>
    </Sheet>
  );
}

/** "Updated to {version}" once, after an update reloads the app. */
export function UpdatedToast() {
  return updatedTo.value ? <div class="toast" role="status">{t('updated', { v: updatedTo.value })}</div> : null;
}
