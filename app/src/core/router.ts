import { signal } from '@preact/signals';

// Hash routes (studio web stack): every screen has an address; a sheet is a history entry, so back closes it.
//   #/              rooms                #/room/{code}    a room (lobby, table, round over)
//   #/join/{code}   invite link          #/settings       settings
//   #/offline       the game with bots   #/rules          how to play
//   #/about         about and credits    #/duo            two players on this device
// The store build without online play (src/offline-build/App.tsx) has its own first screen at #/, no rooms, and
// #/privacy and #/licences.
export type Sheet = 'new-room' | 'join' | 'scores' | 'every-rack' | 'delete' | 'leave' | 'bots' | 'replace-bots' | 'end-game' | 'language'
  | 'duo' | 'replace-duo' | 'duo-menu' | 'end-duo'
  | 'shop' | 'pile' | 'take' | 'look' | 'p-shift' | 'p-shuffle' | 'p-redeal' | 'p-second' | 'p-giveup';

const hashNow = () => location.hash || '#/';
export const route = signal(hashNow());
export const sheet = signal<Sheet | null>(null);

function sync(): void {
  route.value = hashNow();
  sheet.value = (history.state as { sheet?: Sheet } | null)?.sheet ?? null;
}

export function startRouter(): void {
  // An invite link from the old app or a QR code: ?join=CODE → #/join/CODE.
  const join = new URLSearchParams(location.search).get('join');
  if (join) history.replaceState(null, '', location.pathname + `#/join/${encodeURIComponent(join)}`);
  else if (hashNow() !== '#/') {
    // A deep link: put the rooms list under it, so back goes there instead of leaving the app.
    const here = hashNow();
    history.replaceState(null, '', '#/');
    history.pushState(null, '', here);
  }
  addEventListener('popstate', sync);
  sync();
}

export function go(hash: string): void {
  if (hash === hashNow() && !sheet.value) return;
  history.pushState(null, '', hash);
  sync();
}

export function replace(hash: string): void {
  history.replaceState(null, '', hash);
  sync();
}

export function openSheet(name: Sheet): void {
  if (sheet.value) history.replaceState({ sheet: name }, '');
  else history.pushState({ sheet: name }, '');
  sync();
}

export function closeSheet(): void {
  if (sheet.value) history.back();
}

export function back(): void {
  history.back();
}