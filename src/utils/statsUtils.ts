import { SolveRecord } from '../stores/gameStore';

/**
 * Returns the WCA effective solve time in ms, or Infinity for DNF.
 */
export function getEffectiveTimeMs(solve: SolveRecord): number {
  if (solve.penalty === 'DNF') return Infinity;
  if (solve.penalty === '+2') return solve.timeMs + 2000;
  return solve.timeMs;
}

export function getOfficialSolves(solves: SolveRecord[]): SolveRecord[] {
  return solves.filter((s) => !s.isPractice);
}

/**
 * Calculates WCA Average of N (e.g. Ao5, Ao12) from the most recent N official solves.
 * Drops the single best and single worst times in the window and averages the rest.
 * Returns null if fewer than N official solves exist, or 'DNF' if >= 2 DNFs exist in the window.
 */
export function calculateAverageOfN(solves: SolveRecord[], n: number): number | 'DNF' | null {
  const official = getOfficialSolves(solves);
  if (official.length < n) return null;
  const windowSolves = official.slice(0, n);
  const times = windowSolves.map(getEffectiveTimeMs);

  const dnfCount = times.filter(t => t === Infinity).length;
  if (dnfCount >= 2) return 'DNF';

  const sorted = [...times].sort((a, b) => a - b);
  // Drop best (index 0) and worst (index n - 1)
  const trimmed = sorted.slice(1, n - 1);
  const sum = trimmed.reduce((acc, t) => acc + t, 0);
  return Math.round(sum / trimmed.length);
}

/**
 * Returns the lowest non-DNF official solve time in ms, or null if no valid official solves exist.
 */
export function calculateBestTime(solves: SolveRecord[]): number | null {
  const official = getOfficialSolves(solves);
  const validTimes = official.map(getEffectiveTimeMs).filter(t => t !== Infinity);
  if (validTimes.length === 0) return null;
  return Math.min(...validTimes);
}

/**
 * Returns the overall session mean of all valid (non-DNF) official solves.
 */
export function calculateSessionMean(solves: SolveRecord[]): number | null {
  const official = getOfficialSolves(solves);
  const validTimes = official.map(getEffectiveTimeMs).filter(t => t !== Infinity);
  if (validTimes.length === 0) return null;
  const sum = validTimes.reduce((acc, t) => acc + t, 0);
  return Math.round(sum / validTimes.length);
}

/**
 * Calculates Turns Per Second (TPS)
 */
export function calculateTPS(moves: number, timeMs: number): string {
  if (timeMs <= 0 || moves <= 0) return '0.00';
  return (moves / (timeMs / 1000)).toFixed(2);
}
