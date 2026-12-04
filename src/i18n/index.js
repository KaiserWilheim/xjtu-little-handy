import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { DEFAULT_LOCALE, LOCALE_STORAGE_KEY } from '../config';
import en from './en';
import zh from './zh';

const DICTIONARIES = { zh, en };
const I18nContext = createContext(null);

function interpolate(template, params) {
  return String(template).replace(/\{\{(\w+)\}\}/g, (_, key) =>
    params[key] === undefined || params[key] === null ? `{{${key}}}` : String(params[key]),
  );
}

export function I18nProvider({ children }) {
  const [locale, setLocaleState] = useState(DEFAULT_LOCALE);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(LOCALE_STORAGE_KEY)
      .then((saved) => {
        if (alive && saved && DICTIONARIES[saved]) setLocaleState(saved);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const setLocale = useCallback(async (nextLocale) => {
    if (!DICTIONARIES[nextLocale]) return;
    setLocaleState(nextLocale);
    try {
      await AsyncStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
    } catch {
      // Locale persistence is best-effort; the UI still switches for this session.
    }
  }, []);

  const t = useCallback(
    (key, params = {}) => {
      const dictionary = DICTIONARIES[locale] || zh;
      const template = dictionary[key] ?? zh[key] ?? key;
      return interpolate(template, params);
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}
