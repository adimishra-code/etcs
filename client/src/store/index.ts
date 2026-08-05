import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import {
  Vehicle, RouteData, SignalData, CorridorSession,
  Alert, LogEntry, SimulationSession, YOLODetection,
  VehicleType, LatLng,
} from '../types';

// ─── State shape ─────────────────────────────────────────────────────────────

interface AppState {
  // Entities
  vehicles:        Map<string, Vehicle>;
  routes:          Map<string, RouteData>;
  signals:         Map<string, SignalData>;
  corridors:       Map<string, CorridorSession>;
  alerts:          Alert[];
  logs:            LogEntry[];
  simSessions:     Map<string, SimulationSession>;
  yoloDetections:  YOLODetection[];

  // UI state
  selectedVehicleId:   string | null;
  selectedSignalId:    string | null;
  mapCenter:           LatLng;
  mapZoom:             number;
  sidebarCollapsed:    boolean;
  activePanel:         'emergency' | 'signals' | 'yolo' | 'analytics' | 'simulation';
  socketConnected:     boolean;
  backendOnline:        boolean | null;  // null = not yet determined
  systemTime:          Date;

  // Map interaction state
  mapClickMode:        'none' | 'select_start' | 'select_destination';
  pendingStart:        LatLng | null;
  pendingDestination:  LatLng | null;

  // Derived / UI helpers
  unreadAlertCount:    number;
}

// ─── Actions shape ────────────────────────────────────────────────────────────

interface AppActions {
  // Vehicle
  upsertVehicle:       (vehicle: Partial<Vehicle> & { id: string }) => void;
  removeVehicle:       (id: string) => void;
  updateVehiclePosition: (id: string, lat: number, lng: number, speed: number, heading: number, etaSeconds?: number) => void;

  // Route
  upsertRoute:         (route: RouteData) => void;

  // Signal
  upsertSignal:        (signal: SignalData) => void;
  upsertSignals:       (signals: SignalData[]) => void;

  // Corridor
  upsertCorridor:      (corridor: CorridorSession) => void;
  removeCorridor:      (id: string) => void;

  // Alert
  addAlert:            (alert: Alert) => void;
  acknowledgeAlert:    (id: string) => void;
  clearAcknowledged:   () => void;

  // Log
  addLog:              (log: LogEntry) => void;

  // Simulation
  upsertSimSession:    (session: SimulationSession) => void;
  removeSimSession:    (id: string) => void;

  // YOLO
  addYoloDetection:    (detection: YOLODetection) => void;
  clearYoloDetections: () => void;

  // UI
  selectVehicle:       (id: string | null) => void;
  selectSignal:        (id: string | null) => void;
  setMapCenter:        (center: LatLng) => void;
  setMapZoom:          (zoom: number) => void;
  setSidebarCollapsed: (v: boolean) => void;
  setActivePanel:      (panel: AppState['activePanel']) => void;
  setSocketConnected:  (v: boolean) => void;
  setBackendOnline:    (v: boolean | null) => void;
  tickSystemTime:      () => void;
  setMapClickMode:     (mode: AppState['mapClickMode']) => void;
  setPendingStart:     (loc: LatLng | null) => void;
  setPendingDestination: (loc: LatLng | null) => void;
  clearMapPending:     () => void;
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useStore = create<AppState & AppActions>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    vehicles:          new Map(),
    routes:            new Map(),
    signals:           new Map(),
    corridors:         new Map(),
    alerts:            [],
    logs:              [],
    simSessions:       new Map(),
    yoloDetections:    [],
    selectedVehicleId: null,
    selectedSignalId:  null,
    mapCenter:         { lat: 28.6139, lng: 77.2090 },  // New Delhi default
    mapZoom:           13,
    sidebarCollapsed:  false,
    activePanel:       'emergency',
    socketConnected:   false,
  backendOnline:     null,
    systemTime:        new Date(),
    mapClickMode:      'none',
    pendingStart:      null,
    pendingDestination: null,
    unreadAlertCount:  0,

    // ── Vehicle actions ────────────────────────────────────────────────────
    upsertVehicle: v => set(state => {
      const map = new Map(state.vehicles);
      const existing = map.get(v.id) ?? {} as Vehicle;
      map.set(v.id, { ...existing, ...v } as Vehicle);
      return { vehicles: map };
    }),

    removeVehicle: id => set(state => {
      const map = new Map(state.vehicles);
      map.delete(id);
      return { vehicles: map, selectedVehicleId: state.selectedVehicleId === id ? null : state.selectedVehicleId };
    }),

    updateVehiclePosition: (id, lat, lng, speed, heading, etaSeconds) => set(state => {
      const map = new Map(state.vehicles);
      const v = map.get(id);
      if (!v) return {};
      map.set(id, {
        ...v,
        livePosition: { lat, lng, speed, heading, updatedAt: new Date().toISOString() },
        currentSpeed: speed,
        heading,
        etaSeconds: etaSeconds ?? v.etaSeconds,
        gpsIsFresh: true,
        lastGpsAt: new Date().toISOString(),
      });
      return { vehicles: map };
    }),

    // ── Route actions ──────────────────────────────────────────────────────
    upsertRoute: route => set(state => {
      const map = new Map(state.routes);
      map.set(route.id, route);
      return { routes: map };
    }),

    // ── Signal actions ─────────────────────────────────────────────────────
    upsertSignal: signal => set(state => {
      const map = new Map(state.signals);
      map.set(signal.id, signal);
      return { signals: map };
    }),

    upsertSignals: signals => set(state => {
      const map = new Map(state.signals);
      signals.forEach(s => map.set(s.id, s));
      return { signals: map };
    }),

    // ── Corridor actions ───────────────────────────────────────────────────
    upsertCorridor: corridor => set(state => {
      const map = new Map(state.corridors);
      map.set(corridor.id, corridor);
      return { corridors: map };
    }),

    removeCorridor: id => set(state => {
      const map = new Map(state.corridors);
      map.delete(id);
      return { corridors: map };
    }),

    // ── Alert actions ──────────────────────────────────────────────────────
    addAlert: alert => set(state => ({
      alerts: [alert, ...state.alerts].slice(0, 200),
      unreadAlertCount: state.unreadAlertCount + 1,
    })),

    acknowledgeAlert: id => set(state => ({
      alerts: state.alerts.map(a => a.id === id ? { ...a, isAcknowledged: true } : a),
    })),

    clearAcknowledged: () => set(state => ({
      alerts: state.alerts.filter(a => !a.isAcknowledged),
      unreadAlertCount: 0,
    })),

    // ── Log actions ────────────────────────────────────────────────────────
    addLog: log => set(state => ({
      logs: [log, ...state.logs].slice(0, 500),
    })),

    // ── Simulation ─────────────────────────────────────────────────────────
    upsertSimSession: session => set(state => {
      const map = new Map(state.simSessions);
      map.set(session.id, session);
      return { simSessions: map };
    }),

    removeSimSession: id => set(state => {
      const map = new Map(state.simSessions);
      map.delete(id);
      return { simSessions: map };
    }),

    // ── YOLO ───────────────────────────────────────────────────────────────
    addYoloDetection: d => set(state => ({
      yoloDetections: [d, ...state.yoloDetections].slice(0, 50),
    })),

    clearYoloDetections: () => set({ yoloDetections: [] }),

    // ── UI ─────────────────────────────────────────────────────────────────
    selectVehicle: id => set(state => {
      if (id) {
        const v = state.vehicles.get(id);
        if (v?.livePosition) {
          return { selectedVehicleId: id, mapCenter: { lat: v.livePosition.lat, lng: v.livePosition.lng }, mapZoom: 15 };
        }
      }
      return { selectedVehicleId: id };
    }),

    selectSignal:        id => set({ selectedSignalId: id }),
    setMapCenter:        center => set({ mapCenter: center }),
    setMapZoom:          zoom => set({ mapZoom: zoom }),
    setSidebarCollapsed: v => set({ sidebarCollapsed: v }),
    setActivePanel:      panel => set({ activePanel: panel }),
    setSocketConnected:  v => set({ socketConnected: v }),
  setBackendOnline:    v => set({ backendOnline: v }),
    tickSystemTime:      () => set({ systemTime: new Date() }),
    setMapClickMode:     mode => set({ mapClickMode: mode }),
    setPendingStart:     loc => set({ pendingStart: loc }),
    setPendingDestination: loc => set({ pendingDestination: loc }),
    clearMapPending:     () => set({ mapClickMode: 'none', pendingStart: null, pendingDestination: null }),
  }))
);

// ─── Derived selectors ────────────────────────────────────────────────────────

export const useActiveVehicles = () =>
  useStore(s => Array.from(s.vehicles.values()).filter(v =>
    ['dispatched', 'en_route', 'on_scene'].includes(v.status)
  ).sort((a, b) => a.priority - b.priority));

export const usePriorityVehicle = () =>
  useStore(s => {
    const active = Array.from(s.vehicles.values()).filter(v =>
      ['dispatched', 'en_route', 'on_scene'].includes(v.status)
    );
    return active.sort((a, b) => a.priority - b.priority)[0] ?? null;
  });

export const useActiveCorridors = () =>
  useStore(s => Array.from(s.corridors.values()).filter(c =>
    ['active', 'pending'].includes(c.status)
  ));

export const useUnacknowledgedAlerts = () =>
  useStore(s => s.alerts.filter(a => !a.isAcknowledged));

export const useCriticalAlerts = () =>
  useStore(s => s.alerts.filter(a => a.severity === 'critical' && !a.isAcknowledged));

export const useVehicleRoute = (vehicleId: string) =>
  useStore(s => {
    const v = s.vehicles.get(vehicleId);
    if (!v?.routeId) return null;
    return s.routes.get(v.routeId) ?? null;
  });

export const useEmergencySignals = () =>
  useStore(s => Array.from(s.signals.values()).filter(sig =>
    sig.currentState === 'emergency_green' || sig.currentState === 'manual_override'
  ));

export const useSignalsByState = () =>
  useStore(s => {
    const all = Array.from(s.signals.values());
    return {
      green:    all.filter(s => s.currentState === 'green').length,
      red:      all.filter(s => s.currentState === 'red').length,
      amber:    all.filter(s => s.currentState === 'amber').length,
      emergency: all.filter(s => s.currentState === 'emergency_green').length,
      override: all.filter(s => s.currentState === 'manual_override').length,
      total:    all.length,
    };
  });
