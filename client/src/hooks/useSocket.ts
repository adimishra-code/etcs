import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { useStore } from '../store';
import { Vehicle, RouteData, SignalData, CorridorSession, Alert } from '../types';
import { tokenStorage } from '../services/api';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:4000';

// ── Event deduplicator — prevents replays on reconnect ──────────────────────
class Dedup {
  private seen = new Set<string>();
  private queue: string[] = [];
  constructor(private max = 600) {}
  isNew(id: string): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id); this.queue.push(id);
    if (this.queue.length > this.max) this.seen.delete(this.queue.shift()!);
    return true;
  }
  clear() { this.seen.clear(); this.queue = []; }
}

// ── Anti-jitter: reject out-of-order GPS updates per vehicle ────────────────
const vehicleLastTs = new Map<string, number>();
function positionFresh(vehicleId: string, ts?: number): boolean {
  const t = ts ?? Date.now();
  const last = vehicleLastTs.get(vehicleId) ?? 0;
  if (t < last) return false;
  vehicleLastTs.set(vehicleId, t);
  return true;
}

export function useSocket(enabled = true) {
  const socketRef = useRef<Socket | null>(null);
  const dedup = useRef(new Dedup());

  useEffect(() => {
    if (!enabled) {
      useStore.getState().setSocketConnected(false);
      useStore.getState().setBackendOnline(null);
      return;
    }

    const token = tokenStorage.get();
    if (!token) {
      useStore.getState().setSocketConnected(false);
      useStore.getState().setBackendOnline(null);
      return;
    }

    const socket = io(SOCKET_URL, {
      auth: token ? { token } : undefined,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      reconnectionAttempts: Infinity,
      timeout: 20_000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      useStore.getState().setSocketConnected(true);
      useStore.getState().setBackendOnline(true);
      dedup.current.clear();   // clear stale dedup cache on fresh connect
      vehicleLastTs.clear();
      socket.emit('subscribe:city');
      useStore.getState().addLog({ id: `conn-${Date.now()}`, action: 'socket.connected', entityType: 'System', actorType: 'system', severity: 'low', metadata: {}, createdAt: new Date().toISOString() });
    });

    socket.on('disconnect', reason => {
      useStore.getState().setSocketConnected(false);
      useStore.getState().addLog({ id: `disconn-${Date.now()}`, action: 'socket.disconnected', entityType: 'System', actorType: 'system', severity: 'medium', metadata: { reason }, createdAt: new Date().toISOString() });
    });

    socket.on('connect_error', () => useStore.getState().setSocketConnected(false));

    // ── vehicle:new ─────────────────────────────────────────────────────────
    socket.on('vehicle:new', (d: { vehicleId: string; callSign: string; vehicleType: string; priority: number; status: string; livePosition?: { lat: number; lng: number; speed: number; heading: number }; destination?: string; destinationLat?: number; destinationLng?: number }) => {
      if (!dedup.current.isNew(`vnew-${d.vehicleId}`)) return;
      useStore.getState().upsertVehicle({ id: d.vehicleId, callSign: d.callSign, vehicleType: d.vehicleType as Vehicle['vehicleType'], priority: d.priority, status: d.status as Vehicle['status'], livePosition: d.livePosition ? { ...d.livePosition, updatedAt: new Date().toISOString() } : undefined, destination: d.destination, destinationLat: d.destinationLat, destinationLng: d.destinationLng });
      useStore.getState().addLog({ id: `vnew-log-${Date.now()}`, action: 'vehicle.new', entityType: 'EmergencyVehicle', entityId: d.vehicleId, actorType: 'system', severity: 'high', metadata: { callSign: d.callSign, vehicleType: d.vehicleType }, createdAt: new Date().toISOString() });
    });

    // ── vehicle:update — anti-jitter ─────────────────────────────────────────
    socket.on('vehicle:update', (d: { vehicleId: string; lat?: number; lng?: number; speed?: number; heading?: number; etaSeconds?: number; congestionScore?: number; status?: string; corridorSessionId?: string; cancelled?: boolean; timestamp?: number }) => {
      if (d.lat !== undefined && d.lng !== undefined) {
        if (!positionFresh(d.vehicleId, d.timestamp)) return;
        useStore.getState().updateVehiclePosition(d.vehicleId, d.lat, d.lng, d.speed ?? 0, d.heading ?? 0, d.etaSeconds);
      }
      if (d.status || d.corridorSessionId !== undefined || d.cancelled !== undefined) {
        useStore.getState().upsertVehicle({ id: d.vehicleId, ...(d.status && { status: d.status as Vehicle['status'] }), ...(d.corridorSessionId !== undefined && { corridorSessionId: d.corridorSessionId }), ...(d.congestionScore !== undefined && { congestionScore: d.congestionScore }) });
      }
    });

    // ── vehicle:reroute ──────────────────────────────────────────────────────
    socket.on('vehicle:reroute', (d: { vehicleId: string; trigger?: string; newDestination?: string; etaSeconds?: number; rerouteDecisionId?: string }) => {
      if (!dedup.current.isNew(`vreroute-${d.vehicleId}-${d.rerouteDecisionId ?? Date.now()}`)) return;
      if (d.etaSeconds !== undefined) useStore.getState().upsertVehicle({ id: d.vehicleId, etaSeconds: d.etaSeconds, ...(d.newDestination && { destination: d.newDestination }) });
      useStore.getState().addLog({ id: `vreroute-log-${Date.now()}`, action: 'vehicle.reroute', entityType: 'EmergencyVehicle', entityId: d.vehicleId, actorType: 'system', severity: 'medium', metadata: { trigger: d.trigger }, createdAt: new Date().toISOString() });
    });

    // ── yolo:detection — confidence filter ───────────────────────────────────
    socket.on('yolo:detection', (d: { id?: string; mediaId?: string; vehicleId?: string; sessionId?: string; detectedVehicleType: string; confidence: number; boundingBox: { x: number; y: number; width: number; height: number }; annotatedImageUrl?: string; modelVersion: string; frameIndex?: number; createdAt?: string }) => {
      const eid = d.id ?? `yolo-${d.mediaId ?? d.sessionId}-${d.frameIndex ?? Date.now()}`;
      if (!dedup.current.isNew(`yolo-${eid}`)) return;
      if (d.confidence < 0.35) return; // filter false positives below threshold
      useStore.getState().addYoloDetection({ id: eid, mediaId: d.mediaId ?? '', detectedVehicleType: d.detectedVehicleType, confidence: d.confidence, boundingBox: d.boundingBox, annotatedImageUrl: d.annotatedImageUrl, modelVersion: d.modelVersion, frameIndex: d.frameIndex, createdAt: d.createdAt ?? new Date().toISOString() });
    });

    // ── route:created ────────────────────────────────────────────────────────
    socket.on('route:created', (d: { routeId: string; vehicleId: string; encodedPolyline: string; distanceMeters: number; etaSeconds: number; junctionCount: number; junctionIds: string[]; congestionScore: number; warnings?: string[] }) => {
      if (!dedup.current.isNew(`rcreated-${d.routeId}`)) return;
      const route: RouteData = { id: d.routeId, vehicleId: d.vehicleId, encodedPolyline: d.encodedPolyline, distanceMeters: d.distanceMeters, etaSeconds: d.etaSeconds, junctionCount: d.junctionCount, junctionIds: d.junctionIds, congestionScore: d.congestionScore, warnings: d.warnings ?? [], createdAt: new Date().toISOString() };
      useStore.getState().upsertRoute(route);
      useStore.getState().upsertVehicle({ id: d.vehicleId, routeId: d.routeId });
    });

    // ── signal:update ────────────────────────────────────────────────────────
    socket.on('signal:update', (d: { signalId: string; junctionId?: string; state?: string; changedAt?: number }) => {
      if (!dedup.current.isNew(`sigupd-${d.signalId}-${d.changedAt ?? Date.now()}`)) return;
      const existing = useStore.getState().signals.get(d.signalId);
      if (existing) useStore.getState().upsertSignal({ ...existing, currentState: (d.state ?? existing.currentState) as SignalData['currentState'], stateChangedAt: new Date().toISOString() });
    });

    // ── corridor:activate ────────────────────────────────────────────────────
    socket.on('corridor:activate', (d: { corridorSessionId: string; vehicleId: string; vehicleType: string; priority: number; status: string; signalPlanCount: number; etaSeconds: number; activatedAt?: string; requiresApproval?: boolean }) => {
      if (!dedup.current.isNew(`cact-${d.corridorSessionId}`)) return;
      useStore.getState().upsertCorridor({ id: d.corridorSessionId, vehicleId: d.vehicleId, vehicleType: d.vehicleType as CorridorSession['vehicleType'], status: d.status as CorridorSession['status'], signalPlanCount: d.signalPlanCount, etaSeconds: d.etaSeconds, activatedAt: d.activatedAt, requiresOperatorApproval: d.requiresApproval, priority: d.priority });
    });

    // ── corridor:deactivate ──────────────────────────────────────────────────
    socket.on('corridor:deactivate', (d: { sessionId?: string; vehicleId?: string; reason?: string }) => {
      if (!dedup.current.isNew(`cdeact-${d.sessionId}-${Date.now()}`)) return;
      if (d.sessionId) useStore.getState().removeCorridor(d.sessionId);
      useStore.getState().addLog({ id: `cdeact-log-${Date.now()}`, action: 'corridor.deactivate', entityType: 'CorridorSession', entityId: d.sessionId, actorType: 'system', severity: 'medium', metadata: { reason: d.reason }, createdAt: new Date().toISOString() });
    });

    // ── alert:new ────────────────────────────────────────────────────────────
    socket.on('alert:new', (d: { alertId?: string; type: string; severity: string; title?: string; message?: string; vehicleId?: string; callSign?: string }) => {
      const aid = d.alertId ?? `alert-${Date.now()}`;
      if (!dedup.current.isNew(`alert-${aid}`)) return;
      const alert: Alert = { id: aid, type: d.type, severity: (d.severity ?? 'info') as Alert['severity'], title: d.title ?? d.type, message: d.message ?? '', vehicleId: d.vehicleId, callSign: d.callSign, isAcknowledged: false, createdAt: new Date().toISOString() };
      useStore.getState().addAlert(alert);
    });

    // ── conflict events ──────────────────────────────────────────────────────
    socket.on('conflict:detected', (d: { corridorSessionId: string; vehicleId: string; vehicleType: string; conflictingSessionIds: string[]; requiresApproval: boolean; conflictCount: number }) => {
      if (!dedup.current.isNew(`conflict-${d.corridorSessionId}`)) return;
      useStore.getState().addLog({ id: `conflict-log-${Date.now()}`, action: 'corridor.conflict_detected', entityType: 'CorridorSession', entityId: d.corridorSessionId, actorType: 'system', severity: d.requiresApproval ? 'high' : 'medium', metadata: { vehicleId: d.vehicleId, vehicleType: d.vehicleType, conflictCount: d.conflictCount, requiresApproval: d.requiresApproval }, createdAt: new Date().toISOString() });
    });

    socket.on('conflict:resolved', (d: { corridorSessionId: string; vehicleId: string }) => {
      if (!dedup.current.isNew(`conflictres-${d.corridorSessionId}-${Date.now()}`)) return;
      useStore.getState().addLog({ id: `conflictres-log-${Date.now()}`, action: 'corridor.conflict_resolved', entityType: 'CorridorSession', entityId: d.corridorSessionId, actorType: 'system', severity: 'medium', metadata: { vehicleId: d.vehicleId }, createdAt: new Date().toISOString() });
    });

    // ── misc ─────────────────────────────────────────────────────────────────
    socket.on('health:gps_stale', (d: { vehicleId: string; isGPSLost?: boolean }) => {
      useStore.getState().upsertVehicle({ id: d.vehicleId, gpsIsFresh: false });
    });

    socket.on('override:requested', (d: { vehicleId: string; decisionId: string; reason: string }) => {
      if (!dedup.current.isNew(`override-${d.decisionId}`)) return;
      useStore.getState().addAlert({ id: `override-${d.decisionId}`, type: 'override_required', severity: 'warning', title: 'Operator Approval Required', message: d.reason, vehicleId: d.vehicleId, isAcknowledged: false, createdAt: new Date().toISOString() });
    });

    socket.on('system:health', () => useStore.getState().setBackendOnline(true));
    socket.on('traffic:snapshot', () => { /* informational only */ });

    return () => { socket.removeAllListeners(); socket.disconnect(); socketRef.current = null; };
  }, [enabled]); // connect only when auth is available

  return socketRef;
}
