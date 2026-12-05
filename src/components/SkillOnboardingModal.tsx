import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { GraduationCap, Gauge, Zap } from 'lucide-react';
import { SkillLevel, useGameStore } from '../stores/gameStore';

interface SkillOnboardingModalProps {
  isOpen: boolean;
}

const TIERS: {
  id: SkillLevel;
  title: string;
  subtitle: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}[] = [
  {
    id: 'beginner',
    title: 'Beginner',
    subtitle: 'Full 3D coach for your first 10 solves',
    detail: 'Live 3D arrows, glowing target pieces, and step-by-step Layer-by-Layer formulas.',
    icon: GraduationCap,
    accent: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
  },
  {
    id: 'intermediate',
    title: 'Intermediate',
    subtitle: 'Rescue tutorial after 1:00',
    detail: 'Start clean on your own; the live solving coach steps in automatically if a solve passes 1 minute.',
    icon: Gauge,
    accent: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
  },
  {
    id: 'pro',
    title: 'Pro',
    subtitle: 'Clean WCA arena with optional Coach',
    detail: 'Uncluttered speedcubing HUD by default, with a top-bar Coach button whenever you want a hint.',
    icon: Zap,
    accent: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
  },
];

export function SkillOnboardingModal({ isOpen }: SkillOnboardingModalProps) {
  const setSkillLevel = useGameStore((s) => s.setSkillLevel);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="skill-onboarding-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="skill-onboarding-title"
        >
          <motion.div
            key="skill-onboarding-card"
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="w-full max-w-lg bg-zinc-950/92 backdrop-blur-2xl border border-white/15 rounded-3xl p-6 sm:p-7 shadow-[0_28px_80px_rgba(0,0,0,0.85)] text-zinc-100"
          >
            <div className="mb-5">
              <p className="text-xs font-medium text-indigo-400 mb-1">
                3×3 Solving Coach Setup
              </p>
              <h2
                id="skill-onboarding-title"
                className="text-2xl font-bold tracking-tight text-white [text-wrap:balance]"
              >
                Choose your starting experience
              </h2>
              <p className="text-sm text-zinc-400 mt-1.5 leading-relaxed">
                Pick how much guidance you want on the cube. You can change this anytime in Settings.
              </p>
            </div>

            <div className="space-y-3">
              {TIERS.map((tier) => {
                const Icon = tier.icon;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setSkillLevel(tier.id)}
                    className="w-full text-left p-4 rounded-2xl bg-zinc-900/65 hover:bg-zinc-900 border border-white/10 hover:border-indigo-400/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 group"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className={`p-2.5 rounded-xl border shrink-0 ${tier.accent}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                          <span className="text-base font-bold text-white group-hover:text-indigo-200 transition-colors">
                            {tier.title}
                          </span>
                          <span className="text-xs font-medium text-zinc-400">
                            {tier.subtitle}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                          {tier.detail}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
