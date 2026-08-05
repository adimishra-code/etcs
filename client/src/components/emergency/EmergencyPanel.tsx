import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, MapPin, Navigation, X, RefreshCw, Plus } from 'lucide-react';
import { emergencyApi } from '../../services/api';
import { useStore, useActiveVehicles } from '../../store';
import { VehicleType, Vehicle } from '../../types';
import clsx from 'clsx';

const VEHICLE_TYPES: Array<{ id: VehicleType; label: string; emoji: string; accent: string; chipClass: string }> = [
  { id: 'ambulance',  label: 'Ambulance',  emoji: '🚑', accent: 'text-red-DEFAULT',   chipClass: 'chip chip-red' },
  { id: 'fire_truck', label: 'Fire',       emoji: '🚒', accent: 'text-amber-DEFAULT', chipClass: 'chip chip-amber' },
  { id: 'police',     label: 'Police',     emoji: '🚓', accent: 'text-blue-neon',     chipClass: 'chip chip-blue' },
  { id: 'command',    label: 'Command',    emoji: '🚐', accent: 'text-purple-neon',   chipClass: 'chip chip-purple' },
];

const priorityBadge = (p: number) => {
  if (p === 1) return { label: 'P1', cls: 'chip chip-red' };
  if (p === 2) return { label: 'P2', cls: 'chip chip-amber' };
  return { label: 'P3', cls: 'chip chip-blue' };
};

const typeAccent = (type: VehicleType) => {
  const m: Record<VehicleType, string> = {
    ambulance: 'text-red-DEFAULT', fire_truck: 'text-amber-DEFAULT',
    police: 'text-blue-neon', command: 'text-purple-neon',
  };
  return m[type];
};

const typeDot = (type: VehicleType) => {
  const m: Record<VehicleType, string> = {
    ambulance: 'bg-red-DEFAULT', fire_truck: 'bg-amber-DEFAULT',
    police: 'bg-blue-neon', command: 'bg-purple-neon',
  };
  return m[type];
};

const fmt = (s?: number) => {
  if (!s) return '—';
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m/60)}h${m%60 ? ` ${m%60}m` : ''}`;
};

const CreateForm = React.forwardRef<HTMLDivElement, { onClose: () => void }>(({ onClose }, ref) => {
  const [vtype, setVtype]         = useState<VehicleType>('ambulance');
  const [startAddr, setStartAddr] = useState('');
  const [destAddr, setDestAddr]   = useState('');
  const [notes, setNotes]         = useState('');
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState('');
  const { mapClickMode, pendingStart, pendingDestination, setMapClickMode } = useStore();

  const submit = async () => {
    if (!startAddr && !pendingStart) return setError('Start location required');
    if (!destAddr && !pendingDestination) return setError('Destination required');
    setLoading(true); setError('');
    try {
      await emergencyApi.create({
        vehicleType: vtype,
        startLocation: pendingStart ?? { address: startAddr },
        destination: pendingDestination ?? { address: destAddr },
        notes,
      });
      useStore.getState().clearMapPending();
      onClose();
    } catch (e: unknown) { setError((e as { message?: string }).message ?? 'Failed'); }
    finally { setLoading(false); }
  };

  return (
    <motion.div ref={ref}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.22 }}
      className="overflow-hidden"
    >
      <div className="p-3 space-y-3 border-b border-white/[0.04] bg-gradient-to-b from-white/[0.015] to-transparent">
        {/* Vehicle type */}
        <div>
          <div className="section-label mb-2">Vehicle Type</div>
          <div className="grid grid-cols-4 gap-1.5">
            {VEHICLE_TYPES.map(t => (
              <button key={t.id} onClick={() => setVtype(t.id)}
                className={clsx(
                  'flex flex-col items-center gap-1 py-2.5 rounded-lg border text-center transition-all duration-120 relative overflow-hidden',
                  vtype === t.id
                    ? `${t.accent} border-current/30 bg-white/[0.06]`
                    : 'text-text-muted border-white/[0.05] hover:border-white/10 hover:bg-white/[0.03]'
                )}
              >
                {vtype === t.id && (
                  <div className="absolute inset-0 bg-current opacity-[0.07] pointer-events-none" />
                )}
                <span className="text-lg leading-none">{t.emoji}</span>
                <span className="text-[10px] font-semibold relative z-10">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Locations */}
        {(['Start', 'Destination'] as const).map((label, idx) => {
          const isPending = idx === 0 ? !!pendingStart : !!pendingDestination;
          const pending = idx === 0 ? pendingStart : pendingDestination;
          const addr = idx === 0 ? startAddr : destAddr;
          const setAddr = idx === 0 ? setStartAddr : setDestAddr;
          const clickMode = idx === 0 ? 'select_start' : 'select_destination';
          const isSelecting = mapClickMode === clickMode;
          const glowClass = idx === 0 ? 'border-glow-green' : 'border-glow-cyan';
          const textColor = idx === 0 ? 'text-green-DEFAULT' : 'text-cyan-DEFAULT';
          const Icon = idx === 0 ? MapPin : Navigation;

          return (
            <div key={label}>
              <div className="section-label mb-1.5">{label}</div>
              {isPending && pending ? (
                <motion.div initial={{ opacity:0, scale:0.97 }} animate={{ opacity:1, scale:1 }}
                  className={clsx('flex items-center gap-2 px-2.5 py-2 rounded-lg border', glowClass, 'bg-white/[0.04]')}>
                  <Icon size={11} className={clsx(textColor, 'shrink-0')} />
                  <span className={clsx('telemetry text-[11px] flex-1', textColor)}>{pending.lat.toFixed(5)}, {pending.lng.toFixed(5)}</span>
                  <button onClick={() => idx === 0 ? useStore.getState().setPendingStart(null) : useStore.getState().setPendingDestination(null)}
                    className="text-text-muted hover:text-text-primary transition-colors"><X size={10} /></button>
                </motion.div>
              ) : (
                <div className="flex gap-1.5">
                  <input className="input-dark flex-1" placeholder={`${label} address...`}
                    value={addr} onChange={e => setAddr(e.target.value)} />
                  <button onClick={() => setMapClickMode(isSelecting ? 'none' : clickMode)}
                    className={clsx('btn px-2.5', isSelecting ? 'btn-cyan border-glow-cyan' : 'btn-ghost')}>
                    <Icon size={11} />
                  </button>
                </div>
              )}
            </div>
          );
        })}

        <input className="input-dark" placeholder="Notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />

        {error && (
          <motion.div initial={{ opacity:0, y:-4 }} animate={{ opacity:1, y:0 }}
            className="px-2.5 py-2 rounded-lg bg-red-muted border border-red-DEFAULT/25 text-[11px] text-red-DEFAULT flex items-center gap-2">
            <X size={11} className="shrink-0" />{error}
          </motion.div>
        )}

        <div className="flex gap-2 pt-0.5">
          <button onClick={onClose} className="btn btn-ghost flex-1 text-xs">Cancel</button>
          <button onClick={submit} disabled={loading} className="btn btn-danger-solid flex-1 text-xs font-semibold gap-1.5">
            {loading ? <RefreshCw size={11} className="animate-spin" /> : <Zap size={11} />}
            {loading ? 'Dispatching...' : 'Dispatch Unit'}
          </button>
        </div>
      </div>
    </motion.div>
  );
});
CreateForm.displayName = 'CreateForm';

const VehicleCard = React.forwardRef<HTMLDivElement, { vehicle: Vehicle }>(({ vehicle }, ref) => {
  const [cancelling, setCancelling] = useState(false);
  const { selectVehicle, selectedVehicleId } = useStore();
  const isSelected = selectedVehicleId === vehicle.id;
  const pb = priorityBadge(vehicle.priority);
  const accent = typeAccent(vehicle.vehicleType);
  const dot = typeDot(vehicle.vehicleType);

  const cancel = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm(`Cancel ${vehicle.callSign}?`)) return;
    setCancelling(true);
    try { await emergencyApi.cancel(vehicle.id); } catch { }
    finally { setCancelling(false); }
  };

  return (
    <motion.div ref={ref} layout initial={{ opacity:0, y:8 }} animate={{ opacity:1, y:0 }} exit={{ opacity:0, scale:0.95 }}
      onClick={() => selectVehicle(isSelected ? null : vehicle.id)}
      className={clsx(
        'relative p-3 rounded-xl border cursor-pointer glass-hover transition-all duration-150 overflow-hidden',
        isSelected ? 'glass-4 border-cyan-DEFAULT/30 shadow-glow-cyan' : 'glass-3 border-white/[0.05]'
      )}
    >
      {isSelected && <div className="absolute inset-0 bg-gradient-to-br from-cyan-muted/30 to-transparent pointer-events-none" />}

      {/* Top row */}
      <div className="flex items-center gap-2 mb-2.5 relative z-10">
        <span className={clsx('status-dot live', dot)} style={{ color: `var(--${vehicle.vehicleType === 'ambulance' ? 'red' : vehicle.vehicleType === 'fire_truck' ? 'amber' : vehicle.vehicleType === 'police' ? 'blue' : 'purple'})` }} />
        <span className={clsx('telemetry text-[12px] font-bold', accent)}>{vehicle.callSign}</span>
        <span className={pb.cls}>{pb.label}</span>
        <span className={clsx('chip text-[9px] ml-auto', isSelected ? 'chip-cyan' : 'bg-white/[0.04] border-white/[0.06] text-text-muted')}>
          {vehicle.vehicleType.replace('_', ' ')}
        </span>
        <button onClick={cancel} disabled={cancelling}
          className="w-5 h-5 rounded flex items-center justify-center text-text-muted hover:text-red-DEFAULT hover:bg-red-muted transition-all ml-1">
          {cancelling ? <RefreshCw size={9} className="animate-spin" /> : <X size={9} />}
        </button>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-3 gap-2 relative z-10">
        {[
          { label: 'ETA', value: fmt(vehicle.etaSeconds), color: 'text-green-DEFAULT' },
          { label: 'Speed', value: `${Math.round(vehicle.currentSpeed??0)}`, unit: 'km/h', color: 'text-amber-DEFAULT' },
          { label: 'Status', value: (vehicle.status ?? '').replace('_',' '), color: 'text-text-secondary' },
        ].map(m => (
          <div key={m.label}>
            <div className="text-[9px] text-text-muted uppercase tracking-wider mb-0.5">{m.label}</div>
            <div className={clsx('telemetry text-[13px] font-bold', m.color)}>
              {m.value}{m.unit && <span className="text-[9px] font-normal ml-0.5">{m.unit}</span>}
            </div>
          </div>
        ))}
      </div>

      {vehicle.destination && (
        <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-white/[0.04] relative z-10">
          <Navigation size={9} className="text-text-muted shrink-0" />
          <span className="text-[10px] text-text-muted truncate">{vehicle.destination}</span>
        </div>
      )}

      {/* GPS freshness dot */}
      <div className={clsx('absolute top-3 right-8 w-1.5 h-1.5 rounded-full z-10',
        vehicle.gpsIsFresh ? 'bg-green-DEFAULT' : 'bg-red-DEFAULT animate-pulse')} />
    </motion.div>
  );
});
VehicleCard.displayName = 'VehicleCard';

export const EmergencyPanel: React.FC = () => {
  const [showCreate, setShowCreate] = useState(false);
  const activeVehicles = useActiveVehicles();

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2.5">
          <div className="w-5 h-5 rounded flex items-center justify-center bg-red-muted">
            <Zap size={11} className="text-red-DEFAULT" />
          </div>
          <span className="text-[12px] font-semibold text-text-primary">Emergency Response</span>
          {activeVehicles.length > 0 && (
            <motion.span key={activeVehicles.length} initial={{ scale: 1.3 }} animate={{ scale: 1 }}
              className="chip chip-red">{activeVehicles.length}</motion.span>
          )}
        </div>
        <button onClick={() => setShowCreate(v => !v)}
          className={clsx('btn text-[11px]', showCreate ? 'btn-ghost' : 'btn-red gap-1.5')}>
          {showCreate ? <X size={11} /> : <Plus size={11} />}
          {showCreate ? 'Close' : 'New'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <AnimatePresence>{showCreate && <CreateForm onClose={() => setShowCreate(false)} />}</AnimatePresence>

        <div className="p-2.5 space-y-2">
          <AnimatePresence mode="popLayout">
            {activeVehicles.length === 0 ? (
              <motion.div initial={{ opacity:0 }} animate={{ opacity:1 }}
                className="flex flex-col items-center gap-3 py-10 text-center">
                <div className="w-10 h-10 rounded-full glass-3 flex items-center justify-center">
                  <Zap size={16} className="text-text-muted" />
                </div>
                <div>
                  <p className="text-[12px] text-text-muted">No active emergencies</p>
                  <p className="text-[10px] text-text-dim mt-0.5">All clear</p>
                </div>
              </motion.div>
            ) : (
              activeVehicles.map(v => <VehicleCard key={v.id} vehicle={v} />)
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
