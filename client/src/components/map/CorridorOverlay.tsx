import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useStore, useActiveCorridors } from '../../store';
import clsx from 'clsx';

export const CorridorStatusBar: React.FC = () => {
  const corridors = useActiveCorridors();
  const { vehicles } = useStore();
  if (corridors.length === 0) return null;

  return (
    <div className="absolute bottom-6 left-4 z-10 flex flex-col gap-2">
      <AnimatePresence>
        {corridors.slice(0, 3).map((corridor, ci) => {
          const vehicle = vehicles.get(corridor.vehicleId);
          const total = corridor.signalPlanCount;
          const progress = total > 0 ? Math.min(1, 1 - corridor.etaSeconds / 600) : 0;
          const passed = Math.floor(progress * total);
          const typeColors: Record<string, string> = {
            ambulance: 'text-red-DEFAULT', fire_truck: 'text-amber-DEFAULT',
            police: 'text-blue-neon', command: 'text-purple-neon',
          };
          const typeColor = typeColors[vehicle?.vehicleType ?? ''] ?? 'text-text-secondary';

          return (
            <motion.div
              key={corridor.id}
              initial={{ opacity: 0, x: -16, y: 8 }}
              animate={{ opacity: 1, x: 0, y: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30, delay: ci * 0.06 }}
              className="glass-2 rounded-xl p-3 border-glow-green shadow-glow-green"
              style={{ minWidth: 220 }}
            >
              {/* Header */}
              <div className="flex items-center gap-2 mb-2.5">
                <span className="status-dot live bg-green-DEFAULT" style={{ color: '#00E676' }} />
                <span className={clsx('telemetry text-[11px] font-bold', typeColor)}>
                  {vehicle?.callSign ?? '—'}
                </span>
                <span className="chip chip-green text-[9px] ml-auto">CORRIDOR</span>
                <span className="telemetry text-[11px] font-bold text-green-DEFAULT ml-1">
                  {Math.round(corridor.etaSeconds / 60)}m
                </span>
              </div>

              {/* Signal chain */}
              {total > 0 ? (
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(total, 7) }).map((_, i) => {
                    const isPassed = i < passed;
                    const isActive = i === passed;
                    const isNext = i === passed + 1;
                    return (
                      <React.Fragment key={i}>
                        <motion.div
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          transition={{ delay: i * 0.04 + 0.1, type: 'spring', stiffness: 500, damping: 25 }}
                          className={clsx(
                            'w-5 h-5 rounded-md flex items-center justify-center text-[9px] font-bold transition-all duration-300 border',
                            isPassed ? 'bg-green-DEFAULT/20 border-green-DEFAULT/30 text-green-DEFAULT' :
                            isActive ? 'bg-green-DEFAULT border-green-DEFAULT text-void shadow-glow-green animate-pulse' :
                            isNext ? 'bg-cyan-muted border-cyan-DEFAULT/30 text-cyan-DEFAULT' :
                            'bg-white/[0.03] border-white/[0.07] text-text-muted'
                          )}
                        >
                          {isPassed ? '✓' : isActive ? '●' : i + 1}
                        </motion.div>
                        {i < Math.min(total, 7) - 1 && (
                          <div className={clsx('flex-1 h-px', isPassed ? 'bg-green-DEFAULT/35' : 'bg-white/[0.06]')} />
                        )}
                      </React.Fragment>
                    );
                  })}
                  {total > 7 && <span className="text-[9px] text-text-muted ml-1">+{total - 7}</span>}
                </div>
              ) : (
                <div className="text-[10px] text-text-muted">Building signal plan...</div>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
