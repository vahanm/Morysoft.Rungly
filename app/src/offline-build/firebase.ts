// Store build without online play: no Firebase. Nothing in that build reaches these.
import type * as Online from '../core/firebase';

export const app = null as unknown as typeof Online.app;
export const auth = null as unknown as typeof Online.auth;
export const listen: typeof Online.listen = () => () => undefined;
