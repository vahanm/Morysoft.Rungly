import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getDatabase, onValue, ref } from 'firebase/database';

// The web config is public by design (docs/architecture.md). Same project, same accounts as the live game; this
// app only reads the live views under VITE_LIVE_ROOT (dev/ in test builds), which only the PHP API writes.
export const app = initializeApp({
  apiKey: 'AIzaSyAolpssoE4nkdtCkEOrYQN4Fu2eSrIGllI',
  authDomain: 'rack-o.firebaseapp.com',
  projectId: 'rack-o',
  appId: '1:562308595902:web:575ace075cf349a6aa1eef',
  // The project number; Firebase Cloud Messaging (push.ts) refuses to start without it.
  messagingSenderId: '562308595902',
  databaseURL: 'https://rack-o-default-rtdb.europe-west1.firebasedatabase.app',
});

export const auth = getAuth(app);
const db = getDatabase(app);
const root = (import.meta.env.VITE_LIVE_ROOT ?? '').replace(/^\/+|\/+$/g, '');

/** A live path, under the build's root (dev/live/… in test builds). */
const live = (path: string) =>
  ref(db, (root ? `${root}/` : '') + `live/${path}`);

/** Follows a live path; the value is null when there is nothing. Returns the stop. */
export function listen(path: string, onData: (value: unknown) => void, onError: () => void): () => void {
  return onValue(live(path), (snap) => onData(snap.val()), onError);
}
