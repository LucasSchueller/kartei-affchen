import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { CardTypeDefinition } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { cardTypeRegistry } from '../card-types/registry';
import { cardTypeIcon } from '../card-types/registry';
import { BackLink } from '../settings/BackLink';
import { Segments } from '../settings/Segments';
import { SettingsShell } from '../settings/SettingsShell';
import { CreateOwn } from './CreateOwn';
import { DemoCard } from './DemoCard';
import { examplesFor } from './examples';

function Neighbour({ def, back }: { def: CardTypeDefinition<unknown>; back?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link
      to="/einstellungen/kartentypen/$typeId"
      params={{ typeId: def.id }}
      className={`ka-link inline-flex min-h-11 items-center gap-2 no-underline${back ? '' : ' ml-auto'}`}
    >
      {back && <Icon name="left" size={16} />}
      <Icon name={cardTypeIcon(def.icon)} size={18} />
      {t(def.labelKey)}
      {!back && <Icon name="chevron" size={16} />}
    </Link>
  );
}

function TypeDemo({ def }: { def: CardTypeDefinition<unknown> }) {
  const { t } = useTranslation();
  const examples = examplesFor(def.id);
  const [variant, setVariant] = useState(0);
  const example = examples[variant];
  const types = cardTypeRegistry.list();
  const at = types.findIndex((d) => d.id === def.id);
  const previous = types[at - 1];
  const next = types[at + 1];
  const text = `demo.types.${def.id}`;
  return (
    <SettingsShell
      title={t(def.labelKey)}
      intro={t(`${text}.what`)}
      back={<BackLink to="/einstellungen/kartentypen" label={t('demo.back')} />}
    >
      {example && (
        <section className="flex flex-col gap-3">
          <h3 className="font-semibold">{t('demo.example')}</h3>
          {examples.length > 1 && (
            <Segments
              label={t('demo.variant')}
              options={examples.map((e, i) => ({ value: String(i), label: e.label ?? '' }))}
              value={String(variant)}
              onChange={(value) => setVariant(Number(value))}
            />
          )}
          <DemoCard key={variant} def={def} fields={example.fields} />
        </section>
      )}
      <dl className="ka-card flex flex-col gap-4 p-4">
        {(['goodFor', 'tip'] as const).map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <dt className="font-semibold">{t(`demo.${key}`)}</dt>
            <dd className="text-secondary">{t(`${text}.${key}`)}</dd>
          </div>
        ))}
      </dl>
      <CreateOwn typeId={def.id} />
      <nav aria-label={t('demo.more')} className="flex flex-wrap justify-between gap-2">
        {previous && <Neighbour def={previous} back />}
        {next && <Neighbour def={next} />}
      </nav>
    </SettingsShell>
  );
}

/** `/einstellungen/kartentypen/$typeId`: what a card type is for, with an example to try out. */
export function CardTypeDemoPage() {
  const { t } = useTranslation();
  const { typeId } = useParams({ from: '/einstellungen/kartentypen/$typeId' });
  const def = cardTypeRegistry.get(typeId);
  if (!def) {
    return (
      <SettingsShell
        title={t('demo.title')}
        back={<BackLink to="/einstellungen/kartentypen" label={t('demo.back')} />}
      >
        <p>{t('demo.unknown')}</p>
      </SettingsShell>
    );
  }
  return <TypeDemo key={def.id} def={def} />;
}
