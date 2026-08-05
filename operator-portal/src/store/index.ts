import { create } from 'zustand';
import { AuthUser, ActiveEmergency, RoutePreviewResult, WizardStep, LocationInput, VehicleType } from '../types';

interface PortalState {
  // Auth
  user:             AuthUser | null;
  accessToken:      string | null;
  isAuthenticated:  boolean;

  // Wizard state
  wizardStep:       WizardStep;
  selectedVehicleType: VehicleType | null;
  startLocation:    LocationInput | null;
  destination:      LocationInput | null;
  startAddress:     string;
  destAddress:      string;
  previewResult:    RoutePreviewResult | null;
  isPreviewLoading: boolean;
  previewError:     string;
  isCreating:       boolean;
  createError:      string;

  // Active emergencies
  activeEmergencies: Map<string, ActiveEmergency>;
  selectedVehicleId: string | null;

  // Socket
  socketConnected:  boolean;

  // Map interaction
  mapClickMode: 'none' | 'start' | 'destination';
}

interface PortalActions {
  // Auth
  login:  (user: AuthUser, token: string, refresh: string) => void;
  logout: () => void;

  // Wizard
  setWizardStep:          (step: WizardStep) => void;
  setSelectedVehicleType: (t: VehicleType) => void;
  setStartLocation:       (l: LocationInput | null) => void;
  setDestination:         (l: LocationInput | null) => void;
  setStartAddress:        (a: string) => void;
  setDestAddress:         (a: string) => void;
  setPreviewResult:       (r: RoutePreviewResult | null) => void;
  setPreviewLoading:      (v: boolean) => void;
  setPreviewError:        (e: string) => void;
  setCreating:            (v: boolean) => void;
  setCreateError:         (e: string) => void;
  resetWizard:            () => void;

  // Emergencies
  upsertEmergency:   (e: ActiveEmergency) => void;
  removeEmergency:   (id: string) => void;
  selectVehicle:     (id: string | null) => void;
  updateVehiclePos:  (id: string, lat: number, lng: number, speed: number, heading: number, eta?: number) => void;

  // Socket
  setSocketConnected: (v: boolean) => void;

  // Map
  setMapClickMode: (mode: PortalState['mapClickMode']) => void;
}

export const usePortalStore = create<PortalState & PortalActions>()((set, get) => ({
  user: null, accessToken: null, isAuthenticated: false,
  wizardStep: 'vehicle',
  selectedVehicleType: null,
  startLocation: null, destination: null,
  startAddress: '', destAddress: '',
  previewResult: null, isPreviewLoading: false, previewError: '',
  isCreating: false, createError: '',
  activeEmergencies: new Map(),
  selectedVehicleId: null,
  socketConnected: false,
  mapClickMode: 'none',

  login: (user, accessToken, refreshToken) => {
    sessionStorage.setItem('op_access_token', accessToken);
    sessionStorage.setItem('op_refresh_token', refreshToken);
    sessionStorage.setItem('op_user', JSON.stringify(user));
    set({ user, accessToken, isAuthenticated: true });
  },

  logout: () => {
    sessionStorage.clear();
    set({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      wizardStep: 'vehicle',
      selectedVehicleType: null,
      startLocation: null,
      destination: null,
      startAddress: '',
      destAddress: '',
      previewResult: null,
      isPreviewLoading: false,
      previewError: '',
      isCreating: false,
      createError: '',
      activeEmergencies: new Map(),
      selectedVehicleId: null,
      socketConnected: false,
      mapClickMode: 'none',
    });
  },

  setWizardStep:          step  => set({ wizardStep: step }),
  setSelectedVehicleType: t     => set({ selectedVehicleType: t, previewResult: null, previewError: '' }),
  setStartLocation:       l     => set({ startLocation: l, previewResult: null, previewError: '' }),
  setDestination:         l     => set({ destination: l, previewResult: null, previewError: '' }),
  setStartAddress:        a     => set({ startAddress: a, previewResult: null, previewError: '' }),
  setDestAddress:         a     => set({ destAddress: a, previewResult: null, previewError: '' }),
  setPreviewResult:       r     => set({ previewResult: r }),
  setPreviewLoading:      v     => set({ isPreviewLoading: v }),
  setPreviewError:        e     => set({ previewError: e }),
  setCreating:            v     => set({ isCreating: v }),
  setCreateError:         e     => set({ createError: e }),

  resetWizard: () => set({
    wizardStep: 'vehicle',
    selectedVehicleType: null,
    startLocation: null, destination: null,
    startAddress: '', destAddress: '',
    previewResult: null, previewError: '',
    isCreating: false, createError: '',
    mapClickMode: 'none',
  }),

  upsertEmergency: e => set(state => {
    const m = new Map(state.activeEmergencies);
    m.set(e.vehicleId, e);
    return { activeEmergencies: m };
  }),

  removeEmergency: id => set(state => {
    const m = new Map(state.activeEmergencies);
    m.delete(id);
    return { activeEmergencies: m };
  }),

  selectVehicle: id => set({ selectedVehicleId: id }),

  updateVehiclePos: (id, lat, lng, speed, heading, eta) => set(state => {
    const m = new Map(state.activeEmergencies);
    const e = m.get(id);
    if (!e) return {};
    m.set(id, { ...e, livePosition: { lat, lng, speed, heading, updatedAt: new Date().toISOString() }, currentSpeed: speed, etaSeconds: eta ?? e.etaSeconds });
    return { activeEmergencies: m };
  }),

  setSocketConnected: v => set({ socketConnected: v }),
  setMapClickMode:    m => set({ mapClickMode: m }),
}));

// Restore session on page load
const storedUser = sessionStorage.getItem('op_user');
const storedToken = sessionStorage.getItem('op_access_token');
const storedRefresh = sessionStorage.getItem('op_refresh_token');
if (storedUser && storedToken) {
  try {
    const user = JSON.parse(storedUser) as AuthUser;
    const allowed = user && ['admin', 'operator'].includes(user.role);
    if (allowed) {
      usePortalStore.getState().login(user, storedToken, storedRefresh ?? '');
    } else {
      sessionStorage.clear();
    }
  } catch { sessionStorage.clear(); }
}
