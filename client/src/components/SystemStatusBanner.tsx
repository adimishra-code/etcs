import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { WifiOff, AlertTriangle, RefreshCw } from 'lucide-react';
import { useStore } from '../store';

export const SystemStatusBanner: React.FC = () => {
  const { socketConnected, backendOnline } = useStore();

  const isDegraded = !socketConnected || backendOnline === false;
  if (!isDegraded) return null;

  const message = backendOnline === false
    ? 'Backend offline — displaying last known state'
    : 'Realtime connection lost — reconnecting…';

  return (
    <AnimatePresence>
      <motion.div
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: 'auto', opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="overflow-hidden shrink-0 z-40"
      >
        <div
          className="flex items-center gap-2.5 px-4 py-2 text-xs font-medium"
          style={{
            background: 'linear-gradient(to right, rgba(255,171,0,0.12), rgba(255,171,0,0.06))',
            borderBottom: '1px solid rgba(255,171,0,0.2)',
            color: '#FFAB00',
          }}
        >
          {backendOnline === false
            ? <WifiOff size={12} className="shrink-0" />
            : <RefreshCw size={12} className="shrink-0 animate-spin" />
          }
          <span>⚠ SYSTEM DEGRADED MODE — {message}</span>
          <span
            className="ml-auto px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
            style={{ background: 'rgba(255,171,0,0.15)', border: '1px solid rgba(255,171,0,0.3)' }}
          >
            Degraded
          </span>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
