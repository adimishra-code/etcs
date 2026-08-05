export type VehicleType = 'ambulance' | 'fire_truck' | 'police' | 'command';
export type UserRole = 'admin' | 'operator' | 'analytics' | 'system';

export interface LatLng { lat: number; lng: number; }

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
}

export interface LocationInput {
  lat?: number;
  lng?: number;
  address?: string;
}


export interface RoutePreviewResult {
  origin: LatLng & { address?: string };
  destination: LatLng & { address?: string };
  route: {
    id: string;
    encodedPolyline: string;
    distanceMeters: number;
    etaSeconds: number;
    junctionCount: number;
    junctionIds: string[];
    congestionScore: number;
    warnings: string[];
  };
  eta: { seconds: number; minutes: number; formatted: string };
  corridorSession: {
    status: 'preview';
    signalPlanCount: number;
    requiresOperatorApproval: boolean;
  };
  conflictCount?: number;
  conflictingSessionIds?: string[];
  vehicleType: VehicleType;
}

export interface ActiveEmergency {
  vehicleId: string;
  callSign: string;
  vehicleType: VehicleType;
  priority: number;
  status: string;
  destination?: string;
  destinationLat?: number;
  destinationLng?: number;
  etaSeconds?: number;
  currentSpeed?: number;
  livePosition?: { lat: number; lng: number; speed: number; heading: number; updatedAt: string };
  gpsIsFresh?: boolean;
  route?: {
    id: string;
    encodedPolyline: string;
    distanceMeters: number;
    etaSeconds: number;
    junctionCount: number;
    congestionScore: number;
  };
  corridor?: {
    id: string;
    status: string;
    signalPlanCount: number;
    etaSeconds: number;
  };
}

export interface CreateEmergencyResult {
  vehicle: {
    id: string;
    callSign: string;
    vehicleType: VehicleType;
    status: string;
    priority: number;
    livePosition?: LatLng;
    destination?: string;
    destinationLat?: number;
    destinationLng?: number;
  };
  route: {
    id: string;
    encodedPolyline: string;
    distanceMeters: number;
    etaSeconds: number;
    junctionCount: number;
    junctionIds: string[];
    congestionScore: number;
    warnings: string[];
  };
  corridorSession: {
    id: string;
    status: string;
    signalPlanCount: number;
    requiresOperatorApproval: boolean;
    activatedAt?: string;
  };
  eta: { seconds: number; minutes: number; formatted: string };
  priority: number;
}

export type WizardStep = 'vehicle' | 'location' | 'preview' | 'active';
