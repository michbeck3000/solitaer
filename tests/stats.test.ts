import { describe, expect, it } from 'vitest';
import {
  EMPTY_STATS,
  formatDuration,
  recordAbandon,
  recordDeal,
  recordWin,
  winRate,
} from '../src/game/stats';

describe('Statistik', () => {
  it('zählt Spiele und Siege', () => {
    let stats = { ...EMPTY_STATS };
    stats = recordDeal(stats);
    expect(stats.played).toBe(1);

    stats = recordWin(stats, 125_000);
    expect(stats.won).toBe(1);
    expect(stats.bestTimeMs).toBe(125_000);
    expect(stats.currentStreak).toBe(1);
    expect(stats.bestStreak).toBe(1);
    expect(winRate(stats)).toBe(100);

    stats = recordWin(stats, 95_000);
    expect(stats.bestTimeMs).toBe(95_000);
    expect(stats.currentStreak).toBe(2);

    stats = recordAbandon(stats);
    expect(stats.currentStreak).toBe(0);
    expect(stats.bestStreak).toBe(2);
  });

  it('formatiert Zeiten lesbar', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
  });
});
