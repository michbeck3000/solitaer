export interface Settings {
  hints: boolean;
}

const KEY = 'hoefis-solitaer-settings-v1';

export const DEFAULT_SETTINGS: Settings = {
  hints: true,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const value = (JSON.parse(raw) ?? {}) as Partial<Settings>;
    return {
      hints:
        typeof value.hints === 'boolean' ? value.hints : DEFAULT_SETTINGS.hints,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode); the game still works.
  }
}
