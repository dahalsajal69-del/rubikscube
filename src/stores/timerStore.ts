import { create } from 'zustand';
import { playInspectionBeep } from '../utils/sound';

export type TimerState = 'idle' | 'inspection' | 'holding' | 'ready' | 'running' | 'stopped';

interface TimerStore {
  state: TimerState;
  timeMs: number;
  inspectionTimeMs: number;
  inspectionTotalSec: number;
  inspectionPenalty: '+2' | 'DNF' | undefined;
  startTime: number;
  inspectionStartTime: number;
  intervalId: ReturnType<typeof setInterval> | null;
  holdTimeoutId: ReturnType<typeof setTimeout> | null;
  beep8Played: boolean;
  beep12Played: boolean;

  startInspection: (seconds: number) => void;
  startHold: () => void;
  releaseHold: () => boolean; // returns true if timer started
  cancelHold: () => void;
  startTimer: () => void;
  stopTimer: () => void;
  resetTimer: () => void;
  updateTime: () => void;
}

export const useTimerStore = create<TimerStore>((set, get) => ({
  state: 'idle',
  timeMs: 0,
  inspectionTimeMs: 15000,
  inspectionTotalSec: 15,
  inspectionPenalty: undefined,
  startTime: 0,
  inspectionStartTime: 0,
  intervalId: null,
  holdTimeoutId: null,
  beep8Played: false,
  beep12Played: false,

  startInspection: (seconds) => {
    const { intervalId, holdTimeoutId } = get();
    if (intervalId) clearInterval(intervalId);
    if (holdTimeoutId) clearTimeout(holdTimeoutId);

    if (seconds <= 0) {
      set({
        state: 'idle',
        timeMs: 0,
        inspectionTimeMs: 0,
        inspectionPenalty: undefined,
        intervalId: null,
      });
      return;
    }

    const now = performance.now();
    const newInterval = setInterval(() => get().updateTime(), 25);

    set({
      state: 'inspection',
      timeMs: 0,
      inspectionTimeMs: seconds * 1000,
      inspectionTotalSec: seconds,
      inspectionPenalty: undefined,
      inspectionStartTime: now,
      intervalId: newInterval,
      beep8Played: false,
      beep12Played: false,
    });
  },

  startHold: () => {
    const current = get().state;
    if (current !== 'idle' && current !== 'inspection') return;

    const existingHold = get().holdTimeoutId;
    if (existingHold) clearTimeout(existingHold);

    set({ state: 'holding' });

    const holdTimeoutId = setTimeout(() => {
      if (get().state === 'holding') {
        playInspectionBeep(false);
        set({ state: 'ready', holdTimeoutId: null });
      }
    }, 300);

    set({ holdTimeoutId });
  },

  releaseHold: () => {
    const { state, holdTimeoutId, inspectionStartTime, inspectionTotalSec } = get();
    if (holdTimeoutId) clearTimeout(holdTimeoutId);

    if (state === 'ready') {
      get().startTimer();
      return true;
    }

    if (state === 'holding') {
      // Released too early: return to inspection if inspection was active, else idle
      const wasInspecting = inspectionStartTime > 0 && inspectionTotalSec > 0;
      set({
        state: wasInspecting ? 'inspection' : 'idle',
        holdTimeoutId: null,
      });
    }
    return false;
  },

  cancelHold: () => {
    const { holdTimeoutId, inspectionStartTime, inspectionTotalSec } = get();
    if (holdTimeoutId) clearTimeout(holdTimeoutId);
    const wasInspecting = inspectionStartTime > 0 && inspectionTotalSec > 0;
    set({
      state: wasInspecting ? 'inspection' : 'idle',
      holdTimeoutId: null,
    });
  },

  startTimer: () => {
    if (get().state === 'running') return;
    const now = performance.now();

    const oldInterval = get().intervalId;
    if (oldInterval) clearInterval(oldInterval);
    const holdTimeoutId = get().holdTimeoutId;
    if (holdTimeoutId) clearTimeout(holdTimeoutId);

    const intervalId = setInterval(() => get().updateTime(), 10);

    set({
      state: 'running',
      startTime: now,
      inspectionStartTime: 0,
      timeMs: 0,
      intervalId,
      holdTimeoutId: null,
    });
  },

  updateTime: () => {
    const { state, startTime, inspectionStartTime, inspectionTotalSec, beep8Played, beep12Played } = get();
    const now = performance.now();

    if (state === 'running') {
      set({ timeMs: Math.max(0, now - startTime) });
    } else if (state === 'inspection' || state === 'holding' || state === 'ready') {
      if (inspectionStartTime <= 0) return;
      const elapsedSec = Math.max(0, (now - inspectionStartTime) / 1000);
      const remainingMs = Math.max(0, inspectionTotalSec * 1000 - (now - inspectionStartTime));

      if (elapsedSec >= 8 && !beep8Played && inspectionTotalSec >= 15) {
        playInspectionBeep(false);
        set({ beep8Played: true });
      }
      if (elapsedSec >= 12 && !beep12Played && inspectionTotalSec >= 15) {
        playInspectionBeep(true);
        set({ beep12Played: true });
      }

      let penalty: '+2' | 'DNF' | undefined = undefined;
      if (elapsedSec >= inspectionTotalSec + 2) {
        penalty = 'DNF';
      } else if (elapsedSec >= inspectionTotalSec) {
        penalty = '+2';
      }

      set({ inspectionTimeMs: remainingMs, inspectionPenalty: penalty });
    }
  },

  stopTimer: () => {
    const { state, intervalId, holdTimeoutId } = get();
    if (state !== 'running') return;

    if (intervalId) clearInterval(intervalId);
    if (holdTimeoutId) clearTimeout(holdTimeoutId);

    const finalTime = Math.max(0, performance.now() - get().startTime);

    set({
      state: 'stopped',
      intervalId: null,
      holdTimeoutId: null,
      timeMs: finalTime,
      inspectionStartTime: 0,
    });
  },

  resetTimer: () => {
    const { intervalId, holdTimeoutId } = get();
    if (intervalId) clearInterval(intervalId);
    if (holdTimeoutId) clearTimeout(holdTimeoutId);
    set({
      state: 'idle',
      timeMs: 0,
      inspectionTimeMs: 15000,
      inspectionPenalty: undefined,
      inspectionStartTime: 0,
      intervalId: null,
      holdTimeoutId: null,
      beep8Played: false,
      beep12Played: false,
    });
  },
}));

// Utility to format time
export function formatTime(ms: number, penalty?: '+2' | 'DNF'): string {
  if (penalty === 'DNF' || ms === Infinity || !Number.isFinite(ms)) return 'DNF';
  const safeMs = Math.max(0, ms);
  const effectiveMs = penalty === '+2' ? safeMs + 2000 : safeMs;
  const totalSeconds = Math.floor(effectiveMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const fractions = Math.floor((effectiveMs % 1000) / 10);

  const suffix = penalty === '+2' ? '+' : '';
  if (minutes > 0) {
    return `${minutes}:${seconds.toString().padStart(2, '0')}.${fractions.toString().padStart(2, '0')}${suffix}`;
  }
  return `${seconds}.${fractions.toString().padStart(2, '0')}${suffix}`;
}
