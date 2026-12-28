// Store build without online play: no server. The shared game screens still import these names.
import type * as Online from '../core/api';

export class ApiError extends Error {
  constructor(public status: number, public reason: string, public data: Record<string, unknown> = {}) { super(reason); }
}
export const api = {} as typeof Online.api;
export const cleanCode: typeof Online.cleanCode = (text) => text;
export const prettyCode: typeof Online.prettyCode = (code) => code;
