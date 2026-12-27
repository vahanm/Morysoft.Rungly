import { useState } from 'preact/hooks';
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../core/firebase';
import { t } from '../core/messages';
import { go, sheet } from '../core/router';
import { BotSetupSheet, OfflineCard, PlayWithBots, ReplaceBotsSheet } from './Bots';
import { ErrorBox, Icon } from './common';
import { DuoCard, DuoSetupSheet, PlayTwo, ReplaceDuoSheet } from './Duo';

export function SignInForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true); setError(null); setInfo(null);
    try {
      if (mode === 'in') await signInWithEmailAndPassword(auth, email.trim(), password);
      else await createUserWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setError(String((err as { code?: string }).code ?? 'generic'));
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!email.trim()) { setError('invalid-email'); return; }
    try { await sendPasswordResetEmail(auth, email.trim()); setInfo(t('resetSent', { email: email.trim() })); setError(null); }
    catch (err) { setError(String((err as { code?: string }).code ?? 'generic')); }
  };

  return (
    <form class="list" onSubmit={submit}>
      <div class="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'} onClick={() => setMode('in')}>{t('signInTab')}</button>
        <button type="button" role="tab" aria-selected={mode === 'up'} onClick={() => setMode('up')}>{t('signUpTab')}</button>
      </div>
      <div class="field">
        <label for="email">{t('email')}</label>
        <input id="email" class="input" type="email" autocomplete="email" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
      </div>
      <div class="field">
        <label for="password">{t('password')}</label>
        <input id="password" class="input" type="password" autocomplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={6}
          value={password} onInput={(e) => setPassword(e.currentTarget.value)} />
        {mode === 'up' && <span class="note">{t('passwordHint')}</span>}
      </div>
      <ErrorBox reason={error} />
      {info && <p class="note">{info}</p>}
      <button class="btn primary" type="submit" disabled={busy}>{mode === 'in' ? t('signIn') : t('signUp')}</button>
      {mode === 'in' && <button type="button" class="btn ghost" onClick={reset}>{t('forgot')}</button>}
    </form>
  );
}

/** Links under the sign-in form: how to play (open without an account) and the privacy policy. */
export function SignInFooter() {
  return (
    <div class="signin-foot">
      <button type="button" class="link" onClick={() => go('#/rules')}>{t('howToPlay')}</button>
      <span class="small">{t('accountKeeps')} <a href="./privacy.html" target="_blank" rel="noopener">{t('privacy')}</a></span>
    </div>
  );
}

export function SignIn() {
  return (
    <main class="screen">
      <header class="bar end">
        <button type="button" class="icon-btn" aria-label={t('settings')} onClick={() => go('#/settings')}><Icon name="gear" /></button>
      </header>
      <div class="result">
        <img src="./icon.svg" width="64" height="64" alt="" />
        <h1>{t('appName')}</h1>
        <p class="muted">{t('signInLead')}</p>
      </div>
      <SignInForm />
      <div class="or" aria-hidden="true"><span />{t('or')}<span /></div>
      <OfflineCard />
      <DuoCard />
      <PlayWithBots label={t('playWithBotsNoAccount')} />
      <PlayTwo />
      <span class="spacer" />
      <SignInFooter />
      <p class="banner">{t('testBuild', { v: __APP_VERSION__ })}</p>
      {sheet.value === 'bots' && <BotSetupSheet />}
      {sheet.value === 'replace-bots' && <ReplaceBotsSheet />}
      {sheet.value === 'duo' && <DuoSetupSheet />}
      {sheet.value === 'replace-duo' && <ReplaceDuoSheet />}
    </main>
  );
}
