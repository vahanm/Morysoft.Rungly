// Push notifications (docs/push.md). The main switch is per device: on means this browser has an FCM token that the
// server knows (push-register.php). The event switches (your turn, new round, results, new players) are kept for the
// account, in the profile. The service worker (sw-template.js) shows the messages; this file only gets the token.
// Builds only: the dev server registers no service worker. Off without a VAPID key (VITE_FCM_VAPID_KEY).
import { NATIVE, NATIVE_PUSH, plugins } from './native';
import { effect, signal } from '@preact/signals';
import { api } from './api';
import { app } from './firebase';
import { lang } from './messages';
import { go } from './router';
import { profile, user } from './session';
import type { NotifyEvent } from './types';

/** hidden: no push in this browser (no row, no card); ios: only from the Home Screen app; asking: the browser's or
 *  phone's permission box is open; connecting: allowed, getting the token and registering it (a few seconds). */
export type PushState = 'hidden' | 'ios' | 'off' | 'asking' | 'connecting' | 'on' | 'blocked' | 'failed';
export const pushState = signal<PushState>('hidden');
/** The room card ("Get notified when it's your turn") was closed with Not now on this device. */
export const cardHidden = signal(false);

const KEY = 'rungly.push.v1';
const CARD_KEY = 'rungly.pushCard.v1';
const REFRESH_MS = 7 * 24 * 3600 * 1000;
const vapidKey = import.meta.env.VITE_FCM_VAPID_KEY ?? '';

interface Saved { uid: string; token: string; lang: string; at: number }

function readSaved(): Saved | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null; } catch { return null; }
}
function writeSaved(value: Saved | null): void {
  try { if (value) localStorage.setItem(KEY, JSON.stringify(value)); else localStorage.removeItem(KEY); } catch { /* kept for this visit */ }
}

const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const canPush = () => NATIVE ? NATIVE_PUSH && !!plugins().PushNotifications
  : import.meta.env.PROD && !!vapidKey && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// The Android build (android-offline/): Android's own push (Capacitor PushNotifications, FCM), the same server.
type Permission = 'granted' | 'denied' | 'default';
const nativePerm = (p: { receive: string }): Permission => (p.receive === 'granted' ? 'granted' : p.receive === 'denied' ? 'denied' : 'default');
async function permission(): Promise<Permission> {
  const push = plugins().PushNotifications;
  return NATIVE ? (push ? nativePerm(await push.checkPermissions()) : 'denied') : Notification.permission;
}
async function askPermission(): Promise<Permission> {
  const push = plugins().PushNotifications;
  return NATIVE ? (push ? nativePerm(await push.requestPermissions()) : 'denied') : Notification.requestPermission();
}
let nativeToken: Promise<string> | null = null;
/** The device's FCM token from Android (asked once per run; Android keeps it). */
function nativeFcmToken(): Promise<string> {
  const push = plugins().PushNotifications!;
  nativeToken ??= new Promise<string>((done, fail) => {
    void push.addListener('registration', (t) => done(t.value));
    void push.addListener('registrationError', (e) => fail(new Error(e.error)));
    void push.register().catch(fail);
    setTimeout(() => fail(new Error('no token')), 15000);
  }).catch((e: unknown) => { nativeToken = null; throw e; });
  return nativeToken;
}

/** The worker that shows the messages: the one update.ts registers. Gives up after 10 s. */
async function worker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, fail) => setTimeout(() => fail(new Error('no service worker')), 10000)),
  ]);
}

async function fcmToken(): Promise<string> {
  if (NATIVE) return nativeFcmToken();
  const { getMessaging, getToken } = await import('firebase/messaging');
  return getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: await worker() });
}

/** Sends the token to the server when it is new, the language changed, or a week has passed. */
async function refresh(uid: string, force = false): Promise<void> {
  const token = await fcmToken();
  const saved = readSaved();
  if (!force && saved && saved.uid === uid && saved.token === token && saved.lang === lang.value && Date.now() - saved.at < REFRESH_MS) return;
  await api.pushRegister(token, lang.value);
  writeSaved({ uid, token, lang: lang.value, at: Date.now() });
}

/** The state for the signed-in player on this device, without asking anything. */
function settle(uid: string): void {
  if (!canPush()) { pushState.value = isAppleMobile() && !isInstalled() && !!vapidKey ? 'ios' : 'hidden'; return; }
  void permission().then((now) => {
    if (user.peek()?.uid !== uid) return;
    const saved = readSaved();
    if (now === 'denied') { pushState.value = 'blocked'; return; }
    if (now === 'granted' && saved?.uid === uid) {
      pushState.value = 'on';
      void refresh(uid).catch((e) => console.warn('Rungly: refreshing the push token failed:', e));
      return;
    }
    pushState.value = 'off';
  });
}

export function startPush(): void {
  try { cardHidden.value = localStorage.getItem(CARD_KEY) === 'hidden'; } catch { /* shown */ }
  // A tapped notification while the game is open: the service worker asks the page to open the room.
  const push = NATIVE_PUSH ? plugins().PushNotifications : undefined;
  if (push) {
    // Android: the notifications' channel (its name in the phone's settings), and a tapped notification opens the room.
    void push.createChannel({ id: 'rungly', name: 'Rungly', importance: 4 }).catch(() => undefined);
    void push.addListener('pushNotificationActionPerformed', (a) => {
      const code = a.notification.data?.code ?? '';
      if (/^[A-Z0-9]{12}$/.test(code)) go(`#/room/${code}`);
    });
  } else if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type?: string; code?: string }>) => {
      if (e.data?.type === 'open-room' && /^[A-Z0-9]{12}$/.test(e.data.code ?? '')) go(`#/room/${e.data.code}`);
    });
  }
  effect(() => {
    const u = user.value;
    if (u) settle(u.uid); else pushState.value = 'hidden';
  });
  // The texts follow the app's language: a change registers the token again.
  let first = true;
  effect(() => {
    const code = lang.value;
    if (first) { first = false; return; }
    const u = user.peek();
    if (u && pushState.peek() === 'on' && readSaved()?.lang !== code) void refresh(u.uid, true).catch(() => undefined);
  });
}

/** The main switch on: asks for permission (the browser's or the phone's box), then registers this device. */
export async function turnOn(): Promise<void> {
  const u = user.value;
  if (!u || !canPush()) return;
  // Allowed before (or on another visit): no box opens, so go straight to registering.
  pushState.value = (await permission()) === 'granted' ? 'connecting' : 'asking';
  try {
    const answer = await askPermission();
    if (answer === 'denied') { pushState.value = 'blocked'; return; }
    if (answer !== 'granted') { pushState.value = 'off'; return; }
    pushState.value = 'connecting';
    await refresh(u.uid, true);
    pushState.value = 'on';
    hideCard();
  } catch (e) {
    console.warn('Rungly: turning notifications on failed:', e);
    pushState.value = 'failed';
  }
}

/** The main switch off: this device gets nothing more. The event switches stay as they are. */
export async function turnOff(): Promise<void> {
  pushState.value = 'off';
  await forget(true);
}

/** Before signing out (the next account on this device must not get this one's messages). */
export async function forgetDevice(tellServer: boolean): Promise<void> {
  await forget(tellServer);
}

async function forget(tellServer: boolean): Promise<void> {
  const saved = readSaved();
  writeSaved(null);
  if (!saved) return;
  if (tellServer) await api.pushUnregister(saved.token).catch(() => undefined);
  if (NATIVE) { nativeToken = null; await plugins().PushNotifications?.unregister().catch(() => undefined); return; }
  try {
    const { deleteToken, getMessaging } = await import('firebase/messaging');
    await deleteToken(getMessaging(app));
  } catch { /* the server forgets it anyway when FCM says it is gone */ }
}

export function hideCard(): void {
  cardHidden.value = true;
  try { localStorage.setItem(CARD_KEY, 'hidden'); } catch { /* hidden for this visit */ }
}

/** One event switch; shown at once, put back if the server refuses. */
export async function setEvent(event: NotifyEvent, on: boolean): Promise<void> {
  const before = profile.value;
  if (!before?.notify) return;
  profile.value = { ...before, notify: { ...before.notify, [event]: on } };
  try { profile.value = await api.profile({ notify: { [event]: on } }); }
  catch { profile.value = before; }
}
