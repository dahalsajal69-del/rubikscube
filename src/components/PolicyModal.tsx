import React from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

interface PolicyModalProps {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function PolicyModal({ title, isOpen, onClose, children }: PolicyModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="policy-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm pointer-events-auto"
        >
          <motion.div
            key="policy-dialog"
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.85 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-zinc-900/85 backdrop-blur-xl border border-white/10 rounded-2xl w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="flex justify-between items-center p-4 border-b border-white/10">
              <h2 className="text-xl font-bold text-white">{title}</h2>
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={onClose}
                className="p-2 bg-zinc-800/60 hover:bg-zinc-700 rounded-full transition-colors"
                aria-label="Close modal"
              >
                <X className="w-5 h-5 text-zinc-400" />
              </motion.button>
            </div>
            <div className="p-4 overflow-y-auto text-sm text-zinc-300 space-y-4">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
