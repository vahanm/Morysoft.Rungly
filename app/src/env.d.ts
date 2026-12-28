declare const __APP_VERSION__: string;
interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
  readonly VITE_LIVE_ROOT?: string;
  /** The Web Push certificate's public key (Firebase console, Cloud Messaging). Without it push is off. */
  readonly VITE_FCM_VAPID_KEY?: string;
  /** '1' in the Android build that carries the whole app (android-offline/): no service worker, no web updates. */
  readonly VITE_NATIVE?: string;
  /** '0' in the store build without online play (android-store/). */
  readonly VITE_ONLINE?: string;
  /** The web game's address, for invite links from the Android build. */
  readonly VITE_WEB_URL?: string;
  /** '1' when the Android build has its Firebase file (google-services.json): native push. */
  readonly VITE_PUSH?: string;
}