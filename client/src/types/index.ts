export type VehicleType = 'ambulance' | 'fire_truck' | 'police' | 'command';
export type VehicleStatus = 'idle' | 'dispatched' | 'en_route' | 'on_scene' | 'returning' | 'offline';
export type SignalState = 'green' | 'amber' | 'red' | 'flashing_amber' | 'off' | 'emergency_green' | 'manual_override';
export type CorridorStatus = 'pending' | 'active' | 'paused' | 'completed' | 'cancelled';
export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface LatLng { lat: number; lng: number; }

export interface LivePosition extends LatLng {
  speed: number;
  heading: number;
  updatedAt: string;
}

export interface Vehicle {
  id: string;
  callSign: string;
  vehicleType: VehicleType;
  priority: number;
  status: VehicleStatus;
  livePosition?: LivePosition;
  destination?: string;
  destinationLat?: number;
  destinationLng?: number;
  etaSeconds?: number;
  congestionScore?: number;
  corridorSessionId?: string;
  routeId?: string;
  gpsIsFresh?: boolean;
  gpsConfidence?: number;
  lastGpsAt?: string;
  currentSpeed?: number;
  heading?: number;
  rerouteCount?: number;
  isSimulated?: boolean;
  source?: 'gps' | 'operator';
}

export interface RouteData {
  id: string;
  vehicleId: string;
  encodedPolyline: string;
  distanceMeters: number;
  etaSeconds: number;
  junctionCount: number;
  junctionIds: string[];
  congestionScore: number;
  warnings: string[];
  createdAt?: string;
}

export interface SignalData {
  id: string;
  junctionId: string;
  name: string;
  lat: number;
  lng: number;
  currentState: SignalState;
  stateChangedAt: string;
  isUnderManualOverride: boolean;
  isOnline: boolean;
  controlledByCorridorId?: string;
  stateExpiresAt?: string;
}

export interface CorridorSession {
  id: string;
  vehicleId: string;
  vehicleType: VehicleType;
  status: CorridorStatus;
  signalPlanCount: number;
  etaSeconds: number;
  activatedAt?: string;
  requiresOperatorApproval?: boolean;
  priority: number;
}

export interface Alert {
  id: string;
  type: string;
  severity: AlertSeverity;
  title: string;
  message: string;
  vehicleId?: string;
  callSign?: string;
  isAcknowledged: boolean;
  createdAt: string;
}

export interface LogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  actorType: 'user' | 'system' | 'vehicle';
  severity: 'low' | 'medium' | 'high' | 'critical';
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface SimulationSession {
  id: string;
  vehicleId: string;
  status: 'running' | 'paused' | 'stopped';
  currentStep: number;
  totalSteps: number;
  speedKmh: number;
  startedAt: string;
}

export interface YOLODetection {
  id?: string;
  mediaId: string;
  detectedVehicleType: string;
  confidence: number;
  boundingBox: { x: number; y: number; width: number; height: number };
  annotatedImageUrl?: string;
  modelVersion: string;
  frameIndex?: number;
  createdAt?: string;
}
