import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LINE_SPACINGS,
  TEXT_SIZES,
  applyReadingPreference,
  writeReadingPreference,
  type ReadingPreference,
} from '@kartei/ui';
import { loadReading, storage } from './reading';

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
    <div className="flex flex-col gap-3">
      <h3 className="font-medium">{t('settings.reading.title')}</h3>
      <p className="text-sm text-muted">{t('settings.reading.hint')}</p>
      <label className="flex flex-col gap-1">
        {t('settings.reading.textSize')}
        <select
          className="ka-input"
          value={value.textSize}
          onChange={(e) =>
            change({ ...value, textSize: e.target.value as ReadingPreference['textSize'] })
          }
        >
          {TEXT_SIZES.map((size) => (
            <option key={size} value={size}>
              {t(`settings.reading.size.${size}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        {t('settings.reading.lineSpacing')}
        <select
          className="ka-input"
          value={value.lineSpacing}
          onChange={(e) =>
            change({ ...value, lineSpacing: e.target.value as ReadingPreference['lineSpacing'] })
          }
        >
          {LINE_SPACINGS.map((spacing) => (
            <option key={spacing} value={spacing}>
              {t(`settings.reading.spacing.${spacing}`)}
            </option>
          ))}
        </select>
      </label>
      <figure className="ka-card ka-reading m-0 p-4" data-testid="reading-sample">
        <figcaption className="text-sm text-muted">{t('settings.reading.sampleLabel')}</figcaption>
        <div className="markdown">
          <p>{t('settings.reading.sample')}</p>
        </div>
      </figure>
    </div>
  );
}
