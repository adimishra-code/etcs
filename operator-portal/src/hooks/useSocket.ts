import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { usePortalStore } from '../store';
import { ActiveEmergency } from '../types';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:4000';

export function useSocket() {
  const socketRef = useRef<Socket | null>(null);
  const { accessToken, setSocketConnected, upsertEmergency, removeEmergency, updateVehiclePos } = usePortalStore();

  useEffect(() => {
    const token = accessToken ?? sessionStorage.getItem('op_access_token');

    const socket = io(SOCKET_URL, {
      auth: token ? { token } : undefined,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit('subscribe:city');
    });

    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('connect_error', () => setSocketConnected(false));

    // New emergency vehicle dispatched
    socket.on('vehicle:new', (data: {
      vehicleId: string; callSign: string; vehicleType: string; priority: number;
      status: string; livePosition?: { lat: number; lng: number; speed: number; heading: number };
      destination?: string; destinationLat?: number; destinationLng?: number;
    }) => {
      upsertEmergency({
        vehicleId: data.vehicleId,
        callSign: data.callSign,
        vehicleType: data.vehicleType as ActiveEmergency['vehicleType'],
        priority: data.priority,
        status: data.status,
        destination: data.destination,
        destinationLat: data.destinationLat,
        destinationLng: data.destinationLng,
        livePosition: data.livePosition
          ? { ...data.livePosition, updatedAt: new Date().toISOString() }
          : undefined,
      });
    });

    // Live GPS position update
    socket.on('vehicle:update', (data: {
      vehicleId: string; lat?: number; lng?: number; speed?: number;
      heading?: number; etaSeconds?: number; status?: string; cancelled?: boolean;
    }) => {
      if (data.cancelled) {
        removeEmergency(data.vehicleId);
        return;
      }
      if (data.lat !== undefined && data.lng !== undefined) {
        updateVehiclePos(data.vehicleId, data.lat, data.lng, data.speed ?? 0, data.heading ?? 0, data.etaSeconds);
      }
    });

    // Route created — attach to emergency
    socket.on('route:created', (data: {
      routeId: string; vehicleId: string; encodedPolyline: string;
      distanceMeters: number; etaSeconds: number; junctionCount: number;
      junctionIds: string[]; congestionScore: number;
    }) => {
      const store = usePortalStore.getState();
      const existing = store.activeEmergencies.get(data.vehicleId);
      if (existing) {
        store.upsertEmergency({
          ...existing,
          route: {
            id: data.routeId,
            encodedPolyline: data.encodedPolyline,
            distanceMeters: data.distanceMeters,
            etaSeconds: data.etaSeconds,
            junctionCount: data.junctionCount,
            congestionScore: data.congestionScore,
          },
        });
      }
    });

    // Corridor activated
    socket.on('corridor:activate', (data: {
      corridorSessionId: string; vehicleId: string; status: string;
      signalPlanCount: number; etaSeconds: number; activatedAt?: string;
    }) => {
      const store = usePortalStore.getState();
      const existing = store.activeEmergencies.get(data.vehicleId);
      if (existing) {
        store.upsertEmergency({
          ...existing,
          corridor: {
            id: data.corridorSessionId,
            status: data.status,
            signalPlanCount: data.signalPlanCount,
            etaSeconds: data.etaSeconds,
          },
        });
      }
    });

    // Corridor deactivated
    socket.on('corridor:deactivate', (data: { vehicleId?: string }) => {
      if (data.vehicleId) {
        const store = usePortalStore.getState();
        const existing = store.activeEmergencies.get(data.vehicleId);
        if (existing) {
          store.upsertEmergency({ ...existing, corridor: undefined, status: 'idle' });
        }
      }
    });

    // Vehicle rerouted
    socket.on('vehicle:reroute', (data: { vehicleId: string; etaSeconds?: number; newDestination?: string }) => {
      const store = usePortalStore.getState();
      const existing = store.activeEmergencies.get(data.vehicleId);
      if (existing) {
        store.upsertEmergency({
          ...existing,
          etaSeconds: data.etaSeconds ?? existing.etaSeconds,
          destination: data.newDestination ?? existing.destination,
        });
      }
    });

    return () => { socket.disconnect(); socketRef.current = null; };
  }, [accessToken]);

  return socketRef;
}
