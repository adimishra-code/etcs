import axios, { AxiosInstance, InternalAxiosRequestConfig } from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

// ─── Token storage helpers ────────────────────────────────────────────────────
// sessionStorage keeps tokens tab-scoped — eliminates XSS persistence risk.
const TOKEN_KEY   = 'etcs_access_token';
const REFRESH_KEY = 'etcs_refresh_token';

export const tokenStorage = {
  get:        ()           => sessionStorage.getItem(TOKEN_KEY),
  set:        (t: string)  => sessionStorage.setItem(TOKEN_KEY, t),
  getRefresh: ()           => sessionStorage.getItem(REFRESH_KEY),
  setRefresh: (t: string)  => sessionStorage.setItem(REFRESH_KEY, t),
  clear:      ()           => { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(REFRESH_KEY); },
};

const api: AxiosInstance = axios.create({
  baseURL: `${BASE_URL}/api`,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
});

// ── Inject access token ───────────────────────────────────────────────────────
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStorage.get();
  if (token) config.headers['Authorization'] = `Bearer ${token}`;
  return config;
});

// ── Silent refresh on 401 ─────────────────────────────────────────────────────
let _refreshing = false;
let _queue: Array<(token: string) => void> = [];

function flushQueue(token: string) { _queue.forEach(cb => cb(token)); _queue = []; }

api.interceptors.response.use(
  res => res.data,
  async err => {
    const original = err.config as InternalAxiosRequestConfig & { _retry?: boolean };
    const requestUrl = String(original?.url ?? '');
    const isAuthLoginOrRegister = requestUrl.includes('/auth/login') || requestUrl.includes('/auth/register');

    if (err.response?.status === 401 && !original._retry) {
      if (isAuthLoginOrRegister) {
        const message = (err.response?.data?.error as string | undefined) ?? (err.message as string) ?? 'Request failed';
        const code    = (err.response?.data?.code  as string | undefined) ?? 'REQUEST_FAILED';
        return Promise.reject({ message, code, status: err.response?.status as number | undefined });
      }

      const refreshToken = tokenStorage.getRefresh();
      if (!refreshToken) { tokenStorage.clear(); window.location.href = '/'; return Promise.reject(err); }

      if (_refreshing) {
        return new Promise(resolve => {
          _queue.push((token: string) => {
            original.headers['Authorization'] = `Bearer ${token}`;
            resolve(api(original));
          });
        });
      }

      original._retry = true;
      _refreshing = true;

      try {
        const res = await axios.post(`${BASE_URL}/api/auth/refresh`, { refreshToken });
        const { accessToken, refreshToken: newRefresh } = res.data as { accessToken: string; refreshToken: string };
        tokenStorage.set(accessToken);
        tokenStorage.setRefresh(newRefresh);
        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        flushQueue(accessToken);
        original.headers['Authorization'] = `Bearer ${accessToken}`;
        return api(original);
      } catch {
        tokenStorage.clear(); _queue = []; window.location.href = '/'; return Promise.reject(err);
      } finally {
        _refreshing = false;
      }
    }

    const message = (err.response?.data?.error as string | undefined) ?? (err.message as string) ?? 'Request failed';
    const code    = (err.response?.data?.code  as string | undefined) ?? 'REQUEST_FAILED';
    return Promise.reject({ message, code, status: err.response?.status as number | undefined });
  }
);

export const authApi = {
  login: (email: string, password: string) => api.post('/auth/login', { email, password }),
  refresh: (refreshToken: string) => api.post('/auth/refresh', { refreshToken }),
  me: () => api.get('/auth/me'),
};

export const emergencyApi = {
  create: (data: { vehicleType: string; startLocation: { lat?: number; lng?: number; address?: string }; destination: { lat?: number; lng?: number; address?: string }; callSign?: string; notes?: string; isSimulated?: boolean }) =>
    api.post('/emergency/create', data),
  cancel: (vehicleId: string, reason?: string) => api.post('/emergency/cancel', { vehicleId, reason }),
  updateDestination: (vehicleId: string, newDestination: { lat?: number; lng?: number; address?: string }) =>
    api.post('/emergency/update-destination', { vehicleId, newDestination }),
  getActive: () => api.get('/emergency/active'),
  getById: (vehicleId: string) => api.get(`/emergency/${vehicleId}`),
};

export const vehicleApi = {
  list: () => api.get('/vehicles'),
  getById: (id: string) => api.get(`/vehicles/${id}`),
  update: (id: string, data: Record<string, unknown>) => api.patch(`/vehicles/${id}`, data),
};

export const gpsApi = {
  livePositions: () => api.get('/gps/live'),
  history: (vehicleId: string, limit = 100) => api.get(`/gps/vehicle/${vehicleId}/history?limit=${limit}`),
};

export const signalApi = {
  list: (params?: { state?: string; isOnline?: boolean }) => api.get('/signals', { params }),
  update: (signalId: string, state: string, reason: string) => api.post('/signals/update', { signalId, state, reason }),
  manualOverride: (signalId: string, action: string, reason: string, durationSeconds?: number) =>
    api.post('/signals/manual-override', { signalId, action, reason, durationSeconds }),
  releaseOverride: (signalId: string) => api.post(`/signals/${signalId}/release-override`),
  history: (signalId: string) => api.get(`/signals/${signalId}/history`),
  bulkSync: (signals: Array<{ junctionId: string; lat: number; lng: number; name: string }>) =>
    api.post('/signals/bulk-sync', { signals }),
};

export const corridorApi = {
  getActive: () => api.get('/corridors'),
  getById: (id: string) => api.get(`/corridors/${id}`),
  activate: (vehicleId: string, routeId: string) => api.post('/corridors/activate', { vehicleId, routeId }),
  deactivate: (id: string, reason?: string) => api.post(`/corridors/${id}/deactivate`, { reason }),
  approve: (id: string) => api.post(`/corridors/${id}/approve`),
};

export const routeApi = {
  getLive: (vehicleId: string) => api.get(`/routes/live/${vehicleId}`),
  recalculate: (data: { vehicleId: string; destinationLat: number; destinationLng: number; destinationName: string }) =>
    api.post('/routes/recalculate', data),
  history: (vehicleId: string) => api.get(`/routes/${vehicleId}/history`),
};

export const yoloApi = {
  upload: (file: File, vehicleId?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (vehicleId) fd.append('vehicleId', vehicleId);
    return api.post('/yolo/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  startLiveFeed: (vehicleId?: string) => api.post('/yolo/live/start', { vehicleId }),
  stopLiveFeed: (sessionId: string) => api.post('/yolo/live/stop', { sessionId }),
  getDetections: (mediaId: string) => api.get(`/yolo/detections/${mediaId}`),
};

export const simApi = {
  start: (data: { vehicleId: string; vehicleType: string; routePolyline: string; destination: string; destinationLat: number; destinationLng: number; speedKmh?: number }) =>
    api.post('/simulation/start', data),
  pause:   (sessionId: string) => api.post(`/simulation/${sessionId}/pause`),
  resume:  (sessionId: string) => api.post(`/simulation/${sessionId}/resume`),
  stop:    (sessionId: string) => api.post(`/simulation/${sessionId}/stop`),
  setSpeed: (sessionId: string, speedKmh: number) => api.patch(`/simulation/${sessionId}/speed`, { speedKmh }),
  getAll: () => api.get('/simulation'),
  injectCongestion: (data: { junctionId: string; lat: number; lng: number; level: 'heavy' | 'blocked' }) =>
    api.post('/simulation/congestion/inject', data),
  clearCongestion: (data: { junctionId: string; lat: number; lng: number }) =>
    api.post('/simulation/congestion/clear', data),
};

export const alertApi = {
  list: (params?: { acknowledged?: boolean; severity?: string }) => api.get('/alerts', { params }),
  acknowledge: (id: string) => api.post(`/alerts/${id}/acknowledge`),
};

export const auditApi = {
  list: (params?: { limit?: number; page?: number; action?: string }) => api.get('/audit-logs', { params }),
};

export default api;
