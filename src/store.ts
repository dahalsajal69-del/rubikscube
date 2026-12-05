import { create } from 'zustand';
import * as THREE from 'three';
import { generateScrambleForShape, parseScramble } from './utils/scrambler';
import { generateSecureId } from './utils/security';
import { PuzzleShapeId } from './types/puzzle';

export interface CubieData {
  id: number;
  matrix: THREE.Matrix4;
  initialPosition: THREE.Vector3;
}

export interface SolveSummaryData {
  solveId: string;
  timeMs: number;
  moves: number;
  tps: string;
  pointsEarned: number;
  isNewPB: boolean;
  shapeId: PuzzleShapeId;
  scramble: string;
  penalty?: '+2' | 'DNF';
  isPractice?: boolean;
}

interface RotationMove {
  axis: 'x' | 'y' | 'z';
  slice: number;
  dir: 1 | -1;
}

interface CubeState {
  currentShape: PuzzleShapeId;
  cubies: CubieData[];
  activeRotation: {
    axis: 'x' | 'y' | 'z';
    slice: number;
    dir: 1 | -1;
    angle: number;
    targetAngle: number;
    isUndo?: boolean;
  } | null;
  rotationQueue: RotationMove[];
  moveHistory: RotationMove[];
  isScrambling: boolean;
  scrambleVerified: boolean;
  activeScrambleId: string | null;
  rewardClaimed: boolean;
  claimedScrambleIds: string[];
  isDragging: boolean;
  isSolved: boolean;
  moveCount: number;
  lastMoveSeq: number;
  lastMoveAxis: 'x' | 'y' | 'z' | null;
  lastMoveSlice: number;
  lastMoveDir: 1 | -1;
  currentScramble: string;
  lastPointsEarned: number;
  lastSolveSummary: SolveSummaryData | null;
  resetSignal: number;

  setShape: (shape: PuzzleShapeId) => void;
  setIsDragging: (val: boolean) => void;
  startRotation: (axis: 'x' | 'y' | 'z', slice: number, dir: 1 | -1, immediate?: boolean, isUndo?: boolean) => void;
  undoMove: () => void;
  updateRotationAngle: (angle: number) => void;
  finalizeRotation: () => void;
  recordMove: () => void;
  markScrambleVerified: () => void;
  claimSolveReward: () => boolean;
  setSolved: (solved: boolean) => void;
  setLastSolveSummary: (summary: SolveSummaryData | null) => void;
  scramble: () => void;
  processQueue: () => void;
  reset: () => void;
  checkSolved: () => void;
}

const getInitialCubies = (): CubieData[] => {
  const cubies: CubieData[] = [];
  let id = 0;
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const matrix = new THREE.Matrix4().makeTranslation(x, y, z);
        cubies.push({
          id: id++,
          matrix,
          initialPosition: new THREE.Vector3(x, y, z),
        });
      }
    }
  }
  return cubies;
};

const snapMatrix = (matrix: THREE.Matrix4) => {
  const elements = matrix.elements;
  for (let i = 0; i < 16; i++) {
    elements[i] = Math.round(elements[i]);
  }
  return matrix;
};

export const checkCubeSolved = (cubies: CubieData[]): boolean => {
  const faceChecks = [
    { axis: 'x', val: 1 },
    { axis: 'x', val: -1 },
    { axis: 'y', val: 1 },
    { axis: 'y', val: -1 },
    { axis: 'z', val: 1 },
    { axis: 'z', val: -1 },
  ];

  for (const check of faceChecks) {
    const faceCubies = cubies.filter((c) => {
      const pos = new THREE.Vector3().setFromMatrixPosition(c.matrix);
      return Math.round(pos[check.axis as 'x' | 'y' | 'z']) === check.val;
    });

    if (faceCubies.length !== 9) return false;

    const axisVec = new THREE.Vector3();
    axisVec[check.axis as 'x' | 'y' | 'z'] = check.val;

    let firstInitialDir: THREE.Vector3 | null = null;

    for (const c of faceCubies) {
      const rotMat = new THREE.Matrix4().extractRotation(c.matrix);
      const invRot = rotMat.invert();
      const initialDir = axisVec.clone().applyMatrix4(invRot).round();

      if (!firstInitialDir) {
        firstInitialDir = initialDir;
      } else if (!initialDir.equals(firstInitialDir)) {
        return false;
      }
    }
  }

  return true;
};

export const useStore = create<CubeState>((set, get) => ({
  currentShape: 'cube3x3',
  cubies: getInitialCubies(),
  activeRotation: null,
  rotationQueue: [],
  moveHistory: [],
  isScrambling: false,
  scrambleVerified: false,
  activeScrambleId: null,
  rewardClaimed: false,
  claimedScrambleIds: [],
  isDragging: false,
  isSolved: true,
  moveCount: 0,
  lastMoveSeq: 0,
  lastMoveAxis: null,
  lastMoveSlice: 0,
  lastMoveDir: 1,
  currentScramble: '',
  lastPointsEarned: 0,
  lastSolveSummary: null,
  resetSignal: 0,

  setShape: (shape: PuzzleShapeId) => {
    set((state) => ({
      currentShape: shape,
      isSolved: true,
      moveCount: 0,
      lastMoveSeq: 0,
      lastMoveAxis: null,
      lastMoveSlice: 0,
      lastMoveDir: 1,
      currentScramble: '',
      activeRotation: null,
      rotationQueue: [],
      moveHistory: [],
      isScrambling: false,
      scrambleVerified: false,
      activeScrambleId: null,
      rewardClaimed: false,
      lastSolveSummary: null,
      cubies: getInitialCubies(),
      resetSignal: state.resetSignal + 1,
    }));
  },

  setIsDragging: (val) => set({ isDragging: val }),

  recordMove: () =>
    set((state) => {
      if (state.isScrambling || !state.scrambleVerified || state.isSolved) {
        return state;
      }
      return { moveCount: state.moveCount + 1 };
    }),

  markScrambleVerified: () =>
    set((state) => {
      if (!state.activeScrambleId) return state;
      return {
        isScrambling: false,
        scrambleVerified: true,
        moveCount: 0,
        isSolved: false,
      };
    }),

  claimSolveReward: () => {
    const state = get();
    if (
      !state.scrambleVerified ||
      !state.activeScrambleId ||
      state.rewardClaimed ||
      state.claimedScrambleIds.includes(state.activeScrambleId)
    ) {
      return false;
    }

    const updatedClaimed = [
      state.activeScrambleId,
      ...state.claimedScrambleIds.slice(0, 99),
    ];
    set({
      rewardClaimed: true,
      claimedScrambleIds: updatedClaimed,
    });
    return true;
  },

  setSolved: (solved: boolean) => {
    if (!solved) {
      set({ isSolved: false });
      return;
    }
    const state = get();
    if (!state.scrambleVerified || state.isScrambling || state.moveCount < 1) {
      return;
    }
    set({ isSolved: true });
  },

  setLastSolveSummary: (summary) => set({ lastSolveSummary: summary }),

  startRotation: (axis, slice, dir, immediate = false, isUndo = false) => {
    const state = get();
    if (state.activeRotation && !immediate) return;
    const canFreePlay = !state.activeScrambleId && !state.isScrambling && !state.lastSolveSummary;
    const canVerifiedTurn = state.scrambleVerified && !state.isSolved && !state.isScrambling;
    if (!state.isScrambling && !canFreePlay && !canVerifiedTurn) return;

    const targetAngle = (dir * Math.PI) / 2;

    if (!state.isScrambling && state.scrambleVerified && !isUndo) {
      set((s) => ({
        moveHistory: [...s.moveHistory, { axis, slice, dir }],
      }));
    }

    if (immediate) {
      set({ activeRotation: { axis, slice, dir, angle: targetAngle, targetAngle, isUndo } });
      get().finalizeRotation();
    } else {
      set({ activeRotation: { axis, slice, dir, angle: 0, targetAngle, isUndo } });
    }
  },

  undoMove: () => {
    const state = get();
    if (
      state.activeRotation ||
      state.isScrambling ||
      !state.scrambleVerified ||
      state.isSolved ||
      state.moveHistory.length === 0
    ) {
      return;
    }
    const last = state.moveHistory[state.moveHistory.length - 1];
    set({ moveHistory: state.moveHistory.slice(0, -1) });
    state.startRotation(last.axis, last.slice, (last.dir * -1) as 1 | -1, false, true);
  },

  updateRotationAngle: (angle) =>
    set((state) => ({
      activeRotation: state.activeRotation ? { ...state.activeRotation, angle } : null,
    })),

  finalizeRotation: () => {
    set((state) => {
      if (!state.activeRotation) return state;
      const { axis, slice, targetAngle, isUndo } = state.activeRotation;
      const rotMatrix = new THREE.Matrix4();
      if (axis === 'x') rotMatrix.makeRotationX(targetAngle);
      if (axis === 'y') rotMatrix.makeRotationY(targetAngle);
      if (axis === 'z') rotMatrix.makeRotationZ(targetAngle);

      snapMatrix(rotMatrix);

      const newCubies = state.cubies.map((cubie) => {
        const pos = new THREE.Vector3().setFromMatrixPosition(cubie.matrix);
        if (Math.round(pos[axis]) === slice) {
          const newMatrix = cubie.matrix.clone().premultiply(rotMatrix);
          snapMatrix(newMatrix);
          return { ...cubie, matrix: newMatrix };
        }
        return cubie;
      });

      const isVerifiedPlay =
        !state.isScrambling && state.scrambleVerified && Boolean(state.activeScrambleId);

      const nextMoveCount = !isVerifiedPlay
        ? 0
        : isUndo
        ? Math.max(0, state.moveCount - 1)
        : state.moveCount + 1;

      return {
        cubies: newCubies,
        activeRotation: null,
        moveCount: nextMoveCount,
        lastMoveSeq: isVerifiedPlay ? state.lastMoveSeq + 1 : state.lastMoveSeq,
        lastMoveAxis: isVerifiedPlay ? axis : state.lastMoveAxis,
        lastMoveSlice: isVerifiedPlay ? slice : state.lastMoveSlice,
        lastMoveDir: isVerifiedPlay ? state.activeRotation.dir : state.lastMoveDir,
      };
    });

    get().checkSolved();
  },

  checkSolved: () => {
    const state = get();
    if (state.isScrambling || !state.scrambleVerified || state.moveCount === 0) return;

    const solved = checkCubeSolved(state.cubies);
    if (solved !== state.isSolved) {
      set({ isSolved: solved });
    }
  },

  scramble: () => {
    if (get().activeRotation || get().isScrambling) return;

    const currentShape = get().currentShape;
    const scrambleStr = generateScrambleForShape(currentShape);
    const scrambleId = generateSecureId();

    if (currentShape === 'cube3x3' || currentShape === 'mirror') {
      const queue = parseScramble(scrambleStr);
      set({
        cubies: getInitialCubies(),
        rotationQueue: queue,
        moveHistory: [],
        isScrambling: true,
        scrambleVerified: false,
        activeScrambleId: scrambleId,
        rewardClaimed: false,
        currentScramble: scrambleStr,
        moveCount: 0,
        isSolved: false,
        lastSolveSummary: null,
      });
      get().processQueue();
    } else {
      set((state) => ({
        isScrambling: true,
        scrambleVerified: false,
        activeScrambleId: scrambleId,
        rewardClaimed: false,
        currentScramble: scrambleStr,
        moveHistory: [],
        moveCount: 0,
        isSolved: false,
        lastSolveSummary: null,
        resetSignal: state.resetSignal + 1,
      }));
    }
  },

  processQueue: () => {
    const state = get();
    if (state.rotationQueue.length > 0) {
      const [nextMove, ...rest] = state.rotationQueue;
      set({ rotationQueue: rest });
      state.startRotation(nextMove.axis, nextMove.slice, nextMove.dir);
    } else {
      if (checkCubeSolved(state.cubies)) {
        // Ensure a scramble never lands back in a solved state
        const fallback = parseScramble("R U F'");
        set({ rotationQueue: fallback });
        const [nextMove, ...rest] = fallback;
        set({ rotationQueue: rest });
        get().startRotation(nextMove.axis, nextMove.slice, nextMove.dir);
        return;
      }
      set({
        isScrambling: false,
        scrambleVerified: true,
        moveCount: 0,
        isSolved: false,
      });
    }
  },

      reset: () => {
    set((state) => ({
      cubies: getInitialCubies(),
      activeRotation: null,
      rotationQueue: [],
      moveHistory: [],
      isScrambling: false,
      scrambleVerified: false,
      activeScrambleId: null,
      rewardClaimed: false,
      isDragging: false,
      isSolved: true,
      moveCount: 0,
      lastMoveSeq: 0,
      lastMoveAxis: null,
      lastMoveSlice: 0,
      lastMoveDir: 1,
      currentScramble: '',
      lastSolveSummary: null,
      resetSignal: state.resetSignal + 1,
    }));
  },
}));
