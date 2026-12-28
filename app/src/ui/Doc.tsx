import { useEffect, useState } from 'preact/hooks';
import { t } from '../core/messages';
import { back } from '../core/router';
import { Icon } from './common';

/** A page that comes with the app (the privacy policy, the licences), shown inside it: the Android app has no other
 *  window to open its own files in. */
export function Doc({ file, title }: { file: 'privacy.html' | 'licenses.txt'; title: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    void fetch(`./${file}`).then((r) => r.text()).then((s) =>
      setText(file.endsWith('.html') ? new DOMParser().parseFromString(s, 'text/html').querySelector('main')?.innerHTML ?? '' : s)).catch(() => setText(''));
  }, [file]);
  return (
    <main class="screen">
      <header class="bar">
        <button type="button" class="icon-btn" aria-label={t('back')} onClick={back}><Icon name="back" /></button>
        <div class="title"><h1>{title}</h1></div>
      </header>
      {text === null ? <p class="muted">{t('loading')}</p>
        : file.endsWith('.html') ? <article class="doc" dangerouslySetInnerHTML={{ __html: text }} /> : <pre class="doc">{text}</pre>}
    </main>
  );
}
