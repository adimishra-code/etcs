import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Zap, Clock, Navigation, X, RefreshCw,
  AlertTriangle, Radio, Plus, Activity,
} from 'lucide-react';
import { usePortalStore } from '../../store';
import { emergencyApi } from '../../services/api';
import { ActiveEmergency } from '../../types';
import { formatDistanceToNow } from 'date-fns';

const TYPE_CFG: Record<string, { emoji: string; color: string; border: string; bg: string }> = {
  ambulance:  { emoji: '🚑', color: '#FF1744', border: 'rgba(255,23,68,0.3)',    bg: 'rgba(255,23,68,0.06)' },
  fire_truck: { emoji: '🚒', color: '#FFAB00', border: 'rgba(255,171,0,0.3)',   bg: 'rgba(255,171,0,0.06)' },
  police:     { emoji: '🚓', color: '#448AFF', border: 'rgba(68,138,255,0.3)',  bg: 'rgba(68,138,255,0.06)' },
  command:    { emoji: '🚐', color: '#D500F9', border: 'rgba(213,0,249,0.3)',   bg: 'rgba(213,0,249,0.06)' },
};

function etaFmt(s?: number): string {
  if (!s || s <= 0) return '—';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const UpdateDestModal: React.FC<{
  vehicleId: string;
  onClose: () => void;
}> = ({ vehicleId, onClose }) => {
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleUpdate = async () => {
    if (!address.trim()) { setError('Enter a destination'); return; }
    setLoading(true);
    setError('');
    try {
      await emergencyApi.updateDestination(vehicleId, { address: address.trim() });
      onClose();
    } catch (err: unknown) {
      setError((err as { message?: string }).message ?? 'Update failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.7)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <motion.div
        initial={{ scale: 0.95, y: 8 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.95, y: 8 }}
        className="card p-6 w-full max-w-sm"
      >
        <div className="flex items-center justify-between mb-5">
          <h3 className="font-bold text-txt-primary">Update Destination</h3>
          <button onClick={onClose} style={{ color: '#4A5670' }}><X size={16} /></button>
        </div>

        <div className="space-y-3">
          <input
            className="input"
            placeholder="New destination address..."
            value={address}
            onChange={e => setAddress(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleUpdate()}
            autoFocus
          />
          {error && (
            <p className="text-xs flex items-center gap-1.5" style={{ color: '#FF1744' }}>
              <AlertTriangle size={12} />{error}
            </p>
          )}
          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="btn btn-outline flex-1">Cancel</button>
            <button onClick={handleUpdate} disabled={loading} className="btn btn-primary flex-1">
              {loading ? <><RefreshCw size={13} className="animate-spin" />Updating...</> : <>Update Route</>}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

const EmergencyCard: React.FC<{ e: ActiveEmergency }> = ({ e }) => {
  const { selectVehicle, selectedVehicleId, removeEmergency } = usePortalStore();
  const [cancelling, setCancelling]     = useState(false);
  const [showUpdate, setShowUpdate]     = useState(false);
  const isSelected = selectedVehicleId === e.vehicleId;
  const cfg = TYPE_CFG[e.vehicleType] ?? TYPE_CFG.ambulance;

  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  const handleCancel = async () => {
    setCancelling(true);
    setShowCancelConfirm(false);
    try {
      await emergencyApi.cancel(e.vehicleId, 'operator_cancelled');
      removeEmergency(e.vehicleId);
    } catch { /* socket event will clean up */ }
    finally { setCancelling(false); }
  };

  return (
    <>
      <motion.div
        layout
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -12 }}
        onClick={() => selectVehicle(isSelected ? null : e.vehicleId)}
        className="rounded-xl border cursor-pointer overflow-hidden transition-all duration-150"
        style={{
          background: isSelected ? cfg.bg : 'rgba(26,34,53,0.7)',
          borderColor: isSelected ? cfg.color : 'rgba(255,255,255,0.06)',
          boxShadow: isSelected ? `0 0 16px ${cfg.color}25` : 'none',
        }}
      >
        {/* Header */}
        <div className="flex items-center gap-2.5 px-3.5 pt-3.5 pb-2">
          <span className="text-2xl">{cfg.emoji}</span>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm mono" style={{ color: cfg.color }}>{e.callSign}</div>
            <div className="text-xs capitalize" style={{ color: '#8A9BC0' }}>
              {e.vehicleType.replace('_', ' ')}
            </div>
          </div>
          {/* GPS freshness dot */}
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: e.gpsIsFresh !== false ? '#00E676' : '#FF1744' }}
            title={e.gpsIsFresh !== false ? 'GPS active' : 'GPS stale'}
          />
          <button
            onClick={e2 => { e2.stopPropagation(); setShowCancelConfirm(true); }}
            disabled={cancelling}
            className="w-6 h-6 flex items-center justify-center rounded transition-all ml-1"
            style={{ color: '#4A5670' }}
            onMouseEnter={e2 => (e2.currentTarget.style.color = '#FF1744')}
            onMouseLeave={e2 => (e2.currentTarget.style.color = '#4A5670')}
          >
            {cancelling ? <RefreshCw size={11} className="animate-spin" /> : <X size={11} />}
          </button>
        </div>

        {/* Metrics row */}
        <div className="grid grid-cols-3 gap-1 px-3.5 pb-3">
          {[
            { label: 'ETA',    value: etaFmt(e.etaSeconds),                   color: '#00E676' },
            { label: 'Speed',  value: `${Math.round(e.currentSpeed ?? 0)} km/h`, color: '#FFAB00' },
            { label: 'Status', value: (e.status ?? '').replace('_', ' '),      color: '#8A9BC0' },
          ].map(m => (
            <div key={m.label}>
              <div className="text-[9px] uppercase tracking-wider mb-0.5" style={{ color: '#4A5670' }}>{m.label}</div>
              <div className="mono text-xs font-semibold capitalize" style={{ color: m.color }}>{m.value}</div>
            </div>
          ))}
        </div>

        {/* Corridor bar */}
        {e.corridor && (
          <div className="mx-3.5 mb-3 flex items-center gap-2 px-2.5 py-1.5 rounded-lg"
            style={{ background: 'rgba(0,230,118,0.08)', border: '1px solid rgba(0,230,118,0.2)' }}>
            <Radio size={11} style={{ color: '#00E676' }} className="animate-pulse shrink-0" />
            <span className="text-xs" style={{ color: '#00B35A' }}>
              Corridor active · {e.corridor.signalPlanCount} signals
            </span>
          </div>
        )}

        {/* Destination */}
        {e.destination && (
          <div className="flex items-center gap-1.5 px-3.5 pb-3 pt-0">
            <Navigation size={10} style={{ color: '#4A5670' }} className="shrink-0" />
            <span className="text-xs truncate" style={{ color: '#4A5670' }}>{e.destination}</span>
          </div>
        )}

        {/* Actions */}
        <div className="border-t flex" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
          <button
            onClick={ev => { ev.stopPropagation(); setShowUpdate(true); }}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-medium transition-colors border-r"
            style={{ color: '#8A9BC0', borderColor: 'rgba(255,255,255,0.06)' }}
            onMouseEnter={ev => (ev.currentTarget.style.color = '#EFF4FF')}
            onMouseLeave={ev => (ev.currentTarget.style.color = '#8A9BC0')}
          >
            <Navigation size={12} /> Update Dest
          </button>
          <button
            onClick={ev => { ev.stopPropagation(); selectVehicle(isSelected ? null : e.vehicleId); }}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-medium transition-colors"
            style={{ color: isSelected ? '#00E5FF' : '#8A9BC0' }}
          >
            <Activity size={12} /> {isSelected ? 'Tracking' : 'Track'}
          </button>
        </div>
      </motion.div>

      <AnimatePresence>
        {showUpdate && <UpdateDestModal vehicleId={e.vehicleId} onClose={() => setShowUpdate(false)} />}
      </AnimatePresence>

      <AnimatePresence>
        {showCancelConfirm && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.7)' }}
            onClick={ev => { if (ev.target === ev.currentTarget) setShowCancelConfirm(false); }}
          >
            <motion.div
              initial={{ scale: 0.95, y: 8 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 8 }}
              className="card p-6 w-full max-w-sm"
            >
              <div className="flex items-start gap-3 mb-5">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: 'rgba(255,23,68,0.1)', border: '1px solid rgba(255,23,68,0.25)' }}>
                  <AlertTriangle size={16} style={{ color: '#FF1744' }} />
                </div>
                <div>
                  <h3 className="font-bold text-txt-primary">Cancel Emergency?</h3>
                  <p className="text-sm mt-1" style={{ color: '#8A9BC0' }}>
                    This will cancel the active corridor for <strong style={{ color: cfg.color }}>{e.callSign}</strong> and deactivate all green signals.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setShowCancelConfirm(false)} className="btn btn-outline flex-1">
                  Keep Active
                </button>
                <button onClick={handleCancel} disabled={cancelling} className="btn btn-danger flex-1">
                  {cancelling ? <><RefreshCw size={13} className="animate-spin" />Cancelling...</> : <>Cancel Emergency</>}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

interface Props { onNewEmergency: () => void; }

export const ActiveEmergencies: React.FC<Props> = ({ onNewEmergency }) => {
  const { activeEmergencies } = usePortalStore();
  const list = Array.from(activeEmergencies.values()).sort((a, b) => a.priority - b.priority);

  // Poll active emergencies from backend on mount
  useEffect(() => {
    const load = async () => {
      try {
        const res = await emergencyApi.getActive() as {
          data: {
            emergencies: Array<{
              vehicleId: string; callSign: string; vehicleType: string;
              priority: number; status: string; destination?: string;
              destinationLat?: number; destinationLng?: number;
              etaSeconds?: number; currentSpeed?: number; gpsIsFresh?: boolean;
              livePosition?: { lat: number; lng: number; speed: number; heading: number };
              route?: { encodedPolyline: string; etaSeconds: number; totalDistanceMeters: number; junctionIds: string[]; congestionScore: number; _id: string };
              corridor?: { status: string; signalPlan: unknown[]; etaSeconds: number; _id: string };
            }>;
          };
        };
        const store = usePortalStore.getState();
        res.data.emergencies.forEach(v => {
          store.upsertEmergency({
            vehicleId:    String(v.vehicleId),
            callSign:     v.callSign,
            vehicleType:  v.vehicleType as ActiveEmergency['vehicleType'],
            priority:     v.priority,
            status:       v.status,
            destination:  v.destination,
            destinationLat: v.destinationLat,
            destinationLng: v.destinationLng,
            etaSeconds:   v.etaSeconds,
            currentSpeed: v.currentSpeed,
            gpsIsFresh:   v.gpsIsFresh,
            livePosition: v.livePosition
              ? { ...v.livePosition, updatedAt: new Date().toISOString() }
              : undefined,
            route: v.route ? {
              id:              String(v.route._id),
              encodedPolyline: v.route.encodedPolyline,
              distanceMeters:  v.route.totalDistanceMeters,
              etaSeconds:      v.route.etaSeconds,
              junctionCount:   v.route.junctionIds?.length ?? 0,
              congestionScore: v.route.congestionScore,
            } : undefined,
            corridor: v.corridor ? {
              id:              String(v.corridor._id),
              status:          v.corridor.status,
              signalPlanCount: Array.isArray(v.corridor.signalPlan) ? v.corridor.signalPlan.length : 0,
              etaSeconds:      v.corridor.etaSeconds,
            } : undefined,
          });
        });
      } catch { /* silent — socket keeps us updated */ }
    };
    load();
  }, []);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b"
        style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        <div className="flex items-center gap-2">
          <Zap size={15} style={{ color: '#FF1744' }} />
          <span className="font-semibold text-sm text-txt-primary">Active Emergencies</span>
          {list.length > 0 && (
            <span className="flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold"
              style={{ background: '#FF1744', color: '#fff' }}>{list.length}</span>
          )}
        </div>
        <button
          onClick={onNewEmergency}
          className="btn btn-outline text-xs gap-1 py-1.5 px-2.5"
        >
          <Plus size={13} /> New
        </button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        <AnimatePresence mode="popLayout">
          {list.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col items-center gap-3 py-12 text-center"
            >
              <div className="w-12 h-12 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <Zap size={20} style={{ color: '#4A5670' }} />
              </div>
              <div>
                <p className="text-sm text-txt-secondary">No active emergencies</p>
                <p className="text-xs mt-1" style={{ color: '#4A5670' }}>All systems clear</p>
              </div>
              <button onClick={onNewEmergency} className="btn btn-primary mt-2 text-sm">
                <Plus size={14} /> Create Emergency
              </button>
            </motion.div>
          ) : (
            list.map(e => <EmergencyCard key={e.vehicleId} e={e} />)
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
