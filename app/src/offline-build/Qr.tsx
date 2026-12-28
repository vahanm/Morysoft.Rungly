// Store build without online play: no invites, so no QR codes and no camera.
import type * as Online from '../ui/Qr';

export const canScan: typeof Online.canScan = () => false;
export const QrCode: typeof Online.QrCode = () => null as never;
export const QrScanner: typeof Online.QrScanner = () => null as never;
