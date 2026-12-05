/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useEffect, useState, useMemo } from 'react';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ActivePuzzle } from './components/ActivePuzzle';
import { useStore } from './store';
import { GameUI } from './components/GameUI';
import { useAppStore } from './stores/appStore';
import { useGameStore, AVAILABLE_SKINS, AVAILABLE_BACKGROUNDS, SkillLevel, MAX_BEGINNER_GUIDED_SOLVES } from './stores/gameStore';
import { SkillOnboardingModal } from './components/SkillOnboardingModal';
import { PUZZLE_SHAPES, PuzzleShapeId } from './types/puzzle';
import {
  calculateAverageOfN,
  calculateBestTime,
  calculateSessionMean,
  calculateTPS,
} from './utils/statsUtils';
import {
  Play,
  ShoppingCart,
  BarChart3,
  Settings,
  X,
  ChevronLeft,
  Trash2,
  Copy,
  Check,
  Volume2,
  Vibrate,
  Timer,
  GraduationCap,
} from 'lucide-react';
import { formatTime, useTimerStore } from './stores/timerStore';
import { PolicyModal } from './components/PolicyModal';
import { requestNotificationPermission, scheduleRandomNotification } from './services/notifications';
import {
  generateSecureId,
  isSafeColorClass,
  isSafeRasterDataUrl,
  validateAndNormalizeImageUpload,
} from './utils/security';
import { gestureLock } from './utils/gestureLock';

function CanvasGestureArbitrator() {
  const { gl, camera } = useThree();
  const currentScreen = useAppStore((s) => s.currentScreen);

  useEffect(() => {
    const domElement = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    const handlePointerDownCapture = (e: PointerEvent) => {
      const pointerCount = gestureLock.registerPointerDown(e.pointerId);
      const isPlay = useAppStore.getState().currentScreen === 'play';

      if (!isPlay) {
        gestureLock.resetAll(false);
        return;
      }

      if (pointerCount >= 2) {
        gestureLock.forceReleaseForMultiTouch(true);
        useStore.getState().setIsDragging(false);
        return;
      }

      const puzzleGroup = gestureLock.getPuzzleGroup();
      if (puzzleGroup) {
        const rect = domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);
          const hits = raycaster.intersectObjects(puzzleGroup.children, true);
          if (hits.length > 0) {
            gestureLock.lockForPuzzle(e.pointerId);
            useStore.getState().setIsDragging(true);
            return;
          }
        }
      }

      if (!gestureLock.isLockedToPuzzle()) {
        const controls = gestureLock.getOrbitControls();
        if (controls) {
          controls.enabled = true;
        }
      }
    };

    const handlePointerEndCapture = (e: PointerEvent) => {
      const remaining = gestureLock.registerPointerEnd(e.pointerId);
      const isPlay = useAppStore.getState().currentScreen === 'play';
      if (gestureLock.releaseForPuzzle(e.pointerId, isPlay)) {
        useStore.getState().setIsDragging(false);
      } else if (remaining === 0 && gestureLock.isLockedToPuzzle()) {
        gestureLock.resetAll(isPlay);
        useStore.getState().setIsDragging(false);
      }
    };

    domElement.addEventListener('pointerdown', handlePointerDownCapture, { capture: true });
    window.addEventListener('pointerup', handlePointerEndCapture, { capture: true });
    window.addEventListener('pointercancel', handlePointerEndCapture, { capture: true });

    return () => {
      domElement.removeEventListener('pointerdown', handlePointerDownCapture, { capture: true });
      window.removeEventListener('pointerup', handlePointerEndCapture, { capture: true });
      window.removeEventListener('pointercancel', handlePointerEndCapture, { capture: true });
      gestureLock.resetAll(false);
    };
  }, [gl, camera]);

  useEffect(() => {
    if (currentScreen !== 'play') {
      gestureLock.resetAll(false);
      useStore.getState().setIsDragging(false);
    } else if (!gestureLock.isLockedToPuzzle()) {
      const controls = gestureLock.getOrbitControls();
      if (controls) controls.enabled = true;
    }
  }, [currentScreen]);

  return null;
}

function StudioEnvironment() {
  const { gl, scene } = useThree();

  useEffect(() => {
    let pmremGenerator: THREE.PMREMGenerator | null = null;
    let roomEnv: RoomEnvironment | null = null;
    let envTexture: THREE.Texture | null = null;

    try {
      pmremGenerator = new THREE.PMREMGenerator(gl);
      pmremGenerator.compileEquirectangularShader();
      roomEnv = new RoomEnvironment();
      envTexture = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      scene.environment = envTexture;
    } catch (e) {
      console.warn('Fallback to directional lighting only:', e);
    }

    return () => {
      if (scene.environment === envTexture) {
        scene.environment = null;
      }
      envTexture?.dispose();
      roomEnv?.dispose();
      pmremGenerator?.dispose();
    };
  }, [gl, scene]);

  return null;
}

const SCREEN_VARIANTS = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction > 0 ? 48 : -48,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: {
      duration: 0.24,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction > 0 ? -48 : 48,
    transition: {
      duration: 0.2,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  }),
};

function SplashScreen({ onFinish }: { onFinish?: () => void }) {
  const [progress, setProgress] = useState(25);
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const t1 = setTimeout(() => setProgress(75), 250);
    const t2 = setTimeout(() => setProgress(100), 550);
    const t3 = setTimeout(() => {
      setIsVisible(false);
      onFinish?.();
    }, 820);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [onFinish]);

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="splash-overlay"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-zinc-950"
        >
          <div className="relative w-24 h-24 mb-8">
            <div className="absolute inset-0 border-4 border-indigo-500/30 rounded-xl animate-[spin_4s_linear_infinite]" />
            <div className="absolute inset-2 border-4 border-purple-500/50 rounded-xl animate-[spin_3s_linear_infinite_reverse]" />
            <div className="absolute inset-4 bg-indigo-500 rounded-lg animate-pulse shadow-[0_0_30px_rgba(99,102,241,0.6)]" />
          </div>

          <h1 className="text-4xl font-bold tracking-tight mb-8 bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">
            Rubik's Cube
          </h1>

          <div className="w-48 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-300 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-4 text-xs font-mono text-zinc-500 uppercase tracking-widest">
            {progress < 100 ? 'Loading Arena...' : 'Ready'}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Main Play Screen (Home Screen — clean without clutter)
function PlayScreen() {
  const scramble = useStore((state) => state.scramble);
  const reset = useStore((state) => state.reset);
  const resetTimer = useTimerStore((state) => state.resetTimer);
  const { activeScrambleId, isScrambling, lastSolveSummary } = useStore();

  const showStartButton = !activeScrambleId && !isScrambling && !lastSolveSummary;

  return (
    <div className="w-full h-full relative pointer-events-none z-10">
      <GameUI />

      {/* Top Left Escape / Quit Session Button */}
      <AnimatePresence>
        {!showStartButton && !lastSolveSummary && (
          <motion.div
            key="quit-btn"
            initial={{ opacity: 0, scale: 0.85, x: -10 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            exit={{ opacity: 0, scale: 0.85, x: -10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute top-[env(safe-area-inset-top,24px)] left-4 z-50 pointer-events-auto mt-4"
          >
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={() => {
                reset();
                resetTimer();
              }}
              className="min-w-[44px] min-h-[44px] p-3 bg-zinc-900/60 backdrop-blur-xl hover:bg-rose-500/90 rounded-full shadow-lg border border-white/10 hover:border-rose-500 transition-colors flex items-center justify-center text-zinc-300 hover:text-white"
              title="Quit Session"
              aria-label="Quit Session"
            >
              <X className="w-5 h-5" />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Right Settings Button */}
      <AnimatePresence>
        {showStartButton && (
          <motion.div
            key="settings-btn"
            initial={{ opacity: 0, scale: 0.85, x: 10 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            exit={{ opacity: 0, scale: 0.85, x: 10 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute top-[env(safe-area-inset-top,24px)] right-4 z-50 pointer-events-auto mt-4"
          >
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={() => useAppStore.getState().setScreen('settings')}
              className="min-w-[44px] min-h-[44px] p-3 bg-zinc-900/60 backdrop-blur-xl hover:bg-zinc-800 rounded-full shadow-lg border border-white/10 transition-colors flex items-center justify-center text-zinc-300 hover:text-white"
              title="Settings"
              aria-label="Settings"
            >
              <Settings className="w-5 h-5" />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Start Solve Button Overlay */}
      <AnimatePresence>
        {showStartButton && (
          <motion.div
            key="start-cta"
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
            className="absolute inset-x-0 bottom-28 z-30 flex flex-col items-center justify-center pointer-events-none px-4"
          >
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.95 }}
              onClick={scramble}
              className="pointer-events-auto px-11 py-4 bg-indigo-600 hover:bg-indigo-500 rounded-full shadow-[0_0_40px_rgba(79,70,229,0.45)] text-white text-lg font-extrabold tracking-widest uppercase transition-colors border border-indigo-400/60 flex items-center gap-3"
            >
              <Play className="w-5 h-5 fill-current" />
              Start Game
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Shop Screen
function ShopScreen() {
  const {
    points,
    unlockedSkins,
    currentSkin,
    unlockedShapes,
    currentShape,
    unlockSkin,
    equipSkin,
    unlockShape,
    setShape,
  } = useGameStore();

  return (
    <div className="w-full h-full overflow-y-auto no-scrollbar bg-zinc-950/65 backdrop-blur-2xl p-6 text-zinc-100 pb-28 pointer-events-auto">
      <div className="max-w-2xl mx-auto">
        <div className="mb-8 mt-4">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight whitespace-nowrap">
              Collection &amp; Shop
            </h1>
            <div className="shrink-0 flex items-center gap-1.5 bg-zinc-900/80 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/10 shadow-lg">
              <span className="text-yellow-400 font-black font-mono text-base tabular-nums">
                {points}
              </span>
              <span className="text-zinc-400 text-xs font-bold uppercase tracking-wider">
                pts
              </span>
            </div>
          </div>
          <p className="text-xs text-zinc-400 mt-1.5">
            Unlock polyhedral puzzles and custom PBR surface finishes
          </p>
        </div>

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Cube Shapes & Polyhedra
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-10">
          {Object.values(PUZZLE_SHAPES).map((shape, idx) => {
            const isUnlocked = unlockedShapes.includes(shape.id);
            const isEquipped = currentShape === shape.id;

            return (
              <motion.div
                key={shape.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.28,
                  delay: Math.min(idx * 0.045, 0.22),
                  ease: [0.22, 1, 0.36, 1],
                }}
                className={`p-5 rounded-2xl border transition-colors flex flex-col justify-between ${
                  isEquipped
                    ? 'bg-indigo-950/50 border-indigo-500/70 shadow-[0_0_30px_rgba(79,70,229,0.25)]'
                    : 'bg-zinc-900/50 backdrop-blur-md border-white/10 hover:border-white/20'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300">
                        {shape.category}
                      </span>
                      {isEquipped && (
                        <span className="text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                          Equipped
                        </span>
                      )}
                    </div>
                    {!isUnlocked && (
                      <span className="text-yellow-400 font-bold text-sm font-mono">
                        {shape.price} pts
                      </span>
                    )}
                  </div>

                  <h3 className="font-black text-xl text-white tracking-tight">{shape.name}</h3>
                  <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                    {shape.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-end">
                  {isEquipped ? (
                    <span className="px-4 py-2 bg-indigo-500/20 text-indigo-300 rounded-xl text-xs font-bold border border-indigo-500/30">
                      Active Puzzle
                    </span>
                  ) : isUnlocked ? (
                    <motion.button
                      whileTap={{ scale: 0.95 }}
                      onClick={() => {
                        setShape(shape.id);
                        useStore.getState().setShape(shape.id);
                        useTimerStore.getState().resetTimer();
                      }}
                      className="px-5 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-xs font-bold transition-colors shadow-md"
                    >
                      Equip Puzzle
                    </motion.button>
                  ) : (
                    <motion.button
                      whileTap={points >= shape.price ? { scale: 0.95 } : undefined}
                      onClick={() => {
                        const success = unlockShape(shape.id);
                        if (success) {
                          useStore.getState().setShape(shape.id);
                          useTimerStore.getState().resetTimer();
                        }
                      }}
                      disabled={points < shape.price}
                      className={`px-5 py-2 rounded-xl text-xs font-bold transition-colors ${
                        points >= shape.price
                          ? 'bg-gradient-to-r from-yellow-400 to-amber-500 text-black font-extrabold shadow-lg hover:brightness-110'
                          : 'bg-zinc-800 text-zinc-500 cursor-not-allowed border border-zinc-700/50'
                      }`}
                    >
                      Unlock ({shape.price} pts)
                    </motion.button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Material Finishes & Skins
        </h2>
        <div className="grid gap-3.5">
          {AVAILABLE_SKINS.map((skin, idx) => {
            const isUnlocked = unlockedSkins.includes(skin.id);
            const isEquipped = currentSkin === skin.id;

            return (
              <motion.div
                key={skin.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.25,
                  delay: Math.min(0.12 + idx * 0.035, 0.34),
                  ease: [0.22, 1, 0.36, 1],
                }}
                className={`flex items-center justify-between p-4 rounded-2xl border transition-colors ${
                  isEquipped
                    ? 'bg-indigo-950/40 border-indigo-500/60'
                    : 'bg-zinc-900/50 backdrop-blur-md border-white/10'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className="grid grid-cols-2 gap-1 p-1.5 bg-zinc-950 rounded-xl border border-white/10">
                    {skin.previewColors.map((col, idx) => (
                      <span
                        key={idx}
                        className="w-4 h-4 rounded-sm"
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-white">{skin.name}</h3>
                    {!isUnlocked ? (
                      <p className="text-yellow-400 text-xs font-mono font-bold">
                        {skin.price} pts
                      </p>
                    ) : (
                      <p className="text-zinc-400 text-xs capitalize">{skin.type} finish</p>
                    )}
                  </div>
                </div>

                {isEquipped ? (
                  <span className="px-4 py-2 bg-indigo-500/20 text-indigo-300 rounded-xl text-xs font-bold border border-indigo-500/30">
                    Equipped
                  </span>
                ) : isUnlocked ? (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => equipSkin(skin.id)}
                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-xs font-bold transition-colors"
                  >
                    Equip
                  </motion.button>
                ) : (
                  <motion.button
                    whileTap={points >= skin.price ? { scale: 0.95 } : undefined}
                    onClick={() => unlockSkin(skin.id)}
                    disabled={points < skin.price}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                      points >= skin.price
                        ? 'bg-zinc-100 text-black hover:bg-zinc-300'
                        : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    Unlock
                  </motion.button>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Settings Screen
function SettingsScreen() {
  const {
    currentBackground,
    setBackground,
    settings,
    updateSettings,
    customBackgrounds,
    addCustomBackground,
    deleteCustomBackground,
    skillLevel,
    setSkillLevel,
    beginnerGuidedSolvesUsed,
    resetBeginnerGuidedSolves,
  } = useGameStore();
  const { setScreen } = useAppStore();
  const [activePolicy, setActivePolicy] = useState<'privacy' | 'terms' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleNotificationToggle = async () => {
    const newVal = !settings.notificationsEnabled;
    if (newVal) {
      const granted = await requestNotificationPermission();
      if (granted) {
        updateSettings({ notificationsEnabled: true });
        scheduleRandomNotification();
      }
    } else {
      updateSettings({ notificationsEnabled: false });
      scheduleRandomNotification();
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    setUploadError(null);
    const result = await validateAndNormalizeImageUpload(file);
    if (!result.ok || !('dataUrl' in result)) {
      setUploadError('error' in result ? result.error : 'Image upload failed validation.');
      return;
    }

    const newBg = {
      id: `custom_${generateSecureId()}`,
      name: result.sanitizedName,
      type: 'custom' as const,
      value: result.dataUrl,
    };
    const added = addCustomBackground(newBg);
    if (added) {
      setBackground(newBg.id);
    } else {
      setUploadError('Background failed validation and could not be saved.');
    }
  };

  const allBackgrounds = [...AVAILABLE_BACKGROUNDS, ...customBackgrounds];

  return (
    <div className="w-full h-full overflow-y-auto no-scrollbar bg-zinc-950/65 backdrop-blur-2xl p-6 text-zinc-100 pb-28 pointer-events-auto">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-4 mb-8 mt-4">
          <button
            onClick={() => setScreen('play')}
            className="p-2.5 bg-zinc-900/60 backdrop-blur-md hover:bg-zinc-800 rounded-full border border-white/10 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        </div>

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Skill Level & Solving Coach
        </h2>
        <div className="bg-zinc-900/50 backdrop-blur-md border border-white/10 rounded-2xl p-4 mb-8 space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-sm">3×3 Tutorial Mode</p>
              <p className="text-xs text-zinc-400 mt-0.5">
                {skillLevel === 'beginner'
                  ? 'Automatic 3D Layer-by-Layer guide for your first 10 solves.'
                  : skillLevel === 'intermediate'
                  ? 'Starts clean; live tutorial steps in automatically after 1:00.'
                  : 'Clean WCA speedsolve HUD with an optional top-bar Coach toggle.'}
              </p>
            </div>
          </div>

          <div
            className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-950/80 border border-white/10"
            role="group"
            aria-label="Skill tier"
          >
            {(['beginner', 'intermediate', 'pro'] as SkillLevel[]).map((tier) => {
              const active = skillLevel === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setSkillLevel(tier)}
                  className={`py-2 px-3 rounded-lg text-xs font-bold capitalize transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tier}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs">
            <span className="text-zinc-400 tabular-nums">
              Beginner guided solves used: <strong className="text-zinc-200">{beginnerGuidedSolvesUsed} / {MAX_BEGINNER_GUIDED_SOLVES}</strong>
            </span>
            {beginnerGuidedSolvesUsed > 0 && (
              <button
                type="button"
                onClick={resetBeginnerGuidedSolves}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold transition-colors whitespace-nowrap"
              >
                Reset 10 Tries
              </button>
            )}
          </div>
        </div>

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Speedcubing & Timer Rules
        </h2>
        <div className="bg-zinc-900/50 backdrop-blur-md border border-white/10 rounded-2xl p-4 mb-8 space-y-5">
          {/* WCA Inspection Toggle */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-400 shrink-0">
                <Timer className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm">WCA 15s Inspection</p>
                <p className="text-xs text-zinc-400">
                  15-second pre-solve inspection countdown with +2 / DNF rules
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.inspectionTime > 0}
              onClick={() =>
                updateSettings({ inspectionTime: settings.inspectionTime > 0 ? 0 : 15 })
              }
              className={`w-14 h-8 shrink-0 flex items-center rounded-full p-1 transition-colors ${
                settings.inspectionTime > 0 ? 'bg-indigo-600' : 'bg-zinc-700'
              }`}
            >
              <motion.div
                animate={{ x: settings.inspectionTime > 0 ? 24 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="w-6 h-6 bg-white rounded-full shadow-md"
              />
            </button>
          </div>

          {/* Sound Effects Toggle */}
          <div className="flex items-center justify-between gap-4 pt-4 border-t border-white/5">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 shrink-0">
                <Volume2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm">Mechanical Twist Audio</p>
                <p className="text-xs text-zinc-400">
                  Synthesized layer click sounds and inspection alerts
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.soundEnabled}
              onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
              className={`w-14 h-8 shrink-0 flex items-center rounded-full p-1 transition-colors ${
                settings.soundEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
              }`}
            >
              <motion.div
                animate={{ x: settings.soundEnabled ? 24 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="w-6 h-6 bg-white rounded-full shadow-md"
              />
            </button>
          </div>

          {/* Haptics Toggle */}
          <div className="flex items-center justify-between gap-4 pt-4 border-t border-white/5">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-xl bg-purple-500/15 text-purple-400 shrink-0">
                <Vibrate className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm">Haptic Feedback</p>
                <p className="text-xs text-zinc-400">Tactile vibration on turns and solves</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.hapticsEnabled}
              onClick={() => updateSettings({ hapticsEnabled: !settings.hapticsEnabled })}
              className={`w-14 h-8 shrink-0 flex items-center rounded-full p-1 transition-colors ${
                settings.hapticsEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
              }`}
            >
              <motion.div
                animate={{ x: settings.hapticsEnabled ? 24 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="w-6 h-6 bg-white rounded-full shadow-md"
              />
            </button>
          </div>
        </div>

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Arena Background
        </h2>
        <div className="grid grid-cols-2 gap-4 mb-8">
          {allBackgrounds.map((bg) => {
            const isSelected = currentBackground === bg.id;
            return (
              <motion.div
                key={bg.id}
                whileTap={{ scale: 0.97 }}
                onClick={() => setBackground(bg.id)}
                className={`relative h-24 rounded-2xl border-2 overflow-hidden cursor-pointer transition-colors flex items-end p-3 ${
                  isSelected
                    ? 'border-indigo-500 shadow-[0_0_20px_rgba(99,102,241,0.3)]'
                    : 'border-white/10 opacity-75 hover:opacity-100'
                }`}
              >
                {bg.type === 'color' ? (
                  <div
                    className={`absolute inset-0 ${
                      isSafeColorClass(bg.value) ? bg.value : 'bg-zinc-950'
                    }`}
                  />
                ) : isSafeRasterDataUrl(bg.value) ? (
                  <img
                    src={bg.value}
                    alt={bg.name}
                    className="absolute inset-0 w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="absolute inset-0 bg-zinc-950" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

                <div className="relative z-10 flex justify-between items-center w-full">
                  <span className="font-bold text-xs truncate pr-2">{bg.name}</span>
                  {bg.type === 'custom' && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCustomBackground(bg.id);
                      }}
                      className="p-1 bg-rose-500/80 hover:bg-rose-500 rounded-full text-white transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}

          <label className="relative h-24 rounded-2xl border-2 border-dashed border-zinc-700 hover:border-indigo-500 overflow-hidden cursor-pointer transition-all flex flex-col items-center justify-center p-3 text-zinc-400 hover:text-indigo-400 bg-zinc-900/30 backdrop-blur-md">
            <span className="text-2xl mb-1">+</span>
            <span className="font-bold text-xs">Upload Custom</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImageUpload}
              className="hidden"
            />
          </label>
        </div>
        {uploadError && (
          <p className="text-xs font-medium text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2 -mt-4 mb-6">
            {uploadError}
          </p>
        )}

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Notifications & Legal
        </h2>
        <div className="bg-zinc-900/50 backdrop-blur-md border border-white/10 rounded-2xl p-4 mb-6">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-sm">Daily Practice Reminders</p>
              <p className="text-xs text-zinc-400">Get notified to beat your best average</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.notificationsEnabled}
              onClick={handleNotificationToggle}
              className={`w-14 h-8 shrink-0 flex items-center rounded-full p-1 transition-colors ${
                settings.notificationsEnabled ? 'bg-indigo-600' : 'bg-zinc-700'
              }`}
            >
              <motion.div
                animate={{ x: settings.notificationsEnabled ? 24 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="w-6 h-6 bg-white rounded-full shadow-md"
              />
            </button>
          </div>
        </div>

        <div className="bg-zinc-900/50 backdrop-blur-md border border-white/10 rounded-2xl overflow-hidden mb-8">
          <button
            onClick={() => setActivePolicy('privacy')}
            className="w-full flex items-center justify-between p-4 border-b border-white/5 hover:bg-zinc-800/50 transition-colors text-left text-sm"
          >
            <span className="font-medium">Privacy Policy</span>
            <ChevronLeft className="w-4 h-4 text-zinc-500 rotate-180" />
          </button>
          <button
            onClick={() => setActivePolicy('terms')}
            className="w-full flex items-center justify-between p-4 hover:bg-zinc-800/50 transition-colors text-left text-sm"
          >
            <span className="font-medium">Terms of Service</span>
            <ChevronLeft className="w-4 h-4 text-zinc-500 rotate-180" />
          </button>
        </div>

        <PolicyModal
          title="Privacy Policy"
          isOpen={activePolicy === 'privacy'}
          onClose={() => setActivePolicy(null)}
        >
          <p>Last updated: November 2026</p>
          <p>
            Your privacy is important to us. All solves, WCA statistics, and progression data are
            stored locally on your device via IndexedDB.
          </p>
        </PolicyModal>

        <PolicyModal
          title="Terms of Service"
          isOpen={activePolicy === 'terms'}
          onClose={() => setActivePolicy(null)}
        >
          <p>Last updated: November 2026</p>
          <p>
            By using the Rubik's Cube speedcubing arena, you agree to these terms for personal
            use.
          </p>
        </PolicyModal>
      </div>
    </div>
  );
}

// Statistics Screen with WCA Ao5, Ao12, Mean, PB, and Penalty Management
function StatsScreen() {
  const { solves, currentShape, updateSolvePenalty, deleteSolve } = useGameStore();
  const [selectedShape, setSelectedShape] = useState<PuzzleShapeId | 'all'>(currentShape);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredSolves = useMemo(() => {
    if (selectedShape === 'all') return solves;
    return solves.filter((s) => (s.shapeId || 'cube3x3') === selectedShape);
  }, [solves, selectedShape]);

  const bestTime = useMemo(() => calculateBestTime(filteredSolves), [filteredSolves]);
  const ao5 = useMemo(() => calculateAverageOfN(filteredSolves, 5), [filteredSolves]);
  const ao12 = useMemo(() => calculateAverageOfN(filteredSolves, 12), [filteredSolves]);
  const sessionMean = useMemo(() => calculateSessionMean(filteredSolves), [filteredSolves]);

  return (
    <div className="w-full h-full overflow-y-auto no-scrollbar bg-zinc-950/65 backdrop-blur-2xl p-6 text-zinc-100 pb-28 pointer-events-auto">
      <div className="max-w-2xl mx-auto">
        <div className="flex justify-between items-center gap-4 mb-6 mt-4">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">WCA Telemetry</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Per-shape personal records, rolling averages, and solve log
            </p>
          </div>
          <div className="shrink-0 flex flex-col items-center justify-center text-center px-4 py-2 bg-zinc-900/80 rounded-2xl border border-white/10 leading-tight min-w-[68px]">
            <span className="text-sm font-mono font-black text-white tabular-nums">
              {filteredSolves.length}
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              {filteredSolves.length === 1 ? 'solve' : 'solves'}
            </span>
          </div>
        </div>

        {/* Shape Filter Tabs */}
        <LayoutGroup id="stats-shape-filter">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-6">
            <button
              onClick={() => setSelectedShape('all')}
              className={`relative px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                selectedShape === 'all'
                  ? 'text-white'
                  : 'bg-zinc-900/60 text-zinc-400 hover:text-white border border-white/10'
              }`}
            >
              {selectedShape === 'all' && (
                <motion.span
                  layoutId="statsFilterPill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-indigo-600 shadow-[0_0_15px_rgba(79,70,229,0.5)]"
                />
              )}
              <span className="relative z-10">All Shapes</span>
            </button>
            {Object.values(PUZZLE_SHAPES).map((shape) => (
              <button
                key={shape.id}
                onClick={() => setSelectedShape(shape.id)}
                className={`relative px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                  selectedShape === shape.id
                    ? 'text-white'
                    : 'bg-zinc-900/60 text-zinc-400 hover:text-white border border-white/10'
                }`}
              >
                {selectedShape === shape.id && (
                  <motion.span
                    layoutId="statsFilterPill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-indigo-600 shadow-[0_0_15px_rgba(79,70,229,0.5)]"
                  />
                )}
                <span className="relative z-10">{shape.name}</span>
              </button>
            ))}
          </div>
        </LayoutGroup>

        {/* 4-Card WCA Analytics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
          {[
            {
              label: 'Single PB',
              value: bestTime !== null ? formatTime(bestTime) : '--:--',
              color: 'text-emerald-400',
            },
            {
              label: 'Current Ao5',
              value: ao5 === 'DNF' ? 'DNF' : ao5 !== null ? formatTime(ao5) : '--:--',
              color: 'text-indigo-400',
            },
            {
              label: 'Current Ao12',
              value: ao12 === 'DNF' ? 'DNF' : ao12 !== null ? formatTime(ao12) : '--:--',
              color: 'text-purple-400',
            },
            {
              label: 'Session Mean',
              value: sessionMean !== null ? formatTime(sessionMean) : '--:--',
              color: 'text-zinc-200',
            },
          ].map((stat, idx) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.25,
                delay: idx * 0.04,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="bg-zinc-900/55 backdrop-blur-md border border-white/10 rounded-2xl p-4"
            >
              <h2 className="text-[10px] font-extrabold uppercase tracking-widest text-zinc-400 mb-1">
                {stat.label}
              </h2>
              <p className={`text-2xl font-black font-mono tabular-nums ${stat.color}`}>
                {stat.value}
              </p>
            </motion.div>
          ))}
        </div>

        <h2 className="text-sm font-extrabold uppercase tracking-widest mb-4 text-zinc-400">
          Solve History
        </h2>
        {filteredSolves.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-10 text-center bg-zinc-900/30 border border-white/10 rounded-2xl"
          >
            <p className="text-zinc-400 font-semibold text-sm">
              No solves recorded for this puzzle yet.
            </p>
            <p className="text-zinc-500 text-xs mt-1">
              Complete a solve to track your WCA averages and TPS!
            </p>
          </motion.div>
        ) : (
          <div className="grid gap-2.5">
            <AnimatePresence initial={false}>
              {filteredSolves.slice(0, 50).map((s, idx) => {
                const shapeInfo = PUZZLE_SHAPES[s.shapeId || 'cube3x3'] || PUZZLE_SHAPES.cube3x3;
                const tps = s.moves ? calculateTPS(s.moves, s.timeMs) : null;
                return (
                  <motion.div
                    key={s.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -24, scale: 0.96 }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min(idx * 0.03, 0.24),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-zinc-900/50 backdrop-blur-md border border-white/10 rounded-2xl"
                  >
                    <div className="flex items-center gap-3.5">
                      <span className="text-xs font-mono text-zinc-500 w-6">
                        #{filteredSolves.length - idx}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-black text-lg font-mono tabular-nums ${
                              s.penalty === 'DNF'
                                ? 'text-rose-400'
                                : s.penalty === '+2'
                                ? 'text-amber-400'
                                : 'text-white'
                            }`}
                          >
                            {formatTime(s.timeMs, s.penalty)}
                          </span>
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300">
                            {shapeInfo.name}
                          </span>
                          {s.isPractice && (
                            <span className="text-[11px] font-semibold text-amber-300">
                              · Practice
                            </span>
                          )}
                          {tps && (
                            <span className="text-[11px] font-mono text-zinc-400">
                              {tps} TPS ({s.moves}m)
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 font-mono truncate max-w-xs sm:max-w-md mt-0.5">
                          {s.scramble}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        onClick={() =>
                          updateSolvePenalty(s.id, s.penalty === '+2' ? undefined : '+2')
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                          s.penalty === '+2'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-zinc-800/70 text-zinc-400 hover:text-white'
                        }`}
                      >
                        +2
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        onClick={() =>
                          updateSolvePenalty(s.id, s.penalty === 'DNF' ? undefined : 'DNF')
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                          s.penalty === 'DNF'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : 'bg-zinc-800/70 text-zinc-400 hover:text-white'
                        }`}
                      >
                        DNF
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.92 }}
                        onClick={() => {
                          if (navigator?.clipboard?.writeText) {
                            navigator.clipboard.writeText(s.scramble);
                            setCopiedId(s.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }
                        }}
                        className="p-1.5 rounded-lg bg-zinc-800/70 text-zinc-400 hover:text-white transition-colors"
                        title="Copy Scramble"
                      >
                        {copiedId === s.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.92 }}
                        onClick={() => deleteSolve(s.id)}
                        className="p-1.5 rounded-lg bg-zinc-800/70 text-zinc-400 hover:text-rose-400 transition-colors"
                        title="Delete Solve"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </motion.button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}

function BottomNav() {
  const { currentScreen, setScreen } = useAppStore();
  const { activeScrambleId, isScrambling, lastSolveSummary } = useStore();

  const navItems = [
    { id: 'play', icon: Play, label: 'Play' },
    { id: 'stats', icon: BarChart3, label: 'Stats' },
    { id: 'shop', icon: ShoppingCart, label: 'Shop' },
  ] as const;

  const isGameActive =
    currentScreen === 'play' && (Boolean(activeScrambleId) || isScrambling || Boolean(lastSolveSummary));

  return (
    <motion.nav
      aria-label="Primary Navigation"
      initial={false}
      animate={{
        y: isGameActive ? 115 : 0,
        opacity: isGameActive ? 0 : 1,
        scale: isGameActive ? 0.94 : 1,
      }}
      transition={{
        type: 'spring',
        stiffness: 380,
        damping: 30,
      }}
      className={`absolute bottom-[calc(env(safe-area-inset-bottom,24px)+10px)] left-1/2 -translate-x-1/2 w-[288px] rounded-full bg-zinc-900/70 backdrop-blur-2xl border border-white/15 z-50 px-3 py-2 shadow-2xl ${
        isGameActive ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
    >
      <LayoutGroup id="bottom-nav">
        <div className="flex justify-between items-center w-full gap-1">
          {navItems.map((item) => {
            const isActive = currentScreen === item.id;
            const Icon = item.icon;
            return (
              <motion.button
                key={item.id}
                whileTap={{ scale: 0.94 }}
                onClick={() => setScreen(item.id)}
                className={`relative min-w-[44px] min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-full transition-colors ${
                  isActive ? 'text-indigo-200' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="activeNavPill"
                    transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    className="absolute inset-0 rounded-full bg-indigo-600/25 border border-indigo-400/35 shadow-[0_0_20px_rgba(99,102,241,0.2)]"
                  />
                )}
                <Icon
                  className="relative z-10 w-5 h-5 shrink-0"
                  strokeWidth={isActive ? 2.5 : 2}
                />
                <AnimatePresence initial={false}>
                  {isActive && (
                    <motion.span
                      key={`${item.id}-label`}
                      initial={{ opacity: 0, width: 0, x: -4 }}
                      animate={{ opacity: 1, width: 'auto', x: 0 }}
                      exit={{ opacity: 0, width: 0, x: -4 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="relative z-10 text-xs font-bold whitespace-nowrap overflow-hidden"
                    >
                      {item.label}
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            );
          })}
        </div>
      </LayoutGroup>
    </motion.nav>
  );
}

export default function App() {
  const currentScreen = useAppStore((state) => state.currentScreen);
  const direction = useAppStore((state) => state.direction);
  const isDragging = useStore((state) => state.isDragging);
  const [splashDone, setSplashDone] = useState(false);
  const {
    currentBackground,
    customBackgrounds,
    currentShape,
    hasSelectedSkillLevel,
    tamperWarning,
    dismissTamperWarning,
  } = useGameStore();

  const allBackgrounds = [...AVAILABLE_BACKGROUNDS, ...customBackgrounds];
  const bg = allBackgrounds.find((b) => b.id === currentBackground) || AVAILABLE_BACKGROUNDS[0];
  const safeBgClass =
    bg.type === 'color' && isSafeColorClass(bg.value) ? bg.value : 'bg-zinc-950';
  const safeBgDataUrl =
    (bg.type === 'image' || bg.type === 'custom') && isSafeRasterDataUrl(bg.value)
      ? bg.value
      : null;

  // Keep puzzle store shape synced with persisted gameStore shape on boot
  useEffect(() => {
    if (useStore.getState().currentShape !== currentShape) {
      useStore.getState().setShape(currentShape);
    }
  }, [currentShape]);

  useEffect(() => {
    scheduleRandomNotification();
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`w-full h-screen overflow-hidden text-zinc-100 flex flex-col font-sans relative selection:bg-indigo-500/30 ${safeBgClass}`}
        style={
          safeBgDataUrl
            ? {
                backgroundImage: `url("${safeBgDataUrl}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : {}
        }
      >
        <SplashScreen onFinish={() => setSplashDone(true)} />
        <SkillOnboardingModal isOpen={splashDone && !hasSelectedSkillLevel} />

        <AnimatePresence>
          {tamperWarning && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] w-[92%] max-w-md flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-zinc-950/90 border border-amber-500/40 text-amber-200 text-xs shadow-2xl backdrop-blur-xl"
            >
              <span>Saved progression failed integrity verification and was safely reset.</span>
              <button
                type="button"
                onClick={dismissTamperWarning}
                className="p-1 rounded-full hover:bg-white/10 text-amber-300 shrink-0"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle Ambient Radial Vignette */}
        <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,rgba(99,102,241,0.08)_0%,rgba(9,9,11,0.6)_100%)] z-0" />

        {/* Persistent 3D Canvas Background */}
        <div
          className={`absolute inset-0 z-0 transition-[filter,transform] duration-300 ease-out touch-surface ${
            currentScreen === 'play'
              ? 'blur-0 scale-100'
              : 'pointer-events-none blur-[6px] scale-[1.02]'
          }`}
        >
          <Canvas
            camera={{ position: [5.5, 5.5, 7.7], fov: 45 }}
            dpr={[1, 2]}
            performance={{ min: 0.5 }}
            onCreated={({ gl }) => {
              const canvas = gl.domElement;
              canvas.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
              });
            }}
          >
            <ambientLight intensity={0.65} />
            <directionalLight position={[10, 12, 6]} intensity={1.6} />
            <directionalLight position={[-10, -10, -6]} intensity={0.6} />

            <StudioEnvironment />

            <CanvasGestureArbitrator />

            <group ref={(el) => gestureLock.setPuzzleGroup(el)}>
              <ActivePuzzle />
            </group>

            <Suspense fallback={null}>
              <ContactShadows
                position={[0, -2.6, 0]}
                opacity={0.65}
                scale={12}
                blur={2.4}
                far={4.5}
                color="#000000"
              />
            </Suspense>

            <OrbitControls
              ref={(controls) => gestureLock.setOrbitControls(controls as { enabled: boolean } | null)}
              enablePan={false}
              enableZoom={true}
              enableRotate={true}
              enableDamping={true}
              dampingFactor={0.08}
              minDistance={6.5}
              maxDistance={20.0}
              enabled={currentScreen === 'play' && !isDragging}
              makeDefault
            />
          </Canvas>
        </div>

        {/* Directional Screen Stage */}
        <div className="flex-1 relative w-full h-full overflow-hidden z-10 pointer-events-none">
          <AnimatePresence mode="popLayout" custom={direction} initial={false}>
            <motion.div
              key={currentScreen}
              custom={direction}
              variants={SCREEN_VARIANTS}
              initial="enter"
              animate="center"
              exit="exit"
              className={`absolute inset-0 w-full h-full ${
                currentScreen === 'play' ? 'pointer-events-none' : 'pointer-events-auto'
              }`}
            >
              {currentScreen === 'play' && <PlayScreen />}
              {currentScreen === 'shop' && <ShopScreen />}
              {currentScreen === 'stats' && <StatsScreen />}
              {currentScreen === 'settings' && <SettingsScreen />}
            </motion.div>
          </AnimatePresence>
        </div>

        <BottomNav />
      </div>
    </MotionConfig>
  );
}
