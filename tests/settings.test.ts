import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from '../src/game/settings';

const KEY = 'hoefis-solitaer-settings-v1';
const store = new Map<string, string>();

const memoryStorage: Storage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => {
    store.set(key, value);
  },
  removeItem: (key) => {
    store.delete(key);
  },
  clear: () => store.clear(),
  key: (index) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  },
};

describe('Einstellungen', () => {
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', memoryStorage);
  });

  it('hat Zugtipps standardmäßig an', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.hints).toBe(true);
  });

  it('speichert das Abschalten der Zugtipps', () => {
    saveSettings({ hints: false });
    expect(loadSettings()).toEqual({ hints: false });
  });

  it('fällt bei defekten Daten auf die Vorgaben zurück', () => {
    store.set(KEY, 'kein json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    store.set(KEY, JSON.stringify({ hints: 'ja' }));
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});
