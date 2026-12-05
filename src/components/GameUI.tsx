import React, { useEffect, useRef, useState, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTimerStore, formatTime } from '../stores/timerStore';
import { useStore } from '../store';
import { useGameStore } from '../stores/gameStore';
import { useTutorialStore } from '../stores/tutorialStore';
import { moveTokenFromParams } from '../utils/cubeSolver';
import { PUZZLE_SHAPES } from '../types/puzzle';
import {
  calculateAverageOfN,
  calculateBestTime,
  calculateTPS,
} from '../utils/statsUtils';
import { playSolveFanfare } from '../utils/sound';
import {
  ScrollText,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  Trophy,
  Trash2,
  Play,
  RefreshCw,
  GraduationCap,
} from 'lucide-react';

export function GameUI() {
  const {
    state: timerState,
    timeMs,
    inspectionTimeMs,
    inspectionPenalty,
    startInspection,
    startHold,
    releaseHold,
    startTimer,
    stopTimer,
    resetTimer,
  } = useTimerStore();

  const {
    cubies,
    isScrambling,
    scrambleVerified,
    isSolved,
    moveCount,
    lastMoveSeq,
    lastMoveAxis,
    lastMoveSlice,
    lastMoveDir,
    currentScramble,
    moveHistory,
    lastSolveSummary,
    undoMove,
    scramble,
    reset,
    setLastSolveSummary,
  } = useStore();

  const {
    solves,
    currentShape,
    skillLevel,
    beginnerGuidedSolvesUsed,
    settings,
    addSolve,
    addPoints,
    incrementBeginnerGuidedSolves,
    updateSolvePenalty,
    deleteSolve,
  } = useGameStore();

  const tutorialEnabled = useTutorialStore((s) => s.tutorialEnabledForSolve);
  const autoTriggeredAt60s = useTutorialStore((s) => s.autoTriggeredAt60s);

  const [isScrambleOpen, setIsScrambleOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const prevSolved = useRef(isSolved);
  const prevScrambling = useRef(isScrambling);
  const prevVerified = useRef(scrambleVerified);
  const prevMoveSeq = useRef(lastMoveSeq);

  const shapeInfo = PUZZLE_SHAPES[currentShape] || PUZZLE_SHAPES.cube3x3;

  // Filter solves for the active shape to compute Ao5 and Ao12
  const shapeSolves = useMemo(
    () => solves.filter((s) => (s.shapeId || 'cube3x3') === currentShape),
    [solves, currentShape]
  );

  const liveAo5 = useMemo(() => calculateAverageOfN(shapeSolves, 5), [shapeSolves]);
  const liveAo12 = useMemo(() => calculateAverageOfN(shapeSolves, 12), [shapeSolves]);

  // Close scramble drawer when solved or when new scramble starts
  useEffect(() => {
    if (isSolved || isScrambling) {
      setIsScrambleOpen(false);
    }
  }, [isSolved, isScrambling]);

  const handleCopy = () => {
    if (!currentScramble) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard
        .writeText(currentScramble)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
        .catch(() => {});
    }
  };

  // Tutorial lifecycle: initialize on verified scramble, sync on every move, clear on reset/solve
  useEffect(() => {
    if (isScrambling || !scrambleVerified || isSolved) {
      if (!scrambleVerified || isSolved) {
        useTutorialStore.getState().clearTutorial();
      }
      prevVerified.current = scrambleVerified;
      prevMoveSeq.current = lastMoveSeq;
      return;
    }

    if (scrambleVerified && !prevVerified.current) {
      useTutorialStore
        .getState()
        .initForVerifiedScramble(
          cubies,
          skillLevel,
          beginnerGuidedSolvesUsed,
          currentShape
        );
      prevVerified.current = scrambleVerified;
      prevMoveSeq.current = lastMoveSeq;
      return;
    }

    if (lastMoveSeq !== prevMoveSeq.current && currentShape === 'cube3x3') {
      const token =
        lastMoveAxis !== null
          ? moveTokenFromParams(lastMoveAxis, lastMoveSlice, lastMoveDir)
          : null;
      useTutorialStore.getState().syncWithMove(cubies, token);
    }

    prevVerified.current = scrambleVerified;
    prevMoveSeq.current = lastMoveSeq;
  }, [
    cubies,
    isScrambling,
    scrambleVerified,
    isSolved,
    lastMoveSeq,
    lastMoveAxis,
    lastMoveSlice,
    lastMoveDir,
    skillLevel,
    beginnerGuidedSolvesUsed,
    currentShape,
  ]);

  // Intermediate 60-second automatic rescue tutorial trigger
  useEffect(() => {
    if (
      skillLevel === 'intermediate' &&
      currentShape === 'cube3x3' &&
      scrambleVerified &&
      !isScrambling &&
      !isSolved &&
      timerState === 'running' &&
      timeMs >= 60000 &&
      !autoTriggeredAt60s &&
      !tutorialEnabled
    ) {
      useTutorialStore.getState().enableTutorial(cubies, true);
    }
  }, [
    skillLevel,
    currentShape,
    scrambleVerified,
    isScrambling,
    isSolved,
    timerState,
    timeMs,
    autoTriggeredAt60s,
    tutorialEnabled,
    cubies,
  ]);

  // Lifecycle transitions: Scramble -> Inspection -> Running -> Solved
  useEffect(() => {
    // 1. When scrambling starts, reset timer
    if (isScrambling && !prevScrambling.current) {
      resetTimer();
    }

    // 2. When scrambling finishes, start WCA inspection if configured
    if (!isScrambling && prevScrambling.current && !isSolved) {
      if (settings.inspectionTime > 0) {
        startInspection(settings.inspectionTime);
      } else {
        resetTimer();
      }
    }

    // 3. Auto-start timer on first verified user move if not already running
    const storeSnapshot = useStore.getState();
    if (
      storeSnapshot.scrambleVerified &&
      moveCount > 0 &&
      (timerState === 'idle' || timerState === 'inspection' || timerState === 'holding' || timerState === 'ready') &&
      !isSolved
    ) {
      startTimer();
    }

    // 4. Auto-stop timer when puzzle is solved and verify solve integrity!
    if (isSolved && !prevSolved.current && moveCount > 0 && timerState === 'running') {
      stopTimer();

      const activeShape = useGameStore.getState().currentShape || 'cube3x3';
      const minMovesRequired =
        activeShape === 'pyraminx' || activeShape === 'skewb'
          ? 3
          : activeShape === 'megaminx'
          ? 5
          : 4;
      const finalTime = useTimerStore.getState().timeMs;
      const penalty = useTimerStore.getState().inspectionPenalty;
      const isPractice = useTutorialStore.getState().usedTutorialInCurrentSolve;

      if (
        !storeSnapshot.scrambleVerified ||
        moveCount < minMovesRequired ||
        !Number.isFinite(finalTime) ||
        finalTime < 250 ||
        !storeSnapshot.claimSolveReward()
      ) {
        prevSolved.current = isSolved;
        prevScrambling.current = isScrambling;
        return;
      }

      playSolveFanfare();

      // Check if this beats previous PB for this shape (Practice solves do not count as official PBs)
      const existingShapeSolves = useGameStore
        .getState()
        .solves.filter((s) => (s.shapeId || 'cube3x3') === activeShape);
      const prevBest = calculateBestTime(existingShapeSolves);
      const effectiveTime =
        penalty === 'DNF' ? Infinity : penalty === '+2' ? finalTime + 2000 : finalTime;
      const isNewPB =
        !isPractice &&
        effectiveTime !== Infinity &&
        (prevBest === null || effectiveTime < prevBest);

      const savedSolve = addSolve({
        timeMs: finalTime,
        date: Date.now(),
        scramble: storeSnapshot.currentScramble,
        cubeType: 3,
        shapeId: activeShape,
        moves: moveCount,
        penalty,
        isPractice,
      });

      if (isPractice && useGameStore.getState().skillLevel === 'beginner' && activeShape === 'cube3x3') {
        incrementBeginnerGuidedSolves();
      }

      // Calculate points reward based on puzzle difficulty and speed
      const baseReward =
        activeShape === 'megaminx'
          ? 35
          : activeShape === 'mirror'
          ? 25
          : activeShape === 'skewb' || activeShape === 'pyraminx'
          ? 18
          : 15;
      const speedBonus = finalTime < 20000 ? 15 : finalTime < 45000 ? 10 : finalTime < 90000 ? 5 : 0;
      const pbBonus = isNewPB ? 10 : 0;
      const pointsEarned = penalty === 'DNF' ? 0 : baseReward + speedBonus + pbBonus;

      if (pointsEarned > 0) {
        addPoints(pointsEarned);
      }

      useTutorialStore.getState().clearTutorial();

      useStore.setState({
        lastPointsEarned: pointsEarned,
        lastSolveSummary: {
          solveId: savedSolve?.id || `${Date.now()}`,
          timeMs: finalTime,
          moves: moveCount,
          tps: calculateTPS(moveCount, finalTime),
          pointsEarned,
          isNewPB,
          shapeId: activeShape,
          scramble: storeSnapshot.currentScramble,
          penalty,
          isPractice,
        },
      });
    }

    prevSolved.current = isSolved;
    prevScrambling.current = isScrambling;
  }, [
    isScrambling,
    isSolved,
    moveCount,
    timerState,
    settings.inspectionTime,
    startInspection,
    startTimer,
    stopTimer,
    resetTimer,
    addSolve,
    addPoints,
    incrementBeginnerGuidedSolves,
  ]);

  const liveTPS = useMemo(() => {
    if (timerState !== 'running' || timeMs < 100) return '0.00';
    return calculateTPS(moveCount, timeMs);
  }, [timerState, timeMs, moveCount]);

  const inspectionSecLeft = Math.ceil(inspectionTimeMs / 1000);
  const isInspecting =
    !isSolved &&
    !isScrambling &&
    (timerState === 'inspection' || timerState === 'holding' || timerState === 'ready');

  const handlePenaltyChange = (newPenalty: '+2' | 'DNF' | undefined) => {
    if (!lastSolveSummary) return;
    updateSolvePenalty(lastSolveSummary.solveId, newPenalty);
    setLastSolveSummary({
      ...lastSolveSummary,
      penalty: newPenalty,
    });
  };

  const handleDeleteCurrentSolve = () => {
    if (!lastSolveSummary) return;
    deleteSolve(lastSolveSummary.solveId);
    setLastSolveSummary(null);
    reset();
    resetTimer();
  };

  return (
    <div className="absolute top-0 left-0 w-full h-full pointer-events-none flex flex-col z-10 pt-[env(safe-area-inset-top)]">
      {/* Top Right Action Cluster during active scramble/solve */}
      <AnimatePresence>
        {currentScramble && !isSolved && (
          <motion.div
            key="top-action-cluster"
            initial={{ opacity: 0, y: -12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute top-[env(safe-area-inset-top,24px)] right-4 z-50 pointer-events-auto mt-4 flex items-center gap-2"
          >
            {/* Undo Move button for 3x3 / Mirror Cube */}
            <AnimatePresence>
              {(currentShape === 'cube3x3' || currentShape === 'mirror') && moveHistory.length > 0 && (
                <motion.button
                  key="undo-btn"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={undoMove}
                  className="min-w-[44px] min-h-[44px] p-3 rounded-full bg-zinc-900/60 hover:bg-zinc-800/80 border border-white/10 text-zinc-300 hover:text-white backdrop-blur-xl shadow-lg transition-colors flex items-center justify-center"
                  title="Undo Last Move"
                  aria-label="Undo Last Move"
                >
                  <RotateCcw className="w-4 h-4" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Re-scramble button during inspection/idle */}
            <AnimatePresence>
              {moveCount === 0 && !isScrambling && (
                <motion.button
                  key="rescramble-btn"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={scramble}
                  className="min-w-[44px] min-h-[44px] p-3 rounded-full bg-zinc-900/60 hover:bg-zinc-800/80 border border-white/10 text-zinc-300 hover:text-white backdrop-blur-xl shadow-lg transition-colors flex items-center justify-center"
                  title="New Scramble"
                  aria-label="New Scramble"
                >
                  <RefreshCw className="w-4 h-4" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Solving Coach toggle for 3x3 */}
            <AnimatePresence>
              {currentShape === 'cube3x3' && scrambleVerified && (
                <motion.button
                  key="coach-toggle-btn"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => useTutorialStore.getState().toggleCoach(useStore.getState().cubies)}
                  className={`min-w-[44px] min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-full shadow-lg border backdrop-blur-xl transition-colors text-xs font-semibold whitespace-nowrap ${
                    tutorialEnabled
                      ? 'bg-amber-500/90 border-amber-300 text-zinc-950'
                      : 'bg-zinc-900/60 border-white/10 text-zinc-300 hover:text-white hover:bg-zinc-800/80'
                  }`}
                  title={tutorialEnabled ? 'Hide Solving Coach' : 'Show Solving Coach'}
                  aria-label={tutorialEnabled ? 'Hide Solving Coach' : 'Show Solving Coach'}
                >
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Coach</span>
                </motion.button>
              )}
            </AnimatePresence>

            <motion.button
              whileTap={{ scale: 0.94 }}
              onClick={() => setIsScrambleOpen((prev) => !prev)}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full shadow-lg border backdrop-blur-xl transition-colors text-xs font-semibold tracking-wider uppercase ${
                isScrambleOpen
                  ? 'bg-indigo-600/85 border-indigo-400 text-white'
                  : 'bg-zinc-900/60 border-white/10 text-zinc-300 hover:text-white hover:bg-zinc-800/80'
              }`}
              title={isScrambleOpen ? 'Hide Scramble Formula' : 'Show Scramble Formula'}
              aria-label={isScrambleOpen ? 'Hide Scramble Formula' : 'Show Scramble Formula'}
            >
              <ScrollText className="w-4 h-4 text-indigo-400" />
              <span className="hidden sm:inline">Scramble</span>
              {isScrambleOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-300" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
              )}
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Primary Timer & Telemetry HUD */}
      <div
        className={`flex-1 flex flex-col items-center transition-all duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          timerState === 'running' ? 'justify-start pt-6' : 'justify-start pt-14 sm:pt-20'
        }`}
      >
        {/* Active Shape & WCA Status Pill */}
        <div className="flex items-center gap-2 mb-1">
          <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-400">
            {shapeInfo.name}
          </span>
          {isInspecting && (
            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
              WCA Inspection
            </span>
          )}
        </div>

        {/* Interactive Hold-to-Start / Main Digital Clock */}
        <div
          onPointerDown={() => {
            const st = useStore.getState();
            if (st.scrambleVerified && !isSolved && !isScrambling && (timerState === 'inspection' || timerState === 'idle')) {
              startHold();
            }
          }}
          onPointerUp={() => {
            if (timerState === 'holding' || timerState === 'ready') {
              releaseHold();
            }
          }}
          onPointerCancel={() => {
            if (timerState === 'holding' || timerState === 'ready') {
              releaseHold();
            }
          }}
          className={`font-mono tabular-nums touch-surface transition-all duration-300 font-black tracking-tighter drop-shadow-2xl px-6 py-2 rounded-2xl ${
            useStore.getState().scrambleVerified && !isSolved && !isScrambling && (timerState === 'inspection' || timerState === 'idle' || timerState === 'holding' || timerState === 'ready')
              ? 'pointer-events-auto'
              : ''
          } ${
            timerState === 'ready'
              ? 'text-6xl sm:text-7xl text-emerald-400 scale-105 drop-shadow-[0_0_25px_rgba(52,211,153,0.6)]'
              : timerState === 'holding'
              ? 'text-6xl sm:text-7xl text-amber-400 scale-[1.02]'
              : isInspecting
              ? inspectionPenalty === 'DNF' || inspectionSecLeft <= 3
                ? 'text-6xl sm:text-7xl text-rose-500 animate-pulse'
                : 'text-6xl sm:text-7xl text-amber-400'
              : timerState === 'running'
              ? 'text-5xl sm:text-6xl text-white/95'
              : isSolved && moveCount > 0
              ? 'text-6xl sm:text-7xl text-emerald-400 drop-shadow-[0_0_20px_rgba(52,211,128,0.45)]'
              : 'text-6xl sm:text-7xl text-zinc-200'
          }`}
        >
          {isInspecting
            ? inspectionPenalty
              ? inspectionPenalty
              : `${inspectionSecLeft}s`
            : formatTime(timeMs, lastSolveSummary?.penalty)}
        </div>

        {/* Sub-timer status prompt or Live Running Telemetry */}
        <AnimatePresence mode="wait">
          {isInspecting && (
            <motion.p
              key="inspection-hint"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="text-xs font-medium text-zinc-400 mt-1.5 bg-zinc-950/60 backdrop-blur-md px-3 py-1 rounded-full border border-white/10"
            >
              {timerState === 'ready'
                ? 'Release to Start Timer!'
                : timerState === 'holding'
                ? 'Hold steady...'
                : 'Hold timer or swipe puzzle to start'}
            </motion.p>
          )}

          {timerState === 'running' && (
            <motion.div
              key="running-telemetry"
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 400, damping: 28 }}
              className="flex items-center gap-3 mt-2 px-3.5 py-1 rounded-full bg-zinc-950/65 backdrop-blur-xl border border-white/10 text-xs font-mono tabular-nums text-zinc-300 shadow-lg"
            >
              <span>
                Moves: <strong className="text-white">{moveCount}</strong>
              </span>
              <span className="text-zinc-600">•</span>
              <span>
                TPS: <strong className="text-indigo-400">{liveTPS}</strong>
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Discreet bottom button & Expandable Scramble Formula Drawer */}
      <AnimatePresence mode="wait">
        {currentScramble && !isSolved && !isScrambleOpen && timerState !== 'running' && (
          <motion.div
            key="scramble-pill-trigger"
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute bottom-6 left-1/2 -translate-x-1/2 pointer-events-auto z-40"
          >
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setIsScrambleOpen(true)}
              className="min-h-[44px] flex items-center gap-2 px-4 py-2.5 bg-zinc-900/65 hover:bg-zinc-900/90 backdrop-blur-xl rounded-full border border-white/10 text-zinc-300 hover:text-white text-xs font-semibold shadow-xl transition-colors"
              title="Expand scramble formula"
            >
              <ScrollText className="w-4 h-4 text-indigo-400" />
              <span>Scramble Formula</span>
              <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
            </motion.button>
          </motion.div>
        )}

        {currentScramble && !isSolved && isScrambleOpen && (
          <motion.div
            key="scramble-drawer"
            initial={{ opacity: 0, y: 26, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 22, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30, mass: 0.85 }}
            className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[92%] max-w-lg bg-zinc-950/85 backdrop-blur-2xl border border-white/15 rounded-3xl p-5 shadow-2xl z-50 pointer-events-auto"
          >
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-800/80">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-500/10 rounded-xl text-indigo-400 border border-indigo-500/20">
                  <ScrollText className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-white leading-tight">
                      {shapeInfo.name} Scramble
                    </h3>
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                      {currentScramble.split(' ').filter(Boolean).length} moves
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">Official WCA Notation</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={handleCopy}
                  className="min-h-[44px] flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-zinc-900/70 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/60 transition-colors"
                  title="Copy scramble notation"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  onClick={() => setIsScrambleOpen(false)}
                  className="min-w-[44px] min-h-[44px] p-2 rounded-xl bg-zinc-900/70 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-zinc-700/60 transition-colors flex items-center justify-center"
                  title="Collapse"
                >
                  <ChevronDown className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            <div className="bg-black/40 rounded-2xl p-3.5 border border-zinc-800/80">
              <p className="font-mono text-sm sm:text-base text-indigo-200 tracking-wider leading-relaxed text-center select-all">
                {currentScramble}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Instant Streamlined Post-Solve Summary Modal */}
      <AnimatePresence>
        {lastSolveSummary && (
          <motion.div
            key="summary-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-md pointer-events-auto"
          >
            <motion.div
              key="summary-modal"
              initial={{ opacity: 0, scale: 0.92, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.85 }}
              className="bg-zinc-950/90 backdrop-blur-2xl border border-white/15 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-[0_25px_70px_rgba(0,0,0,0.75)] text-zinc-100"
            >
              {/* Top Status & PB / Practice Badge */}
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold uppercase tracking-wider text-indigo-300">
                    {PUZZLE_SHAPES[lastSolveSummary.shapeId]?.name || 'Solved'}
                  </span>
                  {lastSolveSummary.isPractice && (
                    <>
                      <span className="text-zinc-600" aria-hidden="true">·</span>
                      <span className="font-semibold text-amber-300">Practice</span>
                    </>
                  )}
                  {!lastSolveSummary.isPractice && lastSolveSummary.isNewPB && (
                    <motion.span
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 22, delay: 0.08 }}
                      className="flex items-center gap-1 text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/40"
                    >
                      <Trophy className="w-3.5 h-3.5 text-amber-400" />
                      New PB!
                    </motion.span>
                  )}
                </div>
                <motion.div
                  initial={{ scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 24, delay: 0.05 }}
                  className="flex items-center gap-1.5 text-yellow-300 text-xs font-bold tabular-nums"
                >
                  <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
                  +{lastSolveSummary.pointsEarned} pts
                </motion.div>
              </div>

              {/* Big Final Solve Time */}
              <div className="text-center my-4">
                <div className="text-5xl sm:text-6xl font-mono font-black tabular-nums tracking-tight text-emerald-400 drop-shadow-[0_0_24px_rgba(52,211,153,0.35)]">
                  {formatTime(lastSolveSummary.timeMs, lastSolveSummary.penalty)}
                </div>
                <p className="text-xs text-zinc-400 mt-1 font-mono truncate px-2">
                  {lastSolveSummary.scramble}
                </p>
                {lastSolveSummary.isPractice && (
                  <p className="text-[11px] text-amber-300/80 mt-1.5">
                    Guided Practice solve · Points earned · Excluded from official WCA records
                  </p>
                )}
              </div>

              {/* 4-Metric Telemetry Grid */}
              <div className="grid grid-cols-4 gap-2.5 my-5">
                <div className="bg-zinc-900/70 border border-white/10 rounded-2xl p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold">TPS</p>
                  <p className="text-base font-mono font-bold text-white mt-0.5">
                    {lastSolveSummary.tps}
                  </p>
                </div>
                <div className="bg-zinc-900/70 border border-white/10 rounded-2xl p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold">Moves</p>
                  <p className="text-base font-mono font-bold text-white mt-0.5">
                    {lastSolveSummary.moves}
                  </p>
                </div>
                <div className="bg-zinc-900/70 border border-white/10 rounded-2xl p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold">Ao5</p>
                  <p className="text-base font-mono font-bold text-indigo-300 mt-0.5">
                    {liveAo5 === 'DNF' ? 'DNF' : liveAo5 !== null ? formatTime(liveAo5) : '--'}
                  </p>
                </div>
                <div className="bg-zinc-900/70 border border-white/10 rounded-2xl p-3 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold">Ao12</p>
                  <p className="text-base font-mono font-bold text-purple-300 mt-0.5">
                    {liveAo12 === 'DNF' ? 'DNF' : liveAo12 !== null ? formatTime(liveAo12) : '--'}
                  </p>
                </div>
              </div>

              {/* WCA Penalty Bar */}
              <div className="flex items-center justify-between gap-2 bg-zinc-900/50 border border-white/10 rounded-2xl p-2 mb-5">
                <span className="text-xs font-semibold text-zinc-400 pl-2">Verdict:</span>
                <div className="flex items-center gap-1.5">
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    onClick={() => handlePenaltyChange(undefined)}
                    className={`min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                      !lastSolveSummary.penalty
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'text-zinc-400 hover:text-white bg-zinc-800/60'
                    }`}
                  >
                    OK
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    onClick={() => handlePenaltyChange('+2')}
                    className={`min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                      lastSolveSummary.penalty === '+2'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'text-zinc-400 hover:text-white bg-zinc-800/60'
                    }`}
                  >
                    +2
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    onClick={() => handlePenaltyChange('DNF')}
                    className={`min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                      lastSolveSummary.penalty === 'DNF'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : 'text-zinc-400 hover:text-white bg-zinc-800/60'
                    }`}
                  >
                    DNF
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    onClick={handleDeleteCurrentSolve}
                    className="min-w-[44px] min-h-[44px] p-2 rounded-xl text-zinc-400 hover:text-rose-400 bg-zinc-800/60 hover:bg-rose-500/10 transition-colors flex items-center justify-center"
                    title="Discard Solve"
                    aria-label="Discard Solve"
                  >
                    <Trash2 className="w-4 h-4" />
                  </motion.button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-3">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    setLastSolveSummary(null);
                    reset();
                    resetTimer();
                  }}
                  className="flex-1 py-3.5 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-sm transition-colors"
                >
                  Done
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    setLastSolveSummary(null);
                    scramble();
                  }}
                  className="flex-[2] py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-[0_0_30px_rgba(79,70,229,0.45)] border border-indigo-400/50 transition-colors flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Next Scramble
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
