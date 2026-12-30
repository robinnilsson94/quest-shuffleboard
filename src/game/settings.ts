import type { Wax } from '../physics/spec';
import type { Level } from './ai';

export interface Settings {
  table: number;
  wax: Wax;
  level: Level;
  /** Sidan av bordet där Kim står, sett från skjutänden. */
  side: 'vänster' | 'höger';
  target: 7 | 15 | 21;
}

const KEY = 'quest-shuffleboard';
export const DEFAULTS: Settings = { table: 1, wax: 'normalt', level: 'lätt', side: 'höger', target: 15 };

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const settings = { ...DEFAULTS, ...saved };
    return settings.table in [0, 1, 2, 3] ? settings : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* privat läge: gäller bara den här gången */ }
}
