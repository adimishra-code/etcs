import axios, { InternalAxiosRequestConfig } from 'axios';

const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

const api = axios.create({
  baseURL: `${BASE}/api`,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
});

// Attach JWT from sessionStorage on every request
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = sessionStorage.getItem('op_access_token');
  if (token) config.headers['Authorization'] = `Bearer ${token}`;
  return config;
});

// On 401 — wipe session and redirect to login
api.interceptors.response.use(
  res => res.data,
  err => {
    const requestUrl = String(err.config?.url ?? '');
    const isAuthLoginOrRegister = requestUrl.includes('/auth/login') || requestUrl.includes('/auth/register');
    const message = (err.response?.data?.error as string | undefined) ?? (err.message as string) ?? 'Request failed';
    const code    = (err.response?.data?.code  as string | undefined) ?? 'REQUEST_FAILED';

    if (err.response?.status === 401 && !isAuthLoginOrRegister) {
      sessionStorage.clear();
      window.location.href = '/';
    }

    return Promise.reject({ message, code, status: err.response?.status as number | undefined });
  }
);

// ── Auth ──────────────────────────────────────────────────────────────────────
export const authApi = {
  login: (email: string, password: string) =>
    api.post<never, {
      data: { user: { id: string; name: string; email: string; role: string }; accessToken: string; refreshToken: string };
    }>('/auth/login', { email, password }),

  me: () => api.get<never, { data: { id: string; name: string; email: string; role: string } }>('/auth/me'),
};

// ── Emergency ─────────────────────────────────────────────────────────────────
export interface CreateEmergencyPayload {
  vehicleType: string;
  startLocation: { lat?: number; lng?: number; address?: string };
  destination:   { lat?: number; lng?: number; address?: string };
  notes?: string;
  isSimulated?: boolean;
}

export const emergencyApi = {
  preview: (data: CreateEmergencyPayload) =>
    api.post<never, { data: import('../types').RoutePreviewResult }>('/emergency/preview', data),

  create: (data: CreateEmergencyPayload) =>
    api.post<never, { data: import('../types').CreateEmergencyResult }>('/emergency/create', data),

  cancel: (vehicleId: string, reason?: string) =>
    api.post<never, { data: { success: boolean } }>('/emergency/cancel', { vehicleId, reason }),

  updateDestination: (vehicleId: string, newDestination: { lat?: number; lng?: number; address?: string }) =>
    api.post<never, { data: { success: boolean } }>('/emergency/update-destination', { vehicleId, newDestination }),

  getActive: () =>
    api.get<never, {
      data: {
        emergencies: Array<{
          vehicleId: string; callSign: string; vehicleType: string;
          priority: number; status: string; destination?: string;
          destinationLat?: number; destinationLng?: number;
          etaSeconds?: number; currentSpeed?: number; gpsIsFresh?: boolean;
          livePosition?: { lat: number; lng: number; speed: number; heading: number };
          route?: {
            _id: string; encodedPolyline: string; etaSeconds: number;
            totalDistanceMeters: number; junctionIds: string[]; congestionScore: number;
          };
          corridor?: {
            _id: string; status: string; signalPlan: unknown[]; etaSeconds: number;
          };
        }>;
      };
    }>('/emergency/active'),

  getById: (id: string) => api.get<never, { data: { emergency: unknown } }>(`/emergency/${id}`),
};

export default api;
