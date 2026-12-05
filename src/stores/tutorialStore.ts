import { create } from 'zustand';
import { CubieData, checkCubeSolved } from '../store';
import { SkillLevel, MAX_BEGINNER_GUIDED_SOLVES } from './gameStore';
import { MoveToken, TutorialPlan, computeNextLBLPlan } from '../utils/cubeSolver';
import { PuzzleShapeId } from '../types/puzzle';

interface TutorialStoreState {
  tutorialEnabledForSolve: boolean;
  usedTutorialInCurrentSolve: boolean;
  autoTriggeredAt60s: boolean;
  activePlan: TutorialPlan | null;

  initForVerifiedScramble: (
    cubies: CubieData[],
    skillLevel: SkillLevel,
    beginnerGuidedSolvesUsed: number,
    currentShape: PuzzleShapeId
  ) => void;
  enableTutorial: (cubies: CubieData[], isAuto60s?: boolean) => void;
  disableTutorial: () => void;
  toggleCoach: (cubies: CubieData[]) => void;
  syncWithMove: (cubies: CubieData[], performedToken: MoveToken | null) => void;
  clearTutorial: () => void;
}

export const useTutorialStore = create<TutorialStoreState>((set, get) => ({
  tutorialEnabledForSolve: false,
  usedTutorialInCurrentSolve: false,
  autoTriggeredAt60s: false,
  activePlan: null,

  initForVerifiedScramble: (cubies, skillLevel, beginnerGuidedSolvesUsed, currentShape) => {
    if (currentShape !== 'cube3x3') {
      set({
        tutorialEnabledForSolve: false,
        usedTutorialInCurrentSolve: false,
        autoTriggeredAt60s: false,
        activePlan: null,
      });
      return;
    }

    const shouldAutoEnable =
      skillLevel === 'beginner' && beginnerGuidedSolvesUsed < MAX_BEGINNER_GUIDED_SOLVES;

    if (shouldAutoEnable) {
      const plan = computeNextLBLPlan(cubies);
      set({
        tutorialEnabledForSolve: true,
        usedTutorialInCurrentSolve: true,
        autoTriggeredAt60s: false,
        activePlan: plan,
      });
    } else {
      set({
        tutorialEnabledForSolve: false,
        usedTutorialInCurrentSolve: false,
        autoTriggeredAt60s: false,
        activePlan: null,
      });
    }
  },

  enableTutorial: (cubies, isAuto60s = false) => {
    if (checkCubeSolved(cubies)) return;
    const plan = computeNextLBLPlan(cubies);
    set((state) => ({
      tutorialEnabledForSolve: true,
      usedTutorialInCurrentSolve: true,
      autoTriggeredAt60s: isAuto60s ? true : state.autoTriggeredAt60s,
      activePlan: plan,
    }));
  },

  disableTutorial: () => {
    set({
      tutorialEnabledForSolve: false,
    });
  },

  toggleCoach: (cubies) => {
    const { tutorialEnabledForSolve } = get();
    if (tutorialEnabledForSolve) {
      set({ tutorialEnabledForSolve: false });
    } else {
      if (checkCubeSolved(cubies)) return;
      const plan = computeNextLBLPlan(cubies);
      set({
        tutorialEnabledForSolve: true,
        usedTutorialInCurrentSolve: true,
        activePlan: plan,
      });
    }
  },

  syncWithMove: (cubies, performedToken) => {
    const { tutorialEnabledForSolve, activePlan } = get();
    if (!tutorialEnabledForSolve) return;

    if (checkCubeSolved(cubies)) {
      set({ activePlan: null });
      return;
    }

    if (
      activePlan &&
      performedToken &&
      activePlan.moves[activePlan.currentIndex] === performedToken
    ) {
      const nextIndex = activePlan.currentIndex + 1;
      if (nextIndex < activePlan.moves.length) {
        set({
          activePlan: {
            ...activePlan,
            currentIndex: nextIndex,
          },
        });
        return;
      }
    }

    const recomputed = computeNextLBLPlan(cubies);
    set({ activePlan: recomputed });
  },

  clearTutorial: () => {
    set({
      tutorialEnabledForSolve: false,
      usedTutorialInCurrentSolve: false,
      autoTriggeredAt60s: false,
      activePlan: null,
    });
  },
}));
