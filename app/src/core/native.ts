// The Android build that carries the whole app (android-offline/, docs/android-offline.md): the app runs from the
// APK's own files, so there is no service worker and no web update; new versions come as a new APK.
// Native features come from Capacitor's plugins, reached through the bridge the APK injects (window.Capacitor), so the
// web build has no Capacitor code at all.
export const NATIVE = import.meta.env.VITE_NATIVE === '1';
/** False in the store build without online play (docs/android-store.md): no accounts, rooms or push; vite.config.ts leaves
 *  the online modules out. */
export const ONLINE = import.meta.env.VITE_ONLINE !== '0';
/** Native push is built in only when the APK has its Firebase file (build.ps1 sets VITE_PUSH). */
export const NATIVE_PUSH = NATIVE && import.meta.env.VITE_PUSH === '1';

/** The page invite links point to: the web game in the Android build, else this page. */
export function webBase(): string {
  return NATIVE && import.meta.env.VITE_WEB_URL ? import.meta.env.VITE_WEB_URL : `${location.origin}${location.pathname}`;
}

type Listener = { remove: () => Promise<void> };
type Perm = { receive: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' };
interface Plugins {
  App?: {
    addListener(e: 'backButton', f: (d: { canGoBack: boolean }) => void): Promise<Listener>;
    minimizeApp(): Promise<void>;
  };
  PushNotifications?: {
    checkPermissions(): Promise<Perm>;
    requestPermissions(): Promise<Perm>;
    register(): Promise<void>;
    unregister(): Promise<void>;
    createChannel(c: { id: string; name: string; importance: number; description?: string }): Promise<void>;
    addListener(e: 'registration', f: (t: { value: string }) => void): Promise<Listener>;
    addListener(e: 'registrationError', f: (err: { error: string }) => void): Promise<Listener>;
    addListener(e: 'pushNotificationActionPerformed', f: (a: { notification: { data?: Record<string, string> } }) => void): Promise<Listener>;
  };
}
export const plugins = (): Plugins => (window as unknown as { Capacitor?: { Plugins?: Plugins } }).Capacitor?.Plugins ?? {};

/** Android's Back: back through the app's screens and sheets; on the first screen the app goes to the background. */
export function startNativeBack(): void {
  const app = plugins().App;
  if (!NATIVE || !app) return;
  void app.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) history.back(); else void app.minimizeApp();
  });
}
