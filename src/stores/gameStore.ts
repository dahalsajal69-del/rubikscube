import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import * as idb from 'idb-keyval';
import { PUZZLE_SHAPES, PuzzleShapeId } from '../types/puzzle';
import {
  generateSecureId,
  isSafeColorClass,
  isSafeRasterDataUrl,
  signProgressionPayload,
  verifyProgressionEnvelope,
} from '../utils/security';

let detectedTamperOnHydrate = false;

const idbStorage = {
  getItem: async (name: string): Promise<string | null> => {
    const raw = await idb.get<string>(name);
    if (!raw) return null;

    const { payload, tampered } = await verifyProgressionEnvelope(raw);
    if (tampered || !payload) {
      detectedTamperOnHydrate = true;
      await idb.del(name);
      return null;
    }
    return payload;
  },
  setItem: async (name: string, value: string): Promise<void> => {
    const signed = await signProgressionPayload(value);
    await idb.set(name, signed);
  },
  removeItem: async (name: string): Promise<void> => {
    await idb.del(name);
  },
};

export type SkillLevel = 'beginner' | 'intermediate' | 'pro';

export interface SolveRecord {
  id: string;
  timeMs: number;
  date: number;
  scramble: string;
  cubeType: number;
  shapeId: PuzzleShapeId;
  moves?: number;
  penalty?: '+2' | 'DNF';
  isPractice?: boolean;
}

export interface Skin {
  id: string;
  name: string;
  price: number;
  type: 'classic' | 'neon' | 'metallic' | 'glass' | 'dark';
  previewColors: string[];
}

export const AVAILABLE_SKINS: Skin[] = [
  { id: 'skin_classic', name: 'Classic Vivid', price: 0, type: 'classic', previewColors: ['#ef4444', '#3b82f6', '#22c55e', '#eab308'] },
  { id: 'skin_dark', name: 'Obsidian Matte', price: 50, type: 'dark', previewColors: ['#b91c1c', '#1d4ed8', '#15803d', '#a16207'] },
  { id: 'skin_glass', name: 'Frosted Crystal', price: 200, type: 'glass', previewColors: ['#ff3b30', '#007aff', '#4cd964', '#ffcc00'] },
  { id: 'skin_neon', name: 'Cyber Neon', price: 500, type: 'neon', previewColors: ['#ff0055', '#00f5ff', '#00ff66', '#d4ff00'] },
  { id: 'skin_metallic', name: 'Anodized Alloy', price: 1000, type: 'metallic', previewColors: ['#dc2626', '#2563eb', '#16a34a', '#eab308'] },
];

const CANONICAL_SKIN_PRICES = new Map<string, number>(
  AVAILABLE_SKINS.map((skin) => [skin.id, skin.price])
);

const CANONICAL_CUBE_PRICES = new Map<number, number>([
  [2, 0],
  [3, 0],
  [4, 300],
  [5, 600],
]);

export interface Background {
  id: string;
  name: string;
  value: string;
  type: 'color' | 'image' | 'custom';
}

export const AVAILABLE_BACKGROUNDS: Background[] = [
  { id: 'bg_dark', name: 'Obsidian Void', type: 'color', value: 'bg-zinc-950' },
  { id: 'bg_midnight', name: 'Midnight Indigo', type: 'color', value: 'bg-slate-950' },
  {
    id: 'bg_custom_grid',
    name: 'Indigo Nebula',
    type: 'color',
    value: 'bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-950 via-zinc-950 to-black',
  },
];

const MAX_SINGLE_SOLVE_REWARD = 100;
const MAX_CUSTOM_BACKGROUNDS = 8;
export const MAX_BEGINNER_GUIDED_SOLVES = 10;

export interface GameState {
  points: number;
  solves: SolveRecord[];
  unlockedSkins: string[];
  currentSkin: string;
  currentBackground: string;
  customBackgrounds: Background[];
  currentCubeType: number;
  unlockedCubes: number[];

  currentShape: PuzzleShapeId;
  unlockedShapes: PuzzleShapeId[];
  tamperWarning: boolean;

  skillLevel: SkillLevel;
  hasSelectedSkillLevel: boolean;
  beginnerGuidedSolvesUsed: number;

  settings: {
    inspectionTime: number; // 0 for off, 15 for WCA
    soundEnabled: boolean;
    hapticsEnabled: boolean;
    notificationsEnabled: boolean;
  };

  addPoints: (amount: number) => void;
  addSolve: (solve: Omit<SolveRecord, 'id'>) => SolveRecord | null;
  updateSolvePenalty: (solveId: string, penalty: '+2' | 'DNF' | undefined) => void;
  deleteSolve: (solveId: string) => void;
  unlockSkin: (skinId: string) => boolean;
  equipSkin: (skinId: string) => void;
  setBackground: (bgId: string) => void;
  addCustomBackground: (bg: Background) => boolean;
  deleteCustomBackground: (bgId: string) => void;
  unlockCube: (size: number) => boolean;
  setCubeType: (size: number) => void;
  unlockShape: (shapeId: PuzzleShapeId) => boolean;
  setShape: (shapeId: PuzzleShapeId) => void;
  setSkillLevel: (level: SkillLevel) => void;
  incrementBeginnerGuidedSolves: () => void;
  resetBeginnerGuidedSolves: () => void;
  updateSettings: (settings: Partial<GameState['settings']>) => void;
  dismissTamperWarning: () => void;
  resetProgress: () => void;
}

export const useGameStore = create<GameState>()(
  persist(
    (set, get) => ({
      points: 450,
      solves: [],
      unlockedSkins: ['skin_classic'],
      currentSkin: 'skin_classic',
      currentBackground: 'bg_dark',
      customBackgrounds: [],
      currentCubeType: 3,
      unlockedCubes: [2, 3],

      currentShape: 'cube3x3',
      unlockedShapes: ['cube3x3'],
      tamperWarning: false,

      skillLevel: 'beginner',
      hasSelectedSkillLevel: false,
      beginnerGuidedSolvesUsed: 0,

      settings: {
        inspectionTime: 15,
        soundEnabled: true,
        hapticsEnabled: true,
        notificationsEnabled: false,
      },

      addPoints: (amount) => {
        if (!Number.isFinite(amount) || amount <= 0) return;
        const safeDelta = Math.min(Math.floor(amount), MAX_SINGLE_SOLVE_REWARD);
        if (safeDelta <= 0) return;
        set((state) => ({ points: state.points + safeDelta }));
      },

      addSolve: (solveData) => {
        if (
          !solveData ||
          !Number.isFinite(solveData.timeMs) ||
          solveData.timeMs < 250 ||
          solveData.timeMs > 86_400_000 ||
          !PUZZLE_SHAPES[solveData.shapeId] ||
          typeof solveData.scramble !== 'string' ||
          solveData.scramble.trim().length === 0
        ) {
          return null;
        }
        const safeMoves =
          typeof solveData.moves === 'number' && Number.isFinite(solveData.moves) && solveData.moves > 0
            ? Math.floor(solveData.moves)
            : 1;
        const newSolve: SolveRecord = {
          ...solveData,
          id: generateSecureId(),
          shapeId: solveData.shapeId,
          moves: safeMoves,
          scramble: solveData.scramble.slice(0, 500),
        };
        set((state) => ({ solves: [newSolve, ...state.solves].slice(0, 1000) }));
        return newSolve;
      },

      updateSolvePenalty: (solveId, penalty) => {
        if (penalty !== undefined && penalty !== '+2' && penalty !== 'DNF') return;
        set((state) => ({
          solves: state.solves.map((s) =>
            s.id === solveId ? { ...s, penalty } : s
          ),
        }));
      },

      deleteSolve: (solveId) =>
        set((state) => ({
          solves: state.solves.filter((s) => s.id !== solveId),
        })),

      unlockSkin: (skinId) => {
        const canonicalPrice = CANONICAL_SKIN_PRICES.get(skinId);
        if (typeof canonicalPrice !== 'number' || canonicalPrice < 0) {
          return false;
        }
        const state = get();
        if (state.points >= canonicalPrice && !state.unlockedSkins.includes(skinId)) {
          set({
            points: state.points - canonicalPrice,
            unlockedSkins: [...state.unlockedSkins, skinId],
          });
          return true;
        }
        return false;
      },

      equipSkin: (skinId) => {
        if (!CANONICAL_SKIN_PRICES.has(skinId)) return;
        if (get().unlockedSkins.includes(skinId)) {
          set({ currentSkin: skinId });
        }
      },

      setBackground: (bgId) => {
        const state = get();
        const isPreset = AVAILABLE_BACKGROUNDS.some((b) => b.id === bgId);
        const isCustom = state.customBackgrounds.some((b) => b.id === bgId);
        if (isPreset || isCustom) {
          set({ currentBackground: bgId });
        }
      },

      addCustomBackground: (bg) => {
        if (
          !bg ||
          bg.type !== 'custom' ||
          typeof bg.id !== 'string' ||
          !isSafeRasterDataUrl(bg.value)
        ) {
          return false;
        }
        const safeName =
          (typeof bg.name === 'string' ? bg.name : 'Custom Image')
            .replace(/[^a-zA-Z0-9 _-]/g, '')
            .trim()
            .slice(0, 18) || 'Custom Image';

        set((state) => ({
          customBackgrounds: [
            ...state.customBackgrounds.slice(-(MAX_CUSTOM_BACKGROUNDS - 1)),
            { ...bg, name: safeName },
          ],
        }));
        return true;
      },

      deleteCustomBackground: (bgId) =>
        set((state) => {
          const customBackgrounds = state.customBackgrounds.filter((b) => b.id !== bgId);
          const currentBackground =
            state.currentBackground === bgId ? 'bg_dark' : state.currentBackground;
          return { customBackgrounds, currentBackground };
        }),

      unlockCube: (size) => {
        const canonicalPrice = CANONICAL_CUBE_PRICES.get(size);
        if (typeof canonicalPrice !== 'number' || canonicalPrice < 0) {
          return false;
        }
        const state = get();
        if (state.points >= canonicalPrice && !state.unlockedCubes.includes(size)) {
          set({
            points: state.points - canonicalPrice,
            unlockedCubes: [...state.unlockedCubes, size],
          });
          return true;
        }
        return false;
      },

      setCubeType: (size) => {
        if (get().unlockedCubes.includes(size)) {
          set({ currentCubeType: size });
        }
      },

      unlockShape: (shapeId) => {
        const shapeDef = PUZZLE_SHAPES[shapeId];
        if (!shapeDef || !Number.isFinite(shapeDef.price) || shapeDef.price < 0) {
          return false;
        }
        const state = get();
        if (state.points >= shapeDef.price && !state.unlockedShapes.includes(shapeId)) {
          set({
            points: state.points - shapeDef.price,
            unlockedShapes: [...state.unlockedShapes, shapeId],
            currentShape: shapeId,
          });
          return true;
        }
        return false;
      },

      setShape: (shapeId) => {
        if (!PUZZLE_SHAPES[shapeId]) return;
        if (get().unlockedShapes.includes(shapeId)) {
          set({ currentShape: shapeId });
        }
      },

      setSkillLevel: (level) => {
        if (level !== 'beginner' && level !== 'intermediate' && level !== 'pro') return;
        set({ skillLevel: level, hasSelectedSkillLevel: true });
      },

      incrementBeginnerGuidedSolves: () =>
        set((state) => ({
          beginnerGuidedSolvesUsed: Math.min(
            MAX_BEGINNER_GUIDED_SOLVES,
            Math.max(0, state.beginnerGuidedSolvesUsed) + 1
          ),
        })),

      resetBeginnerGuidedSolves: () => set({ beginnerGuidedSolvesUsed: 0 }),

      updateSettings: (newSettings) =>
        set((state) => {
          const next = { ...state.settings };
          if (typeof newSettings.inspectionTime === 'number') {
            next.inspectionTime = newSettings.inspectionTime > 0 ? 15 : 0;
          }
          if (typeof newSettings.soundEnabled === 'boolean') {
            next.soundEnabled = newSettings.soundEnabled;
          }
          if (typeof newSettings.hapticsEnabled === 'boolean') {
            next.hapticsEnabled = newSettings.hapticsEnabled;
          }
          if (typeof newSettings.notificationsEnabled === 'boolean') {
            next.notificationsEnabled = newSettings.notificationsEnabled;
          }
          return { settings: next };
        }),

      dismissTamperWarning: () => set({ tamperWarning: false }),

      resetProgress: () =>
        set((state) => ({
          points: 450,
          solves: [],
          unlockedSkins: ['skin_classic'],
          currentSkin: 'skin_classic',
          currentBackground: 'bg_dark',
          unlockedCubes: [2, 3],
          currentCubeType: 3,
          currentShape: 'cube3x3',
          unlockedShapes: ['cube3x3'],
          tamperWarning: false,
          beginnerGuidedSolvesUsed: 0,
          customBackgrounds: state.customBackgrounds,
        })),
    }),
    {
      name: 'rubiks-game-storage',
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => ({
        points: state.points,
        solves: state.solves,
        unlockedSkins: state.unlockedSkins,
        currentSkin: state.currentSkin,
        currentBackground: state.currentBackground,
        customBackgrounds: state.customBackgrounds,
        currentCubeType: state.currentCubeType,
        unlockedCubes: state.unlockedCubes,
        currentShape: state.currentShape,
        unlockedShapes: state.unlockedShapes,
        skillLevel: state.skillLevel,
        hasSelectedSkillLevel: state.hasSelectedSkillLevel,
        beginnerGuidedSolvesUsed: state.beginnerGuidedSolvesUsed,
        settings: state.settings,
      }),
      onRehydrateStorage: () => (state) => {
        if (detectedTamperOnHydrate && state) {
          detectedTamperOnHydrate = false;
          useGameStore.setState({ tamperWarning: true });
        }
      },
      merge: (persistedState: any, currentState) => {
        const validSkins = Array.isArray(persistedState?.unlockedSkins)
          ? persistedState.unlockedSkins.filter((id: unknown) =>
              typeof id === 'string' && CANONICAL_SKIN_PRICES.has(id)
            )
          : [];
        const unlockedSkins = Array.from(new Set(['skin_classic', ...validSkins]));

        const validShapes = Array.isArray(persistedState?.unlockedShapes)
          ? persistedState.unlockedShapes.filter(
              (id: unknown): id is PuzzleShapeId =>
                typeof id === 'string' && Boolean(PUZZLE_SHAPES[id as PuzzleShapeId])
            )
          : [];
        const unlockedShapes: PuzzleShapeId[] = Array.from(
          new Set<PuzzleShapeId>(['cube3x3', ...validShapes])
        );

        const validCubes = Array.isArray(persistedState?.unlockedCubes)
          ? persistedState.unlockedCubes.filter(
              (s: unknown): s is number =>
                typeof s === 'number' && CANONICAL_CUBE_PRICES.has(s)
            )
          : [];
        const unlockedCubes = Array.from(new Set([2, 3, ...validCubes]));

        const customBackgrounds: Background[] = Array.isArray(persistedState?.customBackgrounds)
          ? persistedState.customBackgrounds
              .filter(
                (b: any) =>
                  b &&
                  typeof b.id === 'string' &&
                  b.type === 'custom' &&
                  isSafeRasterDataUrl(b.value)
              )
              .slice(-MAX_CUSTOM_BACKGROUNDS)
          : [];

        const rawShape = persistedState?.currentShape;
        const currentShape: PuzzleShapeId =
          typeof rawShape === 'string' && unlockedShapes.includes(rawShape as PuzzleShapeId)
            ? (rawShape as PuzzleShapeId)
            : 'cube3x3';

        const rawSkin = persistedState?.currentSkin;
        const currentSkin =
          typeof rawSkin === 'string' && unlockedSkins.includes(rawSkin)
            ? rawSkin
            : 'skin_classic';

        const rawBg = persistedState?.currentBackground;
        const bgKnown =
          AVAILABLE_BACKGROUNDS.some((b) => b.id === rawBg) ||
          customBackgrounds.some((b) => b.id === rawBg) ||
          (typeof rawBg === 'string' && isSafeColorClass(rawBg));
        const currentBackground = bgKnown ? rawBg : 'bg_dark';

        const persistedPoints = persistedState?.points;
        const safePoints =
          typeof persistedPoints === 'number' &&
          Number.isFinite(persistedPoints) &&
          persistedPoints >= 0
            ? Math.floor(persistedPoints)
            : 450;

        const safeSolves: SolveRecord[] = Array.isArray(persistedState?.solves)
          ? persistedState.solves
              .filter(
                (s: any) =>
                  s &&
                  typeof s.id === 'string' &&
                  typeof s.timeMs === 'number' &&
                  Number.isFinite(s.timeMs) &&
                  s.timeMs > 0 &&
                  typeof s.scramble === 'string'
              )
              .slice(0, 1000)
          : [];

        const rawSkill = persistedState?.skillLevel;
        const skillLevel: SkillLevel =
          rawSkill === 'beginner' || rawSkill === 'intermediate' || rawSkill === 'pro'
            ? rawSkill
            : 'beginner';

        const hasSelectedSkillLevel =
          typeof persistedState?.hasSelectedSkillLevel === 'boolean'
            ? persistedState.hasSelectedSkillLevel
            : false;

        const rawGuidedCount = persistedState?.beginnerGuidedSolvesUsed;
        const beginnerGuidedSolvesUsed =
          typeof rawGuidedCount === 'number' &&
          Number.isFinite(rawGuidedCount) &&
          rawGuidedCount >= 0
            ? Math.min(MAX_BEGINNER_GUIDED_SOLVES, Math.floor(rawGuidedCount))
            : 0;

        return {
          ...currentState,
          solves: safeSolves,
          unlockedSkins,
          currentSkin,
          customBackgrounds,
          currentBackground,
          unlockedCubes,
          currentCubeType: unlockedCubes.includes(persistedState?.currentCubeType)
            ? persistedState.currentCubeType
            : 3,
          unlockedShapes,
          currentShape,
          skillLevel,
          hasSelectedSkillLevel,
          beginnerGuidedSolvesUsed,
          settings: {
            ...currentState.settings,
            inspectionTime:
              persistedState?.settings?.inspectionTime > 0 ? 15 : 0,
            soundEnabled:
              typeof persistedState?.settings?.soundEnabled === 'boolean'
                ? persistedState.settings.soundEnabled
                : currentState.settings.soundEnabled,
            hapticsEnabled:
              typeof persistedState?.settings?.hapticsEnabled === 'boolean'
                ? persistedState.settings.hapticsEnabled
                : currentState.settings.hapticsEnabled,
            notificationsEnabled:
              typeof persistedState?.settings?.notificationsEnabled === 'boolean'
                ? persistedState.settings.notificationsEnabled
                : currentState.settings.notificationsEnabled,
          },
          points: safePoints,
        };
      },
    }
  )
);
