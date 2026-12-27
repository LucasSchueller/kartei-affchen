import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { browserShareEnv, shareOrDownload, type ShareEnv } from '../data/backup';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { logger } from '../errors/logger';
import { SettingsCard } from '../settings/rows';

const PLUGINS_URL = 'https://claude.ai/plugins';

type State =
  | { status: 'idle' }
  | { status: 'busy' }
  | { status: 'done'; edition: string }
  | { status: 'error'; error: unknown };

/** Offers the Claude skill that writes `.lernpaket` files, with the steps to set it up. */
export function ClaudeSkillCard({ shareEnv }: { shareEnv?: ShareEnv }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ status: 'idle' });

  async function download() {
    setState({ status: 'busy' });
    try {
      // Loaded on demand: the guide is large and few visits need it.
      const { buildSkill } = await import('./buildSkill');
      const { blob, name, edition } = buildSkill();
      const env = shareEnv ?? browserShareEnv();
      const outcome = await shareOrDownload(blob, name, env);
      // Chromium on touch devices refuses to share ZIP files with the same error as a missing tap,
      // so another tap may never help. A download always works there.
      if (outcome === 'needsGesture') env.download(blob, name);
      setState(outcome === 'cancelled' ? { status: 'idle' } : { status: 'done', edition });
    } catch (e) {
      logger.error('building the Claude skill failed', { err: e });
      setState({ status: 'error', error: e });
    }
  }

  return (
    <SettingsCard icon="sparkles" title={t('claudeSkill.title')} hint={t('claudeSkill.hint')}>
      <button
        type="button"
        data-testid="skill-download"
        className="ka-btn ka-btn--secondary self-start"
        disabled={state.status === 'busy'}
        onClick={() => void download()}
      >
        {t('claudeSkill.download')}
      </button>
      {state.status === 'done' && (
        <p role="status" className="text-sm" data-testid="skill-done">
          {t('claudeSkill.done', { edition: state.edition })}
        </p>
      )}
      {state.status === 'error' && (
        <ActionErrorNotice error={state.error} lead={t('claudeSkill.failed')} />
      )}
      <details className="text-sm" data-testid="skill-steps">
        <summary className="cursor-pointer py-1 font-medium">{t('claudeSkill.steps')}</summary>
        <div className="flex flex-col gap-3 pt-2 text-secondary">
          <ol className="flex list-decimal flex-col gap-2 pl-5">
            <li>{t('claudeSkill.stepEnable')}</li>
            <li>
              {t('claudeSkill.stepUpload')}{' '}
              <a href={PLUGINS_URL} target="_blank" rel="noreferrer" className="ka-link">
                {t('claudeSkill.openClaude')}
              </a>
            </li>
            <li>{t('claudeSkill.stepAsk')}</li>
          </ol>
          <p>{t('claudeSkill.oldLayout')}</p>
          <p>{t('claudeSkill.account')}</p>
          <p>{t('claudeSkill.update')}</p>
        </div>
      </details>
    </SettingsCard>
  );
}
