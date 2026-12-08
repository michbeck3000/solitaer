import type { Card, GameState } from './engine';
import { SUITS } from './engine';

const KEY = 'hoefis-solitaer-save-v1';
const VERSION = 1;

export interface SavedGame {
  version: number;
  state: GameState;
  history: GameState[];
  elapsedMs: number;
}

function isCard(value: unknown): value is Card {
  if (!value || typeof value !== 'object') return false;
  const card = value as Partial<Card>;
  return (
    typeof card.id === 'string' &&
    SUITS.includes(card.suit as (typeof SUITS)[number]) &&
    typeof card.rank === 'number' &&
    card.rank >= 1 &&
    card.rank <= 13 &&
    typeof card.faceUp === 'boolean'
  );
}

function isPile(value: unknown): value is Card[] {
  return Array.isArray(value) && value.every(isCard);
}

function isState(value: unknown): value is GameState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<GameState>;
  return (
    Array.isArray(state.tableau) &&
    state.tableau.length === 7 &&
    state.tableau.every(isPile) &&
    Array.isArray(state.foundations) &&
    state.foundations.length === 4 &&
    state.foundations.every(isPile) &&
    isPile(state.stock) &&
    isPile(state.waste) &&
    (state.status === 'playing' || state.status === 'won') &&
    typeof state.moves === 'number'
  );
}

export function loadGame(): SavedGame | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<SavedGame>;
    if (data.version !== VERSION || !isState(data.state)) return null;
    if (!Array.isArray(data.history) || !data.history.every(isState)) {
      return null;
    }
    const elapsedMs =
      typeof data.elapsedMs === 'number' && Number.isFinite(data.elapsedMs)
        ? Math.max(0, data.elapsedMs)
        : 0;
    return {
      version: VERSION,
      state: data.state,
      history: data.history,
      elapsedMs,
    };
  } catch {
    return null;
  }
}

export function saveGame(
  state: GameState,
  history: GameState[],
  elapsedMs: number,
): void {
  try {
    const data: SavedGame = {
      version: VERSION,
      state,
      history,
      elapsedMs: Math.max(0, Math.floor(elapsedMs)),
    };
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Storage may be unavailable; ignore.
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
