// Store build without online play: no notifications.
import { signal } from '@preact/signals';
import type * as Online from '../core/push';

export const pushState: typeof Online.pushState = signal('hidden');
export const cardHidden: typeof Online.cardHidden = signal(true);
export const startPush: typeof Online.startPush = () => undefined;
export const turnOn: typeof Online.turnOn = async () => undefined;
export const turnOff: typeof Online.turnOff = async () => undefined;
export const forgetDevice: typeof Online.forgetDevice = async () => undefined;
export const hideCard: typeof Online.hideCard = () => undefined;
export const setEvent: typeof Online.setEvent = async () => undefined;
