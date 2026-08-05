export enum VehicleType {
  AMBULANCE = 'ambulance',
  FIRE_TRUCK = 'fire_truck',
  POLICE = 'police',
  COMMAND = 'command',
}

export enum VehicleStatus {
  IDLE = 'idle',
  DISPATCHED = 'dispatched',
  EN_ROUTE = 'en_route',
  ON_SCENE = 'on_scene',
  RETURNING = 'returning',
  OFFLINE = 'offline',
}

export enum RouteStatus {
  PLANNED = 'planned',
  ACTIVE = 'active',
  REROUTING = 'rerouting',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum CorridorStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum SignalState {
  GREEN = 'green',
  AMBER = 'amber',
  RED = 'red',
  FLASHING_AMBER = 'flashing_amber',
  OFF = 'off',
  EMERGENCY_GREEN = 'emergency_green',
  MANUAL_OVERRIDE = 'manual_override',
}

export enum UserRole {
  ADMIN = 'admin',
  OPERATOR = 'operator',
  ANALYTICS = 'analytics',
  SYSTEM = 'system',
}

export enum AlertSeverity {
  INFO = 'info',
  WARNING = 'warning',
  CRITICAL = 'critical',
}

export enum AlertType {
  GPS_STALE = 'gps_stale',
  GPS_LOST = 'gps_lost',
  CORRIDOR_CONFLICT = 'corridor_conflict',
  ROUTE_DEVIATION = 'route_deviation',
  SIGNAL_FAILURE = 'signal_failure',
  UPLOAD_FAILURE = 'upload_failure',
  MAPS_API_FAILURE = 'maps_api_failure',
  VEHICLE_OFFLINE = 'vehicle_offline',
  OVERRIDE_REQUIRED = 'override_required',
  REROUTE_BLOCKED = 'reroute_blocked',
}

export enum GPSSource {
  DEVICE = 'device',
  SIMULATION = 'simulation',
  MANUAL = 'manual',
  YOLO_ESTIMATED = 'yolo_estimated',
}

export enum OverrideAction {
  FORCE_GREEN = 'force_green',
  FORCE_RED = 'force_red',
  FORCE_AMBER = 'force_amber',
  SUSPEND_AUTO = 'suspend_auto',
  RESTORE_AUTO = 'restore_auto',
  ACTIVATE_CORRIDOR = 'activate_corridor',
  DEACTIVATE_CORRIDOR = 'deactivate_corridor',
}

export enum RerouteTrigger {
  TRAFFIC_JAM = 'traffic_jam',
  SIGNAL_DELAY = 'signal_delay',
  ROAD_BLOCKED = 'road_blocked',
  GPS_DEVIATION = 'gps_deviation',
  HIGHER_PRIORITY_CONFLICT = 'higher_priority_conflict',
  ETA_DEGRADED = 'eta_degraded',
  CORRIDOR_INFEASIBLE = 'corridor_infeasible',
  OPERATOR_REQUESTED = 'operator_requested',
  DESTINATION_CHANGED = 'destination_changed',
}

export const VEHICLE_PRIORITY: Record<VehicleType, number> = {
  [VehicleType.AMBULANCE]: 1,
  [VehicleType.FIRE_TRUCK]: 2,
  [VehicleType.POLICE]: 3,
  [VehicleType.COMMAND]: 4,
};
