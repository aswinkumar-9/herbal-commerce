// The light and dark switch in the website (ADR 0036): every switch on the
// page shows the same choice, and so does another tab once one changes it.
// The server can't know a device's choice, so the page is made as "Auto";
// the first step in <head> has already shown the right colours, and the
// switch catches up as the page comes to life.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  THEME_KEY,
  applyThemeChoice,
  deviceStorage,
  readThemeChoice,
  saveThemeChoice,
} from '@herbal/design';
import type { ThemeChoice } from '@herbal/design';

const listeners = new Set<() => void>();
// A choice this page made, which holds even where storage is blocked.
let chosen: ThemeChoice | undefined;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const fromAnotherTab = (event: StorageEvent): void => {
    if (event.key === THEME_KEY || event.key === null) {
      chosen = undefined;
      applyThemeChoice(document.documentElement, current());
      listener();
    }
  };
  addEventListener('storage', fromAnotherTab);
  return () => {
    listeners.delete(listener);
    removeEventListener('storage', fromAnotherTab);
  };
}

// The device's setting each of the browser bar's colours in <head> is for
// (root.tsx).
export const DEVICE_THEME = {
  light: '(prefers-color-scheme: light)',
  dark: '(prefers-color-scheme: dark)',
} as const;

// The browser's bar takes the page's colour: as the device is set, or the
// theme the switch chose. Each colour says which theme it is for.
function showBarColour(choice: ThemeChoice): void {
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"][data-for]',
  )) {
    const theme = meta.dataset['for'] === 'dark' ? 'dark' : 'light';
    meta.media =
      choice === 'system'
        ? DEVICE_THEME[theme]
        : choice === theme
          ? 'all'
          : 'not all';
  }
}

const current = (): ThemeChoice => chosen ?? readThemeChoice(deviceStorage());
const onTheServer = (): ThemeChoice => 'system';

export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribe, current, onTheServer);
  useEffect(() => showBarColour(choice), [choice]);
  const choose = useCallback((next: ThemeChoice) => {
    chosen = next;
    saveThemeChoice(deviceStorage(), next);
    applyThemeChoice(document.documentElement, next);
    for (const listener of listeners) {
      listener();
    }
  }, []);
  return [choice, choose];
}

// For tests: forget this page's choice.
export function forgetThemeChoice(): void {
  chosen = undefined;
}
