import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, AlertTriangle, Info, CheckCircle, X } from 'lucide-react';
import { useStore, useUnacknowledgedAlerts } from '../../store';
import { Alert, AlertSeverity } from '../../types';
import { alertApi } from '../../services/api';
import { formatDistanceToNow } from 'date-fns';
import clsx from 'clsx';

const SEV: Record<AlertSeverity, { icon: React.ReactNode; chipClass: string; dot: string; glow?: string }> = {
  critical: { icon: <AlertTriangle size={10} />, chipClass: 'chip chip-red',   dot: 'bg-red-DEFAULT',   glow: 'border-red-DEFAULT/25 shadow-glow-red' },
  warning:  { icon: <AlertTriangle size={10} />, chipClass: 'chip chip-amber', dot: 'bg-amber-DEFAULT', glow: 'border-amber-DEFAULT/25' },
  info:     { icon: <Info size={10} />,           chipClass: 'chip chip-blue',  dot: 'bg-blue-neon',     glow: '' },
};

const AlertRow = React.forwardRef<HTMLDivElement, { alert: Alert }>(({ alert }, ref) => {
  const { acknowledgeAlert } = useStore();
  const cfg = SEV[alert.severity];
  const [acking, setAcking] = useState(false);

  const ack = async () => {
    setAcking(true);
    try { await alertApi.acknowledge(alert.id); acknowledgeAlert(alert.id); }
    finally { setAcking(false); }
  };

  return (
    <motion.div ref={ref} layout
      initial={{ opacity:0, x:12, height:0 }}
      animate={{ opacity:1, x:0, height:'auto' }}
      exit={{ opacity:0, x:-12, height:0 }}
      transition={{ type:'spring', stiffness:380, damping:32 }}
      className={clsx(
        'p-2.5 rounded-lg border transition-all duration-150 overflow-hidden',
        alert.isAcknowledged
          ? 'opacity-35 glass-2 border-white/[0.03]'
          : clsx('glass-3', cfg.glow),
        alert.severity === 'critical' && !alert.isAcknowledged && 'animate-emergency-flash'
      )}
    >
      <div className="flex items-start gap-2">
        <span className={clsx('shrink-0 mt-0.5', alert.severity === 'critical' ? 'text-red-DEFAULT' : alert.severity === 'warning' ? 'text-amber-DEFAULT' : 'text-blue-neon')}>
          {cfg.icon}
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1 mb-0.5">
            <span className={clsx(
              'text-[11px] font-semibold leading-tight',
              alert.severity === 'critical' ? 'text-red-DEFAULT' : alert.severity === 'warning' ? 'text-amber-DEFAULT' : 'text-blue-neon'
            )}>{alert.title}</span>
            {!alert.isAcknowledged && (
              <button onClick={ack} className="shrink-0 w-4 h-4 rounded flex items-center justify-center text-text-muted hover:text-green-DEFAULT transition-colors">
                <CheckCircle size={10} />
              </button>
            )}
          </div>
          {alert.message && <p className="text-[10px] text-text-muted leading-relaxed line-clamp-2">{alert.message}</p>}
          <div className="flex items-center gap-2 mt-1.5">
            {alert.callSign && <span className="telemetry text-[9px] text-cyan-dim">{alert.callSign}</span>}
            <span className="text-[9px] text-text-muted ml-auto">
              {formatDistanceToNow(new Date(alert.createdAt), { addSuffix: true })}
            </span>
          </div>
        </div>
      </div>
    </motion.div>
  );
});
AlertRow.displayName = 'AlertRow';

export const AlertsPanel: React.FC = () => {
  const { alerts, clearAcknowledged } = useStore();
  const unacked = useUnacknowledgedAlerts();
  const [filter, setFilter] = useState<AlertSeverity | 'all'>('all');
  const filtered = filter === 'all' ? alerts : alerts.filter(a => a.severity === filter);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2.5">
          <div className="w-5 h-5 rounded flex items-center justify-center bg-amber-muted">
            <Bell size={11} className="text-amber-DEFAULT" />
          </div>
          <span className="text-[12px] font-semibold text-text-primary">Alerts</span>
          {unacked.length > 0 && (
            <motion.span key={unacked.length} initial={{ scale:1.3 }} animate={{ scale:1 }}
              className="chip chip-red">{unacked.length}</motion.span>
          )}
        </div>
        {alerts.some(a => a.isAcknowledged) && (
          <button onClick={clearAcknowledged} className="btn btn-ghost text-[10px]">
            <X size={10} />Clear
          </button>
        )}
      </div>

      <div className="flex gap-1 px-2.5 py-2 border-b border-white/[0.04]">
        {(['all','critical','warning','info'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={clsx(
              'px-2.5 py-1 rounded-full text-[10px] font-medium capitalize border transition-all duration-120',
              filter === f
                ? f === 'all' ? 'bg-white/[0.06] text-text-primary border-white/[0.1]'
                  : f === 'critical' ? 'chip chip-red' : f === 'warning' ? 'chip chip-amber' : 'chip chip-blue'
                : 'text-text-muted border-transparent hover:text-text-secondary'
            )}
          >{f}</button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        <AnimatePresence mode="popLayout">
          {filtered.length === 0 ? (
            <motion.div initial={{ opacity:0 }} animate={{ opacity:1 }}
              className="flex flex-col items-center gap-2 py-10">
              <CheckCircle size={18} className="text-green-DEFAULT" />
              <span className="text-[11px] text-text-muted">All clear</span>
            </motion.div>
          ) : filtered.map(a => <AlertRow key={a.id} alert={a} />)}
        </AnimatePresence>
      </div>
    </div>
  );
};
