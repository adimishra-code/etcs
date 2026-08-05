import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft, Zap, Navigation, Clock,
  AlertTriangle, Loader, CheckCircle, RefreshCw,
} from 'lucide-react';
import { usePortalStore } from '../../store';
import { emergencyApi } from '../../services/api';
import { CreateEmergencyResult, RoutePreviewResult } from '../../types';

interface Props {
  onBack:   () => void;
  onActive: () => void;
}

// Decode polyline (not for display — just to validate it exists)
function formatDistance(m: number): string {
  if (m < 1000) return `${m.toFixed(0)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

function congestionLabel(score: number): { label: string; color: string } {
  if (score < 0.3) return { label: 'Clear',    color: '#00E676' };
  if (score < 0.6) return { label: 'Moderate', color: '#FFAB00' };
  return               { label: 'Heavy',    color: '#FF1744' };
}

export const StepPreview: React.FC<Props> = ({ onBack, onActive }) => {
  const {
    selectedVehicleType, startLocation, destination,
    startAddress, destAddress,
    previewResult, isPreviewLoading, previewError,
    isCreating, createError,
    setPreviewResult, setPreviewLoading, setPreviewError,
    setCreating, setCreateError,
    upsertEmergency, selectVehicle,
  } = usePortalStore();

  // Load preview on mount
  useEffect(() => {
    if (previewResult) return; // already loaded
    void fetchPreview();
  }, []);

  const fetchPreview = async () => {
    if (!selectedVehicleType) return;
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const sl = startLocation?.lat !== undefined
        ? { lat: startLocation.lat, lng: startLocation.lng }
        : previewResult?.origin
          ? { lat: previewResult.origin.lat, lng: previewResult.origin.lng }
          : { address: startAddress };
      const dl = destination?.lat !== undefined
        ? { lat: destination.lat, lng: destination.lng }
        : previewResult?.destination
          ? { lat: previewResult.destination.lat, lng: previewResult.destination.lng }
          : { address: destAddress };

      const res = await emergencyApi.preview({
        vehicleType: selectedVehicleType,
        startLocation: sl,
        destination: dl,
      }) as { data: RoutePreviewResult };

      setPreviewResult(res.data);
    } catch (err: unknown) {
      const e = err as { message?: string };
      setPreviewError(e.message ?? 'Failed to generate route preview');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleActivate = async () => {
    if (!selectedVehicleType || !previewResult) return;
    setCreating(true);
    setCreateError('');
    try {
      const sl = startLocation?.lat !== undefined
        ? { lat: startLocation.lat, lng: startLocation.lng }
        : previewResult?.origin
          ? { lat: previewResult.origin.lat, lng: previewResult.origin.lng }
          : { address: startAddress };
      const dl = destination?.lat !== undefined
        ? { lat: destination.lat, lng: destination.lng }
        : previewResult?.destination
          ? { lat: previewResult.destination.lat, lng: previewResult.destination.lng }
          : { address: destAddress };

      const res = await emergencyApi.create({
        vehicleType: selectedVehicleType,
        startLocation: sl,
        destination: dl,
        isSimulated: false,
      }) as { data: CreateEmergencyResult };

      const d = res.data;
      // Add to active emergencies immediately
      upsertEmergency({
        vehicleId:    d.vehicle.id,
        callSign:     d.vehicle.callSign,
        vehicleType:  d.vehicle.vehicleType,
        priority:     d.vehicle.priority,
        status:       d.vehicle.status,
        destination:  d.vehicle.destination,
        destinationLat: d.vehicle.destinationLat,
        destinationLng: d.vehicle.destinationLng,
        etaSeconds:   d.route.etaSeconds,
        livePosition: d.vehicle.livePosition ? { ...d.vehicle.livePosition as { lat: number; lng: number }, speed: 0, heading: 0, updatedAt: new Date().toISOString() } : undefined,
        route: {
          id:              d.route.id,
          encodedPolyline: d.route.encodedPolyline,
          distanceMeters:  d.route.distanceMeters,
          etaSeconds:      d.route.etaSeconds,
          junctionCount:   d.route.junctionCount,
          congestionScore: d.route.congestionScore,
        },
        corridor: {
          id:              d.corridorSession.id,
          status:          d.corridorSession.status,
          signalPlanCount: d.corridorSession.signalPlanCount,
          etaSeconds:      d.eta.seconds,
        },
      });
      selectVehicle(d.vehicle.id);

      onActive();
    } catch (err: unknown) {
      const e = err as { message?: string };
      setCreateError(e.message ?? 'Failed to activate emergency');
    } finally {
      setCreating(false);
    }
  };

  const r = previewResult;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <div>
        <h2 className="text-xl font-bold text-txt-primary">Route Preview</h2>
        <p className="text-txt-muted text-sm mt-1">Review before activating the emergency corridor</p>
      </div>

      {/* Loading */}
      {isPreviewLoading && (
        <div className="flex flex-col items-center gap-3 py-12">
          <Loader size={28} className="animate-spin" style={{ color: '#00E5FF' }} />
          <p className="text-sm text-txt-muted">Computing route via Google Maps...</p>
        </div>
      )}

      {/* Error */}
      {previewError && !isPreviewLoading && (
        <div className="space-y-3">
          <div className="flex items-start gap-3 px-4 py-3 rounded-xl border"
            style={{ background: 'rgba(255,23,68,0.08)', borderColor: 'rgba(255,23,68,0.3)', color: '#FF1744' }}>
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Route generation failed</p>
              <p className="text-xs mt-0.5" style={{ color: '#CC1236' }}>{previewError}</p>
            </div>
          </div>
          <button onClick={fetchPreview} className="btn btn-outline w-full gap-2">
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {/* Route details */}
      {r && !isPreviewLoading && (
        <AnimatePresence>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">

            {/* Key metrics */}
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'ETA', value: r.eta.formatted, icon: <Clock size={14} />, color: '#00E676' },
                { label: 'Distance', value: formatDistance(r.route.distanceMeters), icon: <Navigation size={14} />, color: '#00E5FF' },
                { label: 'Signals', value: `${r.route.junctionCount}`, icon: <Zap size={14} />, color: '#FFAB00' },
              ].map(m => (
                <div key={m.label} className="card p-3 text-center">
                  <div className="flex justify-center mb-1.5" style={{ color: m.color }}>{m.icon}</div>
                  <div className="mono text-lg font-bold" style={{ color: m.color }}>{m.value}</div>
                  <div className="label mt-1">{m.label}</div>
                </div>
              ))}
            </div>

            {/* Traffic */}
            {(() => {
              const cong = congestionLabel(r.route.congestionScore);
              return (
                <div className="flex items-center justify-between px-4 py-3 rounded-xl"
                  style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <span className="text-sm text-txt-muted">Traffic Conditions</span>
                  <span className="text-sm font-semibold" style={{ color: cong.color }}>{cong.label}</span>
                </div>
              );
            })()}

            {/* Corridor info */}
            <div className="flex items-center justify-between px-4 py-3 rounded-xl"
              style={{ background: 'rgba(0,230,118,0.06)', border: '1px solid rgba(0,230,118,0.2)' }}>
              <div className="flex items-center gap-2">
                <CheckCircle size={15} style={{ color: '#00E676' }} />
                <span className="text-sm text-txt-muted">Green corridor ready</span>
              </div>
              <span className="text-sm font-semibold" style={{ color: '#00E676' }}>
                {r.corridorSession.signalPlanCount} signals
              </span>
            </div>

            {/* Warnings */}
            {r.route.warnings.length > 0 && (
              <div className="px-3 py-2.5 rounded-xl border text-xs"
                style={{ background: 'rgba(255,171,0,0.08)', borderColor: 'rgba(255,171,0,0.25)', color: '#FFAB00' }}>
                <AlertTriangle size={12} className="inline mr-1.5" />
                {r.route.warnings[0]}
              </div>
            )}

            {/* Approval notice */}
            {r.corridorSession.requiresOperatorApproval && (
              <div className="px-3 py-2.5 rounded-xl border text-xs"
                style={{ background: 'rgba(255,171,0,0.08)', borderColor: 'rgba(255,171,0,0.25)', color: '#FFAB00' }}>
                <AlertTriangle size={12} className="inline mr-1.5" />
                Corridor activation requires supervisor approval due to route conflict
              </div>
            )}

            {typeof r.conflictCount === 'number' && r.conflictCount > 0 && (
              <div className="px-3 py-2.5 rounded-xl border text-xs"
                style={{ background: 'rgba(255,23,68,0.08)', borderColor: 'rgba(255,23,68,0.25)', color: '#FF1744' }}>
                <AlertTriangle size={12} className="inline mr-1.5" />
                {r.conflictCount} conflicting corridor(s) detected
              </div>
            )}

            {/* Activate error */}
            {createError && (
              <div className="px-3 py-2.5 rounded-xl border text-sm"
                style={{ background: 'rgba(255,23,68,0.08)', borderColor: 'rgba(255,23,68,0.3)', color: '#FF1744' }}>
                {createError}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      )}

      {/* Actions */}
      <div className="flex gap-3 pt-1">
        <button onClick={onBack} disabled={isCreating} className="btn btn-outline" style={{ minWidth: 100 }}>
          <ChevronLeft size={16} /> Back
        </button>
        <button
          onClick={handleActivate}
          disabled={isPreviewLoading || !!previewError || isCreating}
          className="btn btn-danger flex-1"
          style={{ fontSize: 15, fontWeight: 600 }}
        >
          {isCreating
            ? <><Loader size={16} className="animate-spin" />Activating...</>
            : <><Zap size={16} />Activate Emergency Corridor</>
          }
        </button>
      </div>
    </motion.div>
  );
};
