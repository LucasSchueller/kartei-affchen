import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import de from './de.json';

export const defaultLanguage = 'de';

export const resources = { de: { translation: de } } as const;

export async function initI18n() {
  const instance = i18next.createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng: defaultLanguage,
    fallbackLng: defaultLanguage,
    interpolation: { escapeValue: false },
  });
  return instance;
}
