import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { EmergencyPanel } from '../emergency/EmergencyPanel';
import { SignalPanel } from '../signals/SignalPanel';
import { AlertsPanel } from './AlertsPanel';
import { YOLOPanel } from '../yolo/YOLOPanel';
import { SimulationPanel } from './SimulationPanel';
import { useStore } from '../../store';
import { PanelSkeleton } from '../Skeleton';
import { Zap, Radio, Bell, Eye, PlayCircle } from 'lucide-react';
import clsx from 'clsx';

type Tab = 'emergency' | 'signals' | 'alerts' | 'yolo' | 'simulation';

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode; accent: string }> = [
  { id:'emergency',  label:'Response', icon:<Zap size={11}/>,        accent:'text-red-DEFAULT' },
  { id:'signals',    label:'Signals',  icon:<Radio size={11}/>,       accent:'text-cyan-DEFAULT' },
  { id:'alerts',     label:'Alerts',   icon:<Bell size={11}/>,        accent:'text-amber-DEFAULT' },
  { id:'yolo',       label:'Vision',   icon:<Eye size={11}/>,         accent:'text-purple-neon' },
  { id:'simulation', label:'Sim',      icon:<PlayCircle size={11}/>,  accent:'text-green-DEFAULT' },
];

export const RightPanelStack: React.FC = () => {
  const [activeTab, setActiveTab] = useState<Tab>('emergency');
  const { unreadAlertCount, activePanel } = useStore();

  useEffect(() => {
    if (activePanel === 'emergency' || activePanel === 'signals' || activePanel === 'yolo' || activePanel === 'simulation') {
      setActiveTab(activePanel);
    } else if (activePanel === 'analytics') {
      setActiveTab('alerts');
    }
  }, [activePanel]);

  return (
    <div className="flex flex-col h-full">
      {/* Tab bar */}
      <div className="flex border-b border-white/[0.04] shrink-0 bg-gradient-to-r from-white/[0.012] to-transparent">
        {TABS.map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)} title={tab.label}
              className={clsx(
                'relative flex-1 flex flex-col items-center justify-center py-2.5 gap-0.5 text-[10px] font-medium transition-all duration-120',
                isActive ? 'text-text-primary' : 'text-text-muted hover:text-text-secondary'
              )}
            >
              {isActive && (
                <motion.div layoutId="activeRightTab" className="absolute inset-0 bg-gradient-to-b from-white/[0.04] to-transparent"
                  transition={{ type:'spring', stiffness:400, damping:32 }}/>
              )}
              <span className={clsx('relative z-10 transition-all duration-120', isActive && tab.accent)}>{tab.icon}</span>
              <span className="relative z-10 hidden sm:block">{tab.label}</span>
              {tab.id === 'alerts' && unreadAlertCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[14px] h-3.5 flex items-center justify-center rounded-full bg-red-DEFAULT text-[8px] font-bold text-white px-0.5 z-10 shadow-glow-red">
                  {unreadAlertCount}
                </span>
              )}
              {isActive && (
                <motion.div layoutId="activeRightTabBar" className={clsx('absolute bottom-0 left-0 right-0 h-[1.5px]', tab.accent.replace('text-','bg-'))}/>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-hidden relative">
        <AnimatePresence mode="wait">
          <motion.div key={activeTab}
            initial={{ opacity:0, y:3 }} animate={{ opacity:1, y:0 }} exit={{ opacity:0, y:-3 }}
            transition={{ duration:0.12 }}
            className="absolute inset-0"
          >
            {activeTab === 'emergency'  && <EmergencyPanel />}
            {activeTab === 'signals'    && <SignalPanel />}
            {activeTab === 'alerts'     && <AlertsPanel />}
            {activeTab === 'yolo'       && <YOLOPanel />}
            {activeTab === 'simulation' && <SimulationPanel />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
