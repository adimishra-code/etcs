import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ControlRoomLayout } from './components/layout/ControlRoomLayout';
import { LiveMap } from './components/map/LiveMap';
import { RightPanelStack } from './components/panels/RightPanelStack';
import { BottomStrip } from './components/panels/BottomStrip';
import { useSocket } from './hooks/useSocket';
import { useStore } from './store';
import { signalApi, emergencyApi, tokenStorage } from './services/api';
import { Shield, Zap, Wifi } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SystemStatusBanner } from './components/SystemStatusBanner';
import LoginPage from './components/auth/LoginPage';
import './styles/globals.css';

const LOAD_STEPS = [
  'Establishing encrypted connection...',
  'Authenticating system credentials...',
  'Loading signal topology...',
  'Fetching active emergencies...',
  'Initializing realtime stream...',
];

const LoadingScreen: React.FC = () => {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStep(s => Math.min(s + 1, LOAD_STEPS.length - 1)), 420);
    return () => clearInterval(id);
  }, []); // no deps — runs once

  return (
    <div className="fixed inset-0 bg-void flex flex-col items-center justify-center z-50">
      <div className="absolute inset-0 opacity-[0.03]"
        style={{ backgroundImage: 'linear-gradient(rgba(0,229,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(0,229,255,1) 1px, transparent 1px)', backgroundSize: '40px 40px' }} />

      <motion.div initial={{ opacity:0, y:12 }} animate={{ opacity:1, y:0 }} transition={{ duration:0.5 }}
        className="flex flex-col items-center gap-8 relative z-10">

        <div className="relative">
          <div className="w-20 h-20 rounded-2xl bg-abyss border border-white/[0.08] flex items-center justify-center shadow-panel-lg">
            <Shield size={32} className="text-cyan-DEFAULT" style={{ filter:'drop-shadow(0 0 12px rgba(0,229,255,0.6))' }} />
          </div>
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
            className="absolute inset-0 rounded-2xl border-2 border-transparent"
            style={{ borderTopColor: '#00E5FF', borderRightColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: 'transparent' }}
          />
          <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-red-DEFAULT flex items-center justify-center shadow-glow-red">
            <Zap size={10} className="text-white" />
          </div>
        </div>

        <div className="text-center">
          <p className="text-[10px] font-bold tracking-[0.35em] uppercase text-cyan-DEFAULT mb-2">
            Emergency Traffic Control System
          </p>
          <p className="text-[24px] font-bold text-text-primary tracking-tight">ETCS Command Center</p>
          <p className="text-[12px] text-text-muted mt-1">Smart City Traffic Intelligence Platform</p>
        </div>

        <div className="w-64 space-y-3">
          <div className="h-0.5 bg-white/[0.05] rounded-full overflow-hidden">
            <motion.div
              animate={{ width: `${((step + 1) / LOAD_STEPS.length) * 100}%` }}
              transition={{ duration: 0.4 }}
              className="h-full bg-gradient-to-r from-cyan-DEFAULT to-cyan-DEFAULT/60 rounded-full"
              style={{ boxShadow: '0 0 8px rgba(0,229,255,0.5)' }}
            />
          </div>
          <div className="space-y-1.5">
            {LOAD_STEPS.map((s, i) => (
              <motion.div key={s} initial={{ opacity:0, x:-8 }} animate={{ opacity: i <= step ? 1 : 0.2, x:0 }}
                transition={{ delay: i * 0.05 }}
                className="flex items-center gap-2">
                <motion.div
                  initial={{ scale:0 }} animate={{ scale: i <= step ? 1 : 0 }}
                  transition={{ delay: i * 0.05 + 0.1, type:'spring', stiffness:500 }}
                  className={clsx_fn('w-1.5 h-1.5 rounded-full shrink-0', i < step ? 'bg-green-DEFAULT' : i === step ? 'bg-cyan-DEFAULT animate-pulse' : 'bg-text-muted')}
                />
                <span className={clsx_fn('text-[10px]', i === step ? 'text-cyan-DEFAULT' : i < step ? 'text-text-muted' : 'text-text-dim')}>
                  {s}
                </span>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-[9px] text-text-dim">
          <Wifi size={9} />
          <span className="telemetry tracking-wider uppercase">v1.0.0 · Secure Channel · AES-256</span>
        </div>
      </motion.div>
    </div>
  );
};

function clsx_fn(...args: (string | undefined | false)[]): string {
  return args.filter(Boolean).join(' ');
}


// ─── Health probe interval (ms) — well above rate-limit window ───────────────
const HEALTH_INTERVAL_MS = 60_000; // 1 minute
const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(tokenStorage.get()));
  const hasAuthToken = isAuthenticated;

  // ── Stable refs to Zustand actions — never change, never trigger re-renders
  const upsertSignals   = useRef(useStore.getState().upsertSignals);
  const upsertVehicle   = useRef(useStore.getState().upsertVehicle);
  const setBackendOnline = useRef(useStore.getState().setBackendOnline);

  // ── Run-once guard — prevents bootstrap re-running on any re-render ────────
  const bootstrapped = useRef(false);

  useSocket(hasAuthToken);

  useEffect(() => {
    if (!hasAuthToken) {
      bootstrapped.current = false;
    }
  }, [hasAuthToken]);

  // ── Health probe — fires once after mount, then every 60s ─────────────────
  // Empty dep array: setBackendOnline ref is stable, no deps needed.
  useEffect(() => {
    if (!hasAuthToken) {
      setLoading(false);
      useStore.getState().setBackendOnline(null);
      return;
    }

    let cancelled = false;

    const probe = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(5000) });
        if (!cancelled) setBackendOnline.current(res.ok);
      } catch {
        if (!cancelled) setBackendOnline.current(false);
      }
    };

    // Delay first probe by 2s so it doesn't race with bootstrap
    const firstId = setTimeout(probe, 2000);
    const intervalId = setInterval(probe, HEALTH_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearTimeout(firstId);
      clearInterval(intervalId);
    };
  }, [hasAuthToken]);

  // ── Bootstrap — runs exactly once, fetches initial state ──────────────────
  useEffect(() => {
    if (!hasAuthToken) return;
    if (bootstrapped.current) return; // guard against double-mount (React StrictMode)
    bootstrapped.current = true;

    const init = async () => {
      try {
        // Fetch signals — once at startup; socket keeps them live from here on
        const sigRes = await signalApi.list() as {
          data: {
            signals: Array<{
              _id: string; junctionId: string; name: string; lat: number; lng: number;
              currentState: string; stateChangedAt: string;
              isUnderManualOverride: boolean; isOnline: boolean;
            }>;
          };
        };
        if (sigRes.data?.signals) {
          upsertSignals.current(sigRes.data.signals.map(s => ({
            id: s._id,
            junctionId: s.junctionId,
            name: s.name,
            lat: s.lat,
            lng: s.lng,
            currentState: s.currentState as import('./types').SignalState,
            stateChangedAt: s.stateChangedAt,
            isUnderManualOverride: s.isUnderManualOverride,
            isOnline: s.isOnline,
          })));
        }

        // Fetch active emergencies — once at startup; socket keeps them live
        const empRes = await emergencyApi.getActive() as {
          data: {
            emergencies: Array<{
              vehicleId: string; callSign: string; vehicleType: string;
              priority: number; status: string;
              livePosition?: { lat: number; lng: number; speed: number; heading: number };
              destination?: string; etaSeconds?: number; currentSpeed?: number;
            }>;
          };
        };
        if (empRes.data?.emergencies) {
          empRes.data.emergencies.forEach(v =>
            upsertVehicle.current({
              id: v.vehicleId,
              callSign: v.callSign,
              vehicleType: v.vehicleType as import('./types').VehicleType,
              priority: v.priority,
              status: v.status as import('./types').VehicleStatus,
              livePosition: v.livePosition
                ? { ...v.livePosition, updatedAt: new Date().toISOString() }
                : undefined,
              destination: v.destination,
              etaSeconds: v.etaSeconds,
              currentSpeed: v.currentSpeed,
            })
          );
        }
      } catch (err) {
        // Partial failure is acceptable — socket will fill in live updates
        console.warn('[ETCS] Bootstrap partial failure:', err);
      } finally {
        // Minimum 2.2s to let the loading animation complete
        setTimeout(() => setLoading(false), 2200);
      }
    };

    init();
  }, [hasAuthToken]);

  if (!hasAuthToken) {
    return (
      <LoginPage
        onLoginSuccess={() => {
          bootstrapped.current = false;
          setIsAuthenticated(true);
          setLoading(true);
        }}
      />
    );
  }

  return (
    <>
      <AnimatePresence>
        {loading && (
          <motion.div key="loader" exit={{ opacity:0 }} transition={{ duration:0.55 }}>
            <LoadingScreen />
          </motion.div>
        )}
      </AnimatePresence>

      {!loading && (
        <motion.div
          initial={{ opacity:0 }}
          animate={{ opacity:1 }}
          transition={{ duration:0.4 }}
          className="w-full h-full flex flex-col"
        >
          <SystemStatusBanner />
          <div className="flex-1 min-h-0">
            <ControlRoomLayout
              mapPanel={<ErrorBoundary label="Live Map"><LiveMap /></ErrorBoundary>}
              rightPanel={<ErrorBoundary label="Right Panel"><RightPanelStack /></ErrorBoundary>}
              bottomStrip={<ErrorBoundary label="Analytics"><BottomStrip /></ErrorBoundary>}
            />
          </div>
        </motion.div>
      )}
    </>
  );
};

export default App;
