export interface Stats {
  played: number;
  won: number;
  bestTimeMs: number | null;
  currentStreak: number;
  bestStreak: number;
}

const KEY = 'hoefis-solitaer-stats-v1';

export const EMPTY_STATS: Stats = {
  played: 0,
  won: 0,
  bestTimeMs: null,
  currentStreak: 0,
  bestStreak: 0,
};

function sanitize(value: unknown): Stats {
  const stats = (value ?? {}) as Partial<Stats>;
  const num = (n: unknown): number =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;

  return {
    played: num(stats.played),
    won: num(stats.won),
    bestTimeMs:
      typeof stats.bestTimeMs === 'number' &&
      Number.isFinite(stats.bestTimeMs) &&
      stats.bestTimeMs > 0
        ? Math.floor(stats.bestTimeMs)
        : null,
    currentStreak: num(stats.currentStreak),
    bestStreak: num(stats.bestStreak),
  };
}

export function loadStats(): Stats {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY_STATS };
    return sanitize(JSON.parse(raw));
  } catch {
    return { ...EMPTY_STATS };
  }
}

export function saveStats(stats: Stats): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    // Storage may be unavailable (private mode); the game still works.
  }
}

export function recordDeal(stats: Stats): Stats {
  return { ...stats, played: stats.played + 1 };
}

export function recordAbandon(stats: Stats): Stats {
  return stats.currentStreak === 0 ? stats : { ...stats, currentStreak: 0 };
}

export function recordWin(stats: Stats, timeMs: number): Stats {
  const bestTimeMs =
    stats.bestTimeMs === null || timeMs < stats.bestTimeMs
      ? Math.floor(timeMs)
      : stats.bestTimeMs;
  const currentStreak = stats.currentStreak + 1;
  return {
    played: stats.played,
    won: stats.won + 1,
    bestTimeMs,
    currentStreak,
    bestStreak: Math.max(stats.bestStreak, currentStreak),
  };
}

export function winRate(stats: Stats): number {
  if (stats.played === 0) return 0;
  return Math.round((stats.won / stats.played) * 100);
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds)}`
    : `${minutes}:${two(seconds)}`;
}
