// Install, offline and updates (Morysoft.Studio docs/web/pwa.md; the same behaviour as Planet ASH's app-update.ts).
// Builds register sw.js, which keeps every file of this version, so the app (and games with bots) opens without a
// connection. A new version downloads in the background (Settings shows its progress) and waits; Rooms shows a
// small notice and the Version row in Settings an Update button. Update hands over to it and reloads, and the new
// version confirms "Updated to {version}". Settings can also look for a new version now, offers the browser's
// install where it can happen, and Reload game in the installed app. The dev server registers nothing.
import { NATIVE } from './native';
import { signal } from '@preact/signals';

export type InstallOption = 'prompt' | 'ios' | 'none';
export interface Download { version: string | null; done: number; total: number; state: 'running' | 'paused' | 'failed' }

/** A downloaded version waiting to take over: its number, '' when it could not be read, null when there is none. */
export const updateReady = signal<string | null>(null);
export const updateState = signal<'idle' | 'updating' | 'failed'>('idle');
/** A newer version being saved on the device. */
export const download = signal<Download | null>(null);
/** The Settings check: offered once the service worker is registered (builds only). */
export const checkState = signal<'unavailable' | 'idle' | 'checking' | 'failed'>('unavailable');
export const online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
/** Running as an installed app: it has no browser reload button, so Settings offers Reload game. */
export const installed = signal(false);
export const install = signal<InstallOption>('none');
/** Set for a moment after an update, to say so. */
export const updatedTo = signal<string | null>(null);
/** The Rooms notice was closed ("Later") in this visit. */
export const noticeHidden = signal(false);

interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

const UPDATED = 'rungly.updated';
const MIN_CHECK_MS = 700;
let registration: ServiceWorkerRegistration | null = null;
let waiting: ServiceWorker | null = null;
let installPrompt: InstallPromptEvent | null = null;

const isInstalled = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

async function versionOf(worker: ServiceWorker): Promise<string> {
  const asked = await new Promise<string | null>((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 1500);
    channel.port1.onmessage = (e: MessageEvent<{ version?: unknown }>) => { clearTimeout(timer); resolve(typeof e.data?.version === 'string' ? e.data.version : null); };
    worker.postMessage('version', [channel.port2]);
  });
  return asked ?? (await latestVersion());
}

async function latestVersion(): Promise<string> {
  try { return String(((await (await fetch('./version.json', { cache: 'no-store' })).json()) as { version?: string }).version ?? ''); }
  catch { return ''; }
}

function found(worker: ServiceWorker): void {
  // The first install has no page to update: it only caches this version.
  if (worker === waiting || !navigator.serviceWorker.controller) return;
  waiting = worker;
  const known = download.value?.version ?? null;
  download.value = null;
  updateState.value = 'idle';
  updateReady.value = known ?? '';
  worker.addEventListener('statechange', () => {
    // A newer download replaces a waiting one: the browser drops the older worker.
    if (worker.state !== 'redundant' || waiting !== worker) return;
    waiting = null;
    if (registration?.waiting) found(registration.waiting); else updateReady.value = null;
  });
  if (!known) void versionOf(worker).then((v) => { if (waiting === worker) updateReady.value = v; });
}

function follow(worker: ServiceWorker): void {
  if (!navigator.serviceWorker.controller) return;
  const before = download.value;
  download.value = { version: before?.version ?? null, done: before?.done ?? 0, total: before?.total ?? 0, state: 'running' };
  // The worker's first message names the version; until then, ask the site which version it serves.
  if (!before?.version) void latestVersion().then((v) => { const d = download.value; if (v && d && !d.version) download.value = { ...d, version: v }; });  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed') found(worker);
    else if (worker.state === 'redundant' && download.value?.state === 'running') {
      download.value = { ...download.value, state: navigator.onLine ? 'failed' : 'paused' };
    }
  });
}

async function register(): Promise<void> {
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type?: string; version?: string; done?: number; total?: number }>) => {
    const d = download.value;
    if (e.data?.type !== 'download' || !d || d.state !== 'running') return;
    download.value = { ...d, version: e.data.version ?? d.version, done: e.data.done ?? d.done, total: e.data.total ?? d.total };
  });
  // Messages from the worker wait in a queue until the page asks for them.
  navigator.serviceWorker.startMessages();
  const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  registration = reg;
  checkState.value = 'idle';
  if (reg.waiting) found(reg.waiting);
  else if (reg.installing) follow(reg.installing);
  reg.addEventListener('updatefound', () => { if (reg.installing) follow(reg.installing); });
  const check = () => { if (navigator.onLine) void reg.update().catch(() => undefined); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  // A download cut off by a lost connection goes on once back online.
  addEventListener('online', () => { if (download.value?.state === 'paused') check(); });
  setInterval(check, 30 * 60 * 1000);
}

export function startUpdates(): void {
  try {
    if (sessionStorage.getItem(UPDATED)) {
      sessionStorage.removeItem(UPDATED);
      updatedTo.value = __APP_VERSION__;
      setTimeout(() => { updatedTo.value = null; }, 4000);
    }
  } catch { /* no session storage: no confirmation */ }
  installed.value = isInstalled();
  install.value = installed.value ? 'none' : isAppleMobile() ? 'ios' : 'none';
  addEventListener('online', () => { online.value = true; });
  addEventListener('offline', () => { online.value = false; });
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e as InstallPromptEvent; install.value = 'prompt'; });
  addEventListener('appinstalled', () => { installPrompt = null; install.value = 'none'; });
  if (NATIVE || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  if (document.readyState === 'complete') void register().catch(() => undefined);
  else addEventListener('load', () => void register().catch(() => undefined), { once: true });
}

/** Opens the browser's install prompt (install is 'prompt'). A prompt can be used once. */
export async function installApp(): Promise<void> {
  const event = installPrompt;
  if (!event) return;
  installPrompt = null;
  install.value = 'none';
  await event.prompt();
  await event.userChoice;
}

/** Looks for a new version now. One found downloads and then shows as ready. */
export async function checkForUpdate(): Promise<void> {
  if (!registration || checkState.value === 'checking' || updateReady.value !== null) return;
  checkState.value = 'checking';
  const started = performance.now();
  let failed = false;
  try {
    await registration.update();
    const worker = registration.installing;
    if (worker) await new Promise<void>((resolve) => {
      const settled = () => worker.state !== 'installing';
      if (settled()) return resolve();
      worker.addEventListener('statechange', function on() { if (settled()) { worker.removeEventListener('statechange', on); resolve(); } });
    });
  } catch { failed = true; }
  const left = MIN_CHECK_MS - (performance.now() - started);
  if (left > 0) await new Promise((r) => setTimeout(r, left));
  checkState.value = failed ? 'failed' : 'idle';
}

/** Switches to the waiting version: the page reloads into it. Fails visibly after 10 s. */
export function applyUpdate(): void {
  const worker = registration?.waiting ?? waiting;
  if (updateState.value === 'updating') return;
  if (!worker) { updateState.value = 'failed'; return; }
  updateState.value = 'updating';
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    try { sessionStorage.setItem(UPDATED, '1'); } catch { /* reload anyway */ }
    location.reload();
  }, { once: true });
  worker.postMessage('skip');
  setTimeout(() => { if (updateState.value === 'updating') updateState.value = 'failed'; }, 10000);
}

/** Starts the app again (the installed app has no reload button). Everything is already saved. */
export function reloadApp(): void { location.reload(); }
