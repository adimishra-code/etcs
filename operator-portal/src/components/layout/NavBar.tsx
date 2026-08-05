import React from 'react';
import { Shield, LogOut, Wifi, WifiOff, Activity } from 'lucide-react';
import { usePortalStore } from '../../store';
import { motion } from 'framer-motion';

export const NavBar: React.FC = () => {
  const { user, logout, socketConnected, activeEmergencies } = usePortalStore();
  const activeCount = activeEmergencies.size;

  return (
    <nav className="h-14 border-b flex items-center justify-between px-6"
      style={{ background: '#111827', borderColor: 'rgba(255,255,255,0.06)' }}>

      {/* Left */}
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center"
          style={{ background: 'rgba(0,229,255,0.1)', border: '1px solid rgba(0,229,255,0.2)' }}>
          <Shield size={16} style={{ color: '#00E5FF' }} />
        </div>
        <div>
          <div className="text-sm font-semibold text-txt-primary">Operator Portal</div>
          <div className="text-xs text-txt-muted">Emergency Traffic Control</div>
        </div>
      </div>

      {/* Center — active count */}
      {activeCount > 0 && (
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          className="flex items-center gap-2 px-3 py-1 rounded-full"
          style={{ background: 'rgba(255,23,68,0.1)', border: '1px solid rgba(255,23,68,0.25)' }}
        >
          <Activity size={12} style={{ color: '#FF1744' }} className="animate-pulse" />
          <span className="text-xs font-semibold" style={{ color: '#FF1744' }}>
            {activeCount} Active Emergency{activeCount > 1 ? ' Calls' : ' Call'}
          </span>
        </motion.div>
      )}

      {/* Right */}
      <div className="flex items-center gap-4">
        {/* Socket status */}
        <div className="flex items-center gap-1.5">
          {socketConnected ? (
            <><Wifi size={13} style={{ color: '#00E676' }} /><span className="text-xs font-semibold" style={{ color: '#00B35A' }}>LIVE</span></>
          ) : (
            <><WifiOff size={13} style={{ color: '#FF1744' }} /><span className="text-xs" style={{ color: '#CC1236' }}>OFFLINE</span></>
          )}
        </div>

        <div style={{ width: 1, height: 16, background: 'rgba(255,255,255,0.08)' }} />

        {/* User */}
        {user && (
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold"
              style={{ background: 'rgba(0,229,255,0.15)', color: '#00E5FF', border: '1px solid rgba(0,229,255,0.2)' }}>
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div className="hidden sm:block">
              <div className="text-xs font-medium text-txt-primary">{user.name}</div>
              <div className="text-[10px] text-txt-muted capitalize">{user.role}</div>
            </div>
          </div>
        )}

        <button
          onClick={logout}
          className="flex items-center gap-1.5 px-2 py-1.5 rounded text-txt-muted hover:text-txt-primary hover:bg-white/[0.05] transition-all text-xs"
        >
          <LogOut size={13} />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    </nav>
  );
};
