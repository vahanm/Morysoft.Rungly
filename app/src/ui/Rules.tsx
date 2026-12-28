import { t } from '../core/messages';
import { ONLINE } from '../core/native';
import { back } from '../core/router';
import { Icon } from './common';

/** #/rules: how to play, open without an account. */
export function Rules() {
  const part = (title: string, ...text: string[]) => (
    <section class="rules-part">
      <h2>{title}</h2>
      {text.map((p) => <p key={p}>{p}</p>)}
    </section>
  );
  return (
    <main class="screen">
      <header class="bar">
        <button type="button" class="icon-btn" aria-label={t('back')} onClick={back}><Icon name="back" /></button>
        <div class="title"><h1>{t('howToPlay')}</h1></div>
      </header>
      <p class="rules-lead">{t('rulesGoal')}</p>
      {part(t('rulesCardsTitle'), t('rulesCards'))}
      {part(t('rulesTurnTitle'), t('rulesTurn'), t('rulesDeck'))}
      {part(t('rulesEndTitle'), t('rulesEnd'))}
      {part(t('rulesScoreTitle'), t('rulesScore'))}
      {part(t('rulesMatchTitle'), t(ONLINE ? 'rulesMatch' : 'rulesMatchDevice'))}
      {part(t(ONLINE ? 'rulesPowerfulTitle' : 'rulesPowerfulTitleDuo'), t(ONLINE ? 'rulesPowerful' : 'rulesPowerfulDuo'), t(ONLINE ? 'rulesPowerups' : 'rulesPowerupsDuo'), t('rulesPowerScore'))}
    </main>
  );
}
