import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';
import es from './locales/es.json';
import tr from './locales/tr.json';

export const SUPPORTED_LANGUAGES = ['tr', 'en', 'es'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const LANGUAGE_STORAGE_KEY = 'hark.appLanguage';

function isSupportedLanguage(lang: string | null | undefined): lang is SupportedLanguage {
  return lang === 'tr' || lang === 'en' || lang === 'es';
}

export function detectDeviceLanguage(): SupportedLanguage {
  const locales = Localization.getLocales();
  const primaryCode = locales[0]?.languageCode?.toLowerCase();
  if (isSupportedLanguage(primaryCode)) {
    return primaryCode;
  }
  return 'en';
}

const resources = {
  tr: { translation: tr },
  en: { translation: en },
  es: { translation: es },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: detectDeviceLanguage(),
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

// Hydrate persisted user language preference if previously saved
void AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)
  .then((savedLang) => {
    if (isSupportedLanguage(savedLang) && savedLang !== i18n.language) {
      return i18n.changeLanguage(savedLang);
    }
    return undefined;
  })
  .catch(() => {
    // Ignore storage read errors; device language fallback remains active
  });

export async function setAppLanguage(lang: SupportedLanguage): Promise<void> {
  await i18n.changeLanguage(lang);
  try {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage write errors
  }
}

export default i18n;
