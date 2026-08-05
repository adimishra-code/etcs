import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Radio, Bell, Eye, PlayCircle, ChevronLeft, ChevronRight, Shield, Settings } from 'lucide-react';
import { useStore } from '../../store';
import clsx from 'clsx';

interface NavItem {
  id: string;
  icon: React.ReactNode;
  label: string;
  accent: string;
  glowClass: string;
}

const navItems: NavItem[] = [
  { id: 'emergency',  icon: <Zap size={16} />,        label: 'Response',  accent: 'text-red-DEFAULT',    glowClass: 'shadow-glow-red' },
  { id: 'signals',    icon: <Radio size={16} />,       label: 'Signals',   accent: 'text-cyan-DEFAULT',   glowClass: 'shadow-glow-cyan' },
  { id: 'yolo',       icon: <Eye size={16} />,         label: 'Vision',    accent: 'text-purple-neon',    glowClass: 'shadow-glow-purple' },
  { id: 'analytics',  icon: <Bell size={16} />,        label: 'Analytics', accent: 'text-blue-neon',      glowClass: 'shadow-glow-blue' },
  { id: 'simulation', icon: <PlayCircle size={16} />,  label: 'Simulate',  accent: 'text-green-DEFAULT',  glowClass: 'shadow-glow-green' },
];

export const Sidebar: React.FC = () => {
  const { sidebarCollapsed, setSidebarCollapsed, activePanel, setActivePanel, alerts } = useStore();
  const criticalCount = alerts.filter(a => a.severity === 'critical' && !a.isAcknowledged).length;

  return (
    <motion.aside
      initial={false}
      animate={{ width: sidebarCollapsed ? 54 : 196 }}
      transition={{ type: 'spring', stiffness: 320, damping: 32 }}
      className="relative flex flex-col h-full bg-abyss border-r border-white/[0.045] z-20 shrink-0 overflow-hidden"
    >
      {/* Right edge gradient */}
      <div className="absolute right-0 top-0 bottom-0 w-px bg-gradient-to-b from-transparent via-white/[0.06] to-transparent" />

      {/* Header */}
      <div className={clsx(
        'flex items-center h-11 border-b border-white/[0.045] px-3 shrink-0 bg-gradient-to-r from-cyan-muted/30 to-transparent',
        sidebarCollapsed ? 'justify-center' : 'justify-between'
      )}>
        {!sidebarCollapsed && (
          <motion.div
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Shield size={13} className="text-cyan-DEFAULT" />
              <div className="absolute -inset-1 bg-cyan-muted rounded-sm -z-10" />
            </div>
            <span className="text-[10px] font-bold tracking-[0.25em] uppercase text-cyan-DEFAULT">ETCS</span>
          </motion.div>
        )}
        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="w-6 h-6 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-white/[0.06] transition-all duration-120"
        >
          {sidebarCollapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 py-2 overflow-hidden">
        {navItems.map(item => {
          const isActive = activePanel === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActivePanel(item.id as typeof activePanel)}
              className={clsx(
                'relative w-full flex items-center gap-3 px-3.5 py-2.5 transition-all duration-150 group overflow-hidden',
                'hover:bg-white/[0.035]',
                isActive && 'bg-cyan-muted/60'
              )}
            >
              {/* Active left bar */}
              {isActive && (
                <motion.div
                  layoutId="sidebarActiveBar"
                  className="absolute left-0 top-1 bottom-1 w-[2.5px] rounded-r-full bg-cyan-DEFAULT shadow-glow-cyan"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                />
              )}

              {/* Background fill for active */}
              {isActive && (
                <motion.div
                  layoutId="sidebarActiveBg"
                  className="absolute inset-0 bg-gradient-to-r from-cyan-muted/80 to-transparent"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                />
              )}

              <span className={clsx(
                'relative z-10 shrink-0 transition-all duration-150',
                isActive ? `${item.accent} drop-shadow-sm` : 'text-text-muted group-hover:text-text-secondary'
              )}>
                {item.icon}
              </span>

              <AnimatePresence>
                {!sidebarCollapsed && (
                  <motion.span
                    initial={{ opacity: 0, x: -4 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -4 }}
                    transition={{ duration: 0.15 }}
                    className={clsx(
                      'relative z-10 text-[12px] font-medium whitespace-nowrap',
                      isActive ? 'text-text-primary' : 'text-text-muted group-hover:text-text-secondary'
                    )}
                  >
                    {item.label}
                  </motion.span>
                )}
              </AnimatePresence>

              {/* Critical badge */}
              {item.id === 'emergency' && criticalCount > 0 && (
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  className="relative z-10 ml-auto min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-red-DEFAULT text-[9px] font-bold text-white shadow-glow-red"
                >
                  {criticalCount}
                </motion.span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="border-t border-white/[0.04] p-2">
        <button className={clsx(
          'w-full flex items-center gap-3 px-2.5 py-2 rounded text-text-muted hover:text-text-secondary hover:bg-white/[0.04] transition-all duration-120',
        )}>
          <Settings size={14} className="shrink-0" />
          {!sidebarCollapsed && <span className="text-[11px]">Settings</span>}
        </button>
      </div>
    </motion.aside>
  );
};
