import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Radio, Lock, Unlock, RefreshCw } from 'lucide-react';
import { useStore, useSignalsByState } from '../../store';
import { SignalData, SignalState } from '../../types';
import { signalApi } from '../../services/api';
import { formatDistanceToNow } from 'date-fns';
import clsx from 'clsx';

const STATE_CFG: Record<SignalState, { dot: string; chipClass: string; label: string; glow?: string }> = {
  green:           { dot: 'bg-green-DEFAULT',  chipClass: 'chip chip-green',  label: 'Green' },
  red:             { dot: 'bg-red-DEFAULT',    chipClass: 'chip chip-red',    label: 'Red' },
  amber:           { dot: 'bg-amber-DEFAULT',  chipClass: 'chip chip-amber',  label: 'Amber' },
  emergency_green: { dot: 'bg-green-neon animate-pulse-glow', chipClass: 'chip chip-green', label: 'Emergency', glow: 'shadow-glow-green border-glow-green' },
  manual_override: { dot: 'bg-cyan-DEFAULT animate-pulse',    chipClass: 'chip chip-cyan',  label: 'Override',  glow: 'shadow-glow-cyan border-glow-cyan' },
  flashing_amber:  { dot: 'bg-amber-DEFAULT animate-blink-slow', chipClass: 'chip chip-amber', label: 'Flashing' },
  off:             { dot: 'bg-text-muted',      chipClass: 'chip bg-white/[0.04] border-white/[0.06] text-text-muted', label: 'Off' },
};

const SignalCard = React.forwardRef<HTMLDivElement, { signal: SignalData }>(({ signal }, ref) => {
  const cfg = STATE_CFG[signal.currentState];
  const [busy, setBusy] = useState(false);

  const override = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try { await signalApi.manualOverride(signal.id, 'force_green', 'Manual operator override', 60); }
    catch { } finally { setBusy(false); }
  };

  const release = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try { await signalApi.releaseOverride(signal.id); }
    catch { } finally { setBusy(false); }
  };

  return (
    <motion.div ref={ref} layout initial={{ opacity:0, scale:0.94 }} animate={{ opacity:1, scale:1 }}
      className={clsx('p-2.5 rounded-lg border glass-3 glass-hover transition-all duration-150', cfg.glow ?? 'border-white/[0.05]')}
    >
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className={clsx('w-2 h-2 rounded-full shrink-0', cfg.dot)} />
        <span className="telemetry text-[10px] text-text-secondary font-medium truncate flex-1">{signal.junctionId}</span>
      </div>
      <div className="mb-1.5">
        <span className={cfg.chipClass}>{cfg.label}</span>
      </div>
      <div className="text-[9px] text-text-muted mb-2">
        {formatDistanceToNow(new Date(signal.stateChangedAt), { addSuffix: true })}
      </div>
      <button
        onClick={signal.isUnderManualOverride ? release : override}
        disabled={busy}
        className={clsx(
          'w-full flex items-center justify-center gap-1 py-1 rounded border text-[10px] transition-all duration-120',
          signal.isUnderManualOverride
            ? 'bg-cyan-muted border-cyan-DEFAULT/25 text-cyan-DEFAULT hover:bg-cyan-DEFAULT/15'
            : 'bg-white/[0.03] border-white/[0.06] text-text-muted hover:text-amber-DEFAULT hover:border-amber-DEFAULT/25'
        )}
      >
        {busy ? <RefreshCw size={8} className="animate-spin" /> :
          signal.isUnderManualOverride ? <><Unlock size={8} /> Release</> : <><Lock size={8} /> Override</>}
      </button>
    </motion.div>
  );
});
SignalCard.displayName = 'SignalCard';

export const SignalPanel: React.FC = () => {
  const { signals } = useStore();
  const stats = useSignalsByState();
  const [filter, setFilter] = useState<SignalState | 'all'>('all');
  const all = Array.from(signals.values());
  const filtered = filter === 'all' ? all : all.filter(s => s.currentState === filter);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2.5">
          <div className="w-5 h-5 rounded flex items-center justify-center bg-cyan-muted">
            <Radio size={11} className="text-cyan-DEFAULT" />
          </div>
          <span className="text-[12px] font-semibold text-text-primary">Signal Control</span>
          <span className="chip bg-white/[0.04] border-white/[0.06] text-text-muted">{stats.total}</span>
        </div>
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-4 border-b border-white/[0.04]">
        {[
          { l:'Green',  v: stats.green,     color:'text-green-DEFAULT' },
          { l:'Red',    v: stats.red,       color:'text-red-DEFAULT' },
          { l:'Emrg',   v: stats.emergency, color:'text-green-neon' },
          { l:'Ovrd',   v: stats.override,  color:'text-cyan-DEFAULT' },
        ].map(s => (
          <div key={s.l} className="flex flex-col items-center py-2.5 border-r border-white/[0.04] last:border-r-0">
            <span className={clsx('telemetry text-[15px] font-bold', s.color)}>{s.v}</span>
            <span className="text-[9px] text-text-muted uppercase tracking-wider mt-0.5">{s.l}</span>
          </div>
        ))}
      </div>

      {/* Filter pills */}
      <div className="flex gap-1 px-2.5 py-2 border-b border-white/[0.04] overflow-x-auto">
        {(['all', 'emergency_green', 'manual_override', 'green', 'red'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={clsx(
              'whitespace-nowrap px-2.5 py-1 rounded-full text-[10px] font-medium border transition-all duration-120',
              filter === f ? 'bg-cyan-muted text-cyan-DEFAULT border-cyan-DEFAULT/25' : 'text-text-muted border-transparent hover:text-text-secondary'
            )}
          >
            {f === 'all' ? 'All' : STATE_CFG[f]?.label ?? f}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10">
            <Radio size={18} className="text-text-muted" />
            <span className="text-[11px] text-text-muted">No signals loaded</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <AnimatePresence mode="popLayout">
              {filtered.map(s => <SignalCard key={s.id} signal={s} />)}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
};
