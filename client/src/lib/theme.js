import { useSyncExternalStore } from 'react';

/** Theme preference: 'system' (default), 'light' or 'dark'; stored in localStorage. */
export const THEMES = ['system', 'light', 'dark'];
const KEY = 'theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

function readPreference() {
  try {
    const t = localStorage.getItem(KEY);
    return THEMES.includes(t) ? t : 'system';
  } catch {
    return 'system';
  }
}

const isDark = (preference) => preference === 'dark' || (preference === 'system' && media().matches);

function apply() {
  document.documentElement.classList.toggle('dark', isDark(readPreference()));
  listeners.forEach((l) => l());
}

export function setThemePreference(preference) {
  try {
    if (preference === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, preference);
  } catch {
    /* storage unavailable: still apply for this page */
  }
  apply();
}

function subscribe(listener) {
  listeners.add(listener);
  const mq = media();
  mq.addEventListener('change', apply);
  return () => {
    listeners.delete(listener);
    mq.removeEventListener('change', apply);
  };
}

/** { preference, dark } and re-renders when either changes (including the OS setting). */
export function useTheme() {
  const preference = useSyncExternalStore(subscribe, readPreference);
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains('dark'));
  return { preference, dark };
}
