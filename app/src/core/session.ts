import { signal } from '@preact/signals';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { api } from './api';
import { auth, listen } from './firebase';
import type { Profile, RoomListItem } from './types';

/** undefined while Firebase decides; null when signed out. */
export const user = signal<User | null | undefined>(undefined);
export const profile = signal<Profile | null>(null);
export const rooms = signal<RoomListItem[] | null>(null);
/** The browser's idea of the connection; online rooms need it, games with bots do not. */
export const online = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
if (typeof addEventListener !== 'undefined') {
  addEventListener('online', () => (online.value = true));
  addEventListener('offline', () => (online.value = false));
}

let stopRooms: (() => void) | null = null;

export const logOut = (): Promise<void> => signOut(auth);

export function startSession(): void {
  onAuthStateChanged(auth, (next) => {
    user.value = next;
    stopRooms?.();
    stopRooms = null;
    profile.value = null;
    rooms.value = null;
    if (!next) return;
    void api.me().then((p) => (profile.value = p)).catch(() => undefined);
    // The list comes from the API once (it holds rooms with no live entry yet), then the live channel keeps it current.
    void api.rooms().then((r) => { if (rooms.value === null) rooms.value = r.rooms; }).catch(() => (rooms.value ??= []));
    stopRooms = listen(`users/${next.uid}/rooms`, (found) => {
      const value = (found ?? {}) as Record<string, Omit<RoomListItem, 'code'> & { updated?: string }>;
      const list = Object.entries(value)
        .map(([code, r]) => ({ ...r, code, organizer: !!r.organizer, my_turn: !!r.my_turn }))
        .sort((a, b) => Number(b.my_turn) - Number(a.my_turn) || String(b.updated ?? '').localeCompare(String(a.updated ?? '')));
      if (found !== null || rooms.value !== null) rooms.value = list;
    }, () => undefined);
  });
}