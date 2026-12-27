import { useEffect, useState } from 'preact/hooks';
import { t } from '../core/messages';
import { OFFLINE } from '../core/offline';
import { route } from '../core/router';
import { user } from '../core/session';
import { About } from './About';
import { Duo } from './Duo';
import { Room } from './Room';
import { JoinLink, Rooms } from './Rooms';
import { Rules } from './Rules';
import { Settings } from './Settings';
import { SignIn, SignInFooter, SignInForm } from './SignIn';

/** Wide screens (foldables, tablets, desktop) show the rooms list beside the open room (RoomsWide design). */
function useWide(): boolean {
  const query = typeof matchMedia !== 'undefined' ? matchMedia('(min-width: 900px)') : null;
  const [wide, setWide] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return wide;
}

export function App() {
  const hash = route.value;
  const wide = useWide();
  const join = /^#\/join\/([A-Za-z0-9 -]+)$/.exec(decodeURIComponent(hash));
  // Open without an account: how to play, settings and the games on this device.
  if (hash === '#/rules') return <Rules />;
  if (hash === '#/about') return <About />;
  if (hash === '#/duo') return <Duo />;
  if (hash === '#/offline') {
    return user.value && wide ? <div class="wide-split"><Rooms current={OFFLINE} /><Room code={OFFLINE} /></div> : <Room code={OFFLINE} />;
  }
  if (user.value === undefined) return <main class="screen center"><p class="muted">{t('loading')}</p></main>;
  if (hash === '#/settings') return <Settings />;
  if (user.value === null) {
    if (join) {
      return (
        <main class="screen">
          <div class="result" style={{ paddingTop: '24px' }}>
            <img src="./icon.svg" width="56" height="56" alt="" />
            <span class="muted">{t('invitedTo')}</span>
          </div>
          <p class="note" style={{ textAlign: 'center' }}>{t('inviteSignIn')}</p>
          <SignInForm />
          <span class="spacer" />
          <SignInFooter />
        </main>
      );
    }
    return <SignIn />;
  }
  if (join) return <JoinLink code={join[1]!} />;
  const room = /^#\/room\/([A-Z0-9]{12})$/.exec(hash);
  if (room) return wide ? <div class="wide-split"><Rooms current={room[1]!} /><Room code={room[1]!} /></div> : <Room code={room[1]!} />;
  return <Rooms />;
}
