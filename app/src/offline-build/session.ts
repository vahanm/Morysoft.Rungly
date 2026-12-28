// Store build without online play: nobody signs in.
import { signal } from '@preact/signals';
import type * as Online from '../core/session';

export const user: typeof Online.user = signal(null);
export const profile: typeof Online.profile = signal(null);
export const rooms: typeof Online.rooms = signal(null);
export const online: typeof Online.online = signal(false);
export const startSession: typeof Online.startSession = () => undefined;
export const logOut: typeof Online.logOut = async () => undefined;
