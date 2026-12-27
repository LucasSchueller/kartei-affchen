import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LINE_SPACINGS,
  TEXT_SIZES,
  applyReadingPreference,
  writeReadingPreference,
  type ReadingPreference,
} from '@kartei/ui';
import { Segments } from '../settings/Segments';
import { loadReading, storage } from './reading';

const SAMPLE_CLASS = {
  small: 'text-sm',
  normal: 'text-base',
  large: 'text-xl',
  xlarge: 'text-2xl',
} as const satisfies Record<ReadingPreference['textSize'], string>;
const LINE_GAP = { normal: 3, wide: 5, xwide: 8 } as const satisfies Record<
  ReadingPreference['lineSpacing'],
  number
>;

/** Three little lines of text, as far apart as the choice makes them. */
function Lines({ gap }: { gap: number }) {
  return (
    <span aria-hidden="true" className="flex h-7 flex-col justify-center" style={{ gap }}>
      {[24, 24, 16].map((width, i) => (
        <span key={i} className="h-0.5 rounded-full bg-current" style={{ width }} />
      ))}
    </span>
  );
}

/** Font size and line spacing of card content, with a live sample; stored on this device only. */
export function ReadingSettings() {
  const { t } = useTranslation();
  const [value, setValue] = useState<ReadingPreference>(loadReading);
  const change = (next: ReadingPreference) => {
    setValue(next);
    applyReadingPreference(document.documentElement, next);
    writeReadingPreference(storage(), next);
  };
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('settings.reading.textSize')}</span>
        <Segments
          label={t('settings.reading.textSize')}
          value={value.textSize}
          options={TEXT_SIZES.map((size) => ({
            value: size,
            label: t(`settings.reading.size.${size}`),
            visual: (
              <span aria-hidden="true" className={`flex h-7 items-center ${SAMPLE_CLASS[size]}`}>
                {t('settings.reading.letters')}
              </span>
            ),
          }))}
          onChange={(next) => change({ ...value, textSize: next as ReadingPreference['textSize'] })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('settings.reading.lineSpacing')}</span>
        <Segments
          label={t('settings.reading.lineSpacing')}
          value={value.lineSpacing}
          options={LINE_SPACINGS.map((spacing) => ({
            value: spacing,
            label: t(`settings.reading.spacing.${spacing}`),
            visual: <Lines gap={LINE_GAP[spacing]} />,
          }))}
          onChange={(next) =>
            change({ ...value, lineSpacing: next as ReadingPreference['lineSpacing'] })
          }
        />
      </div>
      <figure
        className="ka-reading rounded-ka-m bg-primary-soft m-0 p-4"
        data-testid="reading-sample"
      >
        <figcaption className="text-sm text-muted">{t('settings.reading.sampleLabel')}</figcaption>
        <div className="markdown">
          <p>{t('settings.reading.sample')}</p>
        </div>
      </figure>
    </>
  );
}
