import { t, type Key } from '../core/messages';
import { ONLINE } from '../core/native';
import { back, go } from '../core/router';
import { Icon } from './common';

// Credits follow docs/credits.md; keep the two in step.
const credits: [Key, Key][] = [
  ['creditArt', 'creditArtBy'],
  ['creditFonts', 'creditFontsBy'],
  ['creditCode', ONLINE ? 'creditCodeBy' : 'creditCodeOffline'],
  ['creditSounds', 'creditSoundsBy'],
];

/** #/about: the one screen that names Morysoft (studio design standards), with credits and licences. */
export function About() {
  return (
    <main class="screen">
      <header class="bar">
        <button type="button" class="icon-btn" aria-label={t('back')} onClick={back}><Icon name="back" /></button>
        <div class="title"><h1>{t('about')}</h1></div>
      </header>
      <div class="about-head">
        <img src="./icon.svg" alt="" />
        <h1>{t('appName')}</h1>
        <span class="muted">{t('byMorysoft')} · {t('version', { v: __APP_VERSION__ })}</span>
      </div>
      <h2>{t('credits')}</h2>
      <div class="group">
        {credits.map(([what, who]) => (
          <div class="menu-row credit" key={what}><span class="two-line">{t(what)}<span class="note">{t(who)}</span></span></div>
        ))}
      </div>
      <div class="group">
        {ONLINE ? <a class="menu-row split" href="./licenses.txt" target="_blank" rel="noopener"><span>{t('licences')}</span><Icon name="next" /></a>
          : <button type="button" class="menu-row split" onClick={() => go('#/licences')}><span>{t('licences')}</span><Icon name="next" /></button>}
        <a class="menu-row split" href={`mailto:support@mory-soft.com?subject=${encodeURIComponent(`Rungly ${__APP_VERSION__}: `)}`}>
          <span>support@mory-soft.com</span><Icon name="next" />
        </a>
      </div>
      <span class="spacer" />
      <p class="small" style={{ textAlign: 'center' }}>© 2026 Morysoft</p>
    </main>
  );
}
