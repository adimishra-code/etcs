import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Activity, Bell, Wifi, WifiOff, Clock, AlertTriangle, Zap, Shield } from 'lucide-react';
import { useStore, useCriticalAlerts, useActiveVehicles } from '../../store';
import { format } from 'date-fns';
import clsx from 'clsx';

export const TopBar: React.FC = () => {
  const { socketConnected, systemTime, tickSystemTime, unreadAlertCount } = useStore();
  const criticalAlerts = useCriticalAlerts();
  const activeVehicles = useActiveVehicles();

  useEffect(() => {
    const interval = setInterval(tickSystemTime, 1000);
    return () => clearInterval(interval);
  }, [tickSystemTime]);

  return (
    <header className="h-11 flex items-center justify-between px-4 border-b border-white/[0.045] bg-abyss/90 backdrop-blur-xl shrink-0 z-30 relative">
      {/* Subtle top border glow */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-DEFAULT/20 to-transparent" />

      {/* Left */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div className="relative flex items-center justify-center w-6 h-6">
            <Shield size={14} className="text-cyan-DEFAULT relative z-10" />
            <div className="absolute inset-0 bg-cyan-muted rounded" />
          </div>
          <span className="text-[11px] font-bold tracking-[0.22em] uppercase text-text-secondary">
            Emergency Traffic Control System
          </span>
        </div>
        <div className="sep-v h-4" />
        <div className="flex items-center gap-1.5">
          <Activity size={11} className="text-cyan-dim" />
          <span className="text-[11px] text-text-muted">
            <span className="telemetry text-cyan-DEFAULT font-bold">{activeVehicles.length}</span>
            <span className="ml-1">active units</span>
          </span>
        </div>
      </div>

      {/* Center — critical alert ticker */}
      <AnimatePresence>
        {criticalAlerts.length > 0 && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -4 }}
            transition={{ type: 'spring', stiffness: 400, damping: 28 }}
            className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1 rounded-full bg-red-muted border border-red-DEFAULT/30 shadow-glow-red"
            style={{ animation: 'emergencyFlash 1.4s ease-in-out infinite' }}
          >
            <AlertTriangle size={11} className="text-red-DEFAULT" />
            <span className="text-[11px] font-semibold text-red-DEFAULT tracking-wide">
              {criticalAlerts.length} CRITICAL ALERT{criticalAlerts.length > 1 ? 'S' : ''}
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-red-DEFAULT animate-pulse" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Right */}
      <div className="flex items-center gap-3.5">
        {/* Socket */}
        <div className="flex items-center gap-1.5">
          {socketConnected ? (
            <>
              <span className="status-dot live bg-green-DEFAULT" style={{ color: '#00E676' }} />
              <span className="text-[10px] font-semibold tracking-wider uppercase text-green-dim">Live</span>
            </>
          ) : (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-red-DEFAULT animate-pulse" />
              <span className="text-[10px] font-semibold tracking-wider uppercase text-red-dim">Offline</span>
            </>
          )}
        </div>

        <div className="sep-v h-3.5" />

        {/* Alerts */}
        {unreadAlertCount > 0 && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="relative flex items-center"
          >
            <Bell size={13} className="text-text-muted" />
            <motion.span
              key={unreadAlertCount}
              initial={{ scale: 1.3 }}
              animate={{ scale: 1 }}
              className="absolute -top-2 -right-1.5 min-w-[16px] h-4 flex items-center justify-center rounded-full bg-red-DEFAULT text-[9px] font-bold text-white px-1 shadow-glow-red"
            >
              {unreadAlertCount > 99 ? '99+' : unreadAlertCount}
            </motion.span>
          </motion.div>
        )}

        <div className="sep-v h-3.5" />

        {/* Clock */}
        <div className="flex items-center gap-2">
          <Clock size={11} className="text-text-muted" />
          <span className="telemetry text-[12px] font-bold text-text-secondary tracking-wider">
            {format(systemTime, 'HH:mm:ss')}
          </span>
          <span className="text-[10px] text-text-muted hidden sm:block">
            {format(systemTime, 'dd MMM yyyy')}
          </span>
        </div>
      </div>
    </header>
  );
};
