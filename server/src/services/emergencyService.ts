/**
 * emergencyService.ts
 *
 * Orchestrates the complete operator-driven emergency creation lifecycle:
 *   1. Resolve addresses → coordinates
 *   2. Generate Google Maps route
 *   3. Create EmergencyVehicle record
 *   4. Create Route record
 *   5. Create and immediately activate CorridorSession
 *   6. Trigger decision engine initial run
 *   7. Emit all realtime socket events
 *   8. Write audit trail
 */

import mongoose from 'mongoose';
import axios from 'axios';

import { EmergencyVehicle, IEmergencyVehicle } from '../models/EmergencyVehicle';
import { Route, IRoute } from '../models/Route';
import type { ICorridorSession } from '../models/CorridorSession';
import { Alert } from '../models/OperationalModels';

import { decisionEngine } from './decisionEngine';
import { googleMapsService } from './googleMapsService';
import { corridorPlannerService } from './intelligence/corridorPlannerService';
import { trafficPredictionService } from './intelligence/trafficPredictionService';
import { etaService } from './intelligence/etaService';
import { auditService } from './auditService';

import { getSocketServer, SOCKET_ROOMS, SOCKET_EVENTS } from '../sockets/socket.server';
import { config } from '../config/env';
import { logger } from '../config/logger';

import {
  VehicleType,
  VehicleStatus,
  RouteStatus,
  AlertType,
  AlertSeverity,
  GPSSource,
  VEHICLE_PRIORITY,
} from '../types/enums';

// ─── Public DTOs ─────────────────────────────────────────────────────────────

export interface LocationInput {
  lat?: number;
  lng?: number;
  address?: string;
}

export interface CreateEmergencyDTO {
  vehicleType: VehicleType;
  callSign?: string;
  startLocation: LocationInput;
  destination: LocationInput;
  operatorId: string;
  operatorRole: string;
  notes?: string;
  isSimulated?: boolean;
}

export interface UpdateDestinationDTO {
  vehicleId: string;
  newDestination: LocationInput;
  operatorId: string;
}

export interface EmergencyCreationResult {
  vehicle: IEmergencyVehicle;
  route: IRoute;
  corridorSession: ICorridorSession;
  etaSeconds: number;
  priority: number;
  distanceMeters: number;
  junctionCount: number;
}

export interface RoutePreviewResult {
  origin: { lat: number; lng: number; address?: string };
  destination: { lat: number; lng: number; address?: string };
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

export interface PreviewEmergencyDTO {
  vehicleType: VehicleType;
  startLocation: LocationInput;
  destination: LocationInput;
}

// ─── Address resolution ───────────────────────────────────────────────────────

async function resolveToLatLng(
  location: LocationInput
): Promise<{ lat: number; lng: number }> {
  if (location.lat !== undefined && location.lng !== undefined) {
    return { lat: location.lat, lng: location.lng };
  }

  if (!location.address) {
    throw new Error('Location must provide either lat/lng or an address string');
  }

  // Google Geocoding API
  const apiKey = config.GOOGLE_MAPS_API_KEY;
  const url = 'https://maps.googleapis.com/maps/api/geocode/json';

  try {
    const response = await axios.get<{
      status: string;
      results: Array<{
        geometry: { location: { lat: number; lng: number } };
      }>;
    }>(url, {
      params: { address: location.address, key: apiKey },
      timeout: 8000,
    });

    if (response.data.status !== 'OK' || response.data.results.length === 0) {
      throw new Error(
        `Geocoding failed for "${location.address}": status=${response.data.status}`
      );
    }

    const { lat, lng } = response.data.results[0].geometry.location;
    logger.debug(`Geocoded "${location.address}" → (${lat}, ${lng})`);
    return { lat, lng };
  } catch (err) {
    if (axios.isAxiosError(err)) {
      throw new Error(`Geocoding API unreachable: ${err.message}`);
    }
    throw err;
  }
}

async function resolveAddressFromLatLng(lat: number, lng: number): Promise<string> {
  try {
    const response = await axios.get<{
      status: string;
      results: Array<{ formatted_address: string }>;
    }>('https://maps.googleapis.com/maps/api/geocode/json', {
      params: { latlng: `${lat},${lng}`, key: config.GOOGLE_MAPS_API_KEY },
      timeout: 5000,
    });
    if (response.data.status === 'OK' && response.data.results.length > 0) {
      return response.data.results[0].formatted_address;
    }
  } catch {
    // Non-fatal — fall back to coordinate string
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

// ─── Duplicate / overlap check ────────────────────────────────────────────────

async function checkForDuplicateEmergency(
  vehicleType: VehicleType,
  originLat: number,
  originLng: number
): Promise<void> {
  const radiusDeg = 0.002; // ~220m
  const existing = await EmergencyVehicle.findOne({
    vehicleType,
    status: { $in: [VehicleStatus.DISPATCHED, VehicleStatus.EN_ROUTE] },
    'livePosition.lat': { $gte: originLat - radiusDeg, $lte: originLat + radiusDeg },
    'livePosition.lng': { $gte: originLng - radiusDeg, $lte: originLng + radiusDeg },
  }).lean();

  if (existing) {
    throw new Error(
      `Duplicate emergency: a ${vehicleType} (${existing.callSign}) is already active within 220m of that origin`
    );
  }
}

// ─── Main service class ───────────────────────────────────────────────────────

class EmergencyService {
  /**
   * Generate a read-only route preview without creating any database records.
   * Used by the operator portal before the operator activates an emergency.
   */
  async previewEmergency(dto: PreviewEmergencyDTO): Promise<RoutePreviewResult> {
    const { vehicleType } = dto;

    const [origin, destination] = await Promise.all([
      resolveToLatLng(dto.startLocation),
      resolveToLatLng(dto.destination),
    ]);

    const routeOptions = await googleMapsService.getRouteOptions(origin, destination, 3);
    if (routeOptions.length === 0) {
      throw new Error('Google Maps returned no route for preview');
    }

    const bestRoute = routeOptions[0];
    const signalCandidates = await trafficPredictionService.getSignalsAlongRoute(
      bestRoute.points,
      config.SIGNAL_CONTROL_RADIUS_METERS
    );
    const junctionIds = await googleMapsService.getRouteJunctionIds(
      bestRoute.points,
      signalCandidates
    );

    const etaResult = await etaService.compute(
      origin,
      destination,
      config.SIMULATION_DEFAULT_SPEED_KMH
    );

    const corridorPreview = await corridorPlannerService.previewCorridorRequirements({
      vehicleType,
      routeJunctionIds: junctionIds,
      routePoints: bestRoute.points,
    });

    return {
      origin,
      destination,
      route: {
        id: `preview-${Date.now()}`,
        encodedPolyline: bestRoute.encodedPolyline,
        distanceMeters: bestRoute.distanceMeters,
        etaSeconds: etaResult.etaSeconds,
        junctionCount: junctionIds.length,
        junctionIds,
        congestionScore: bestRoute.congestionScore,
        warnings: bestRoute.warnings,
      },
      eta: {
        seconds: etaResult.etaSeconds,
        minutes: Math.round(etaResult.etaSeconds / 60),
        formatted: `~${Math.max(1, Math.round(etaResult.etaSeconds / 60))} min`,
      },
      corridorSession: {
        status: 'preview',
        signalPlanCount: corridorPreview.signalPlanCount,
        requiresOperatorApproval: corridorPreview.requiresOperatorApproval,
      },
      conflictCount: corridorPreview.conflictCount,
      conflictingSessionIds: corridorPreview.conflictingSessionIds,
      vehicleType,
    };
  }

  /**
   * Full operator-driven emergency creation pipeline.
   * Resolves locations → builds route → activates corridor → triggers engine.
   */
  async createEmergency(dto: CreateEmergencyDTO): Promise<EmergencyCreationResult> {
    const { vehicleType, operatorId, notes, isSimulated = false } = dto;

    // ── 1. Resolve coordinates ────────────────────────────────────────────
    const [origin, destination] = await Promise.all([
      resolveToLatLng(dto.startLocation),
      resolveToLatLng(dto.destination),
    ]);

    logger.info(
      `Emergency creation: ${vehicleType} from (${origin.lat},${origin.lng}) → (${destination.lat},${destination.lng})`
    );

    // ── 2. Duplicate check ────────────────────────────────────────────────
    await checkForDuplicateEmergency(vehicleType, origin.lat, origin.lng);

    // ── 3. Resolve human-readable destination name ─────────────────────────
    const destinationName =
      dto.destination.address ??
      (await resolveAddressFromLatLng(destination.lat, destination.lng));

    const originName =
      dto.startLocation.address ??
      (await resolveAddressFromLatLng(origin.lat, origin.lng));

    // ── 4. Compute route via Google Maps ──────────────────────────────────
    const routeOptions = await googleMapsService.getRouteOptions(origin, destination, 3);
    if (routeOptions.length === 0) {
      throw new Error(
        `Google Maps returned no route from "${originName}" to "${destinationName}". Check coordinates and API key.`
      );
    }
    const bestRoute = routeOptions[0];

    // ── 5. Match signals along route ──────────────────────────────────────
    const signalCandidates = await trafficPredictionService.getSignalsAlongRoute(
      bestRoute.points,
      config.SIGNAL_CONTROL_RADIUS_METERS
    );
    const junctionIds = await googleMapsService.getRouteJunctionIds(
      bestRoute.points,
      signalCandidates
    );

    // ── 6. Compute ETA ────────────────────────────────────────────────────
    const etaResult = await etaService.compute(
      origin,
      destination,
      config.SIMULATION_DEFAULT_SPEED_KMH
    );

    // ── 7. Assign priority ────────────────────────────────────────────────
    const priority = VEHICLE_PRIORITY[vehicleType];

    // ── 8. Generate call sign ─────────────────────────────────────────────
    const callSign =
      dto.callSign ??
      `${vehicleType.toUpperCase().slice(0, 3)}-${Date.now().toString(36).toUpperCase()}`;

    // ── 9. Create EmergencyVehicle ────────────────────────────────────────
    const vehicle = await EmergencyVehicle.create({
      callSign,
      registration: `OPS-${callSign}`,
      vehicleType,
      priority,
      status: VehicleStatus.DISPATCHED,
      assignedOperator: new mongoose.Types.ObjectId(operatorId),
      livePosition: {
        lat: origin.lat,
        lng: origin.lng,
        speed: 0,
        heading: 0,
        updatedAt: new Date(),
      },
      destination: destinationName,
      destinationLat: destination.lat,
      destinationLng: destination.lng,
      routeStatus: RouteStatus.ACTIVE,
      lastGpsAt: new Date(),
      gpsConfidence: 1.0,
      gpsIsFresh: true,
      gpsSource: GPSSource.MANUAL,
      currentSpeed: 0,
      heading: 0,
      rerouteCount: 0,
      routeDeviationScore: 0,
      isSimulated,
      // Extended operator-creation fields
      source: 'operator',
    } as Parameters<typeof EmergencyVehicle.create>[0]);

    // ── 10. Create Route record ───────────────────────────────────────────
    const route = await Route.create({
      vehicleId: vehicle._id,
      originLat: origin.lat,
      originLng: origin.lng,
      destinationLat: destination.lat,
      destinationLng: destination.lng,
      destinationName,
      encodedPolyline: bestRoute.encodedPolyline,
      overviewPolyline: bestRoute.overviewPolyline,
      segments: [],
      junctionIds,
      totalDistanceMeters: bestRoute.distanceMeters,
      totalDurationSeconds: bestRoute.durationSeconds,
      congestionScore: bestRoute.congestionScore,
      confidence: 0.95,
      routeScore: bestRoute.routeScore,
      etaSeconds: etaResult.etaSeconds,
      etaUpdatedAt: new Date(),
      validUntil: new Date(Date.now() + config.ROUTE_RECALCULATION_INTERVAL_MS * 3),
      status: RouteStatus.ACTIVE,
      isAlternate: false,
      warnings: bestRoute.warnings,
      copyrights: bestRoute.copyrights,
      isSimulated,
    });

    // ── 11. Link route back to vehicle ────────────────────────────────────
    await EmergencyVehicle.findByIdAndUpdate(vehicle._id, {
      currentRouteId: route._id,
      status: VehicleStatus.EN_ROUTE,
    });

    // ── 12. Activate green corridor immediately ───────────────────────────
    const corridorResult = await corridorPlannerService.activateCorridor(
      vehicle._id.toString(),
      route._id.toString(),
      isSimulated,
      operatorId
    );
    const corridorSession = corridorResult.session;

    if (corridorResult.conflictingSessionIds.length > 0) {
      const conflictMessage = corridorResult.requiresOperatorApproval
        ? `Route conflicts detected with ${corridorResult.conflictingSessionIds.length} active corridor(s); operator approval required.`
        : `Conflicting corridor(s) paused to prioritize ${vehicleType} emergency.`;

      const conflictAlert = await Alert.create({
        type: AlertType.CORRIDOR_CONFLICT,
        severity: AlertSeverity.WARNING,
        title: 'Corridor Conflict Detected',
        message: conflictMessage,
        relatedVehicleId: vehicle._id,
        relatedCorridorId: corridorSession._id,
        sourceModule: 'emergency.service',
        metadata: {
          conflictingSessionIds: corridorResult.conflictingSessionIds,
          requiresOperatorApproval: corridorResult.requiresOperatorApproval,
        },
      });

      const socket = getSocketServer();
      const conflictPayload = {
        corridorSessionId: corridorSession._id.toString(),
        vehicleId: vehicle._id.toString(),
        vehicleType,
        conflictingSessionIds: corridorResult.conflictingSessionIds,
        requiresApproval: corridorResult.requiresOperatorApproval,
        conflictCount: corridorResult.conflictingSessionIds.length,
      };
      socket.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CONFLICT_DETECTED, conflictPayload);
      socket.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.CONFLICT_DETECTED, conflictPayload);
      socket.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.CONFLICT_DETECTED, conflictPayload);
      socket.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.ALERT_NEW, {
        alertId: conflictAlert._id.toString(),
        type: AlertType.CORRIDOR_CONFLICT,
        severity: AlertSeverity.WARNING,
        title: 'Corridor Conflict Detected',
        message: conflictMessage,
        vehicleId: vehicle._id.toString(),
      });

      if (!corridorResult.requiresOperatorApproval) {
        socket.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CONFLICT_RESOLVED, conflictPayload);
        socket.to(SOCKET_ROOMS.OPERATORS).emit(SOCKET_EVENTS.CONFLICT_RESOLVED, conflictPayload);
      }
    }

    // Link corridor to vehicle
    await EmergencyVehicle.findByIdAndUpdate(vehicle._id, {
      activeCorridorId: corridorSession._id,
    });

    // ── 13. Trigger decision engine initial run ───────────────────────────
    decisionEngine
      .processGPSUpdate({
        vehicleId: vehicle._id.toString(),
        lat: origin.lat,
        lng: origin.lng,
        speed: 0,
        heading: 0,
        timestamp: new Date(),
        vehicleType,
        destination: destinationName,
        destinationLat: destination.lat,
        destinationLng: destination.lng,
        confidence: 1.0,
        source: GPSSource.MANUAL,
        routeId: route._id.toString(),
        isSimulated,
      })
      .catch(err => logger.warn('Decision engine initial run error:', err));

    // ── 14. Create informational alert ───────────────────────────────────
    const alert = await Alert.create({
      type: AlertType.GPS_STALE, // Reuse type — ideally add EMERGENCY_CREATED to enum
      severity: AlertSeverity.INFO,
      title: `Emergency Created: ${callSign}`,
      message: `${vehicleType} emergency dispatched to "${destinationName}" by operator ${operatorId}. ETA: ${Math.round(etaResult.etaSeconds)}s.`,
      relatedVehicleId: vehicle._id,
      relatedCorridorId: corridorSession._id,
      sourceModule: 'emergency.service',
      metadata: { originName, destinationName, notes },
    });

    // ── 15. Emit socket events ────────────────────────────────────────────
    this.emitEmergencyCreatedEvents({
      vehicle,
      route,
      corridorSession,
      etaResult,
      priority,
      alert: alert._id.toString(),
    });

    // ── 16. Audit log ─────────────────────────────────────────────────────
    await auditService.log({
      actorId: new mongoose.Types.ObjectId(operatorId),
      actorType: 'user',
      action: 'emergency.create',
      entityType: 'EmergencyVehicle',
      entityId: vehicle._id.toString(),
      sourceModule: 'emergency.service',
      severity: 'critical',
      metadata: {
        vehicleType,
        callSign,
        priority,
        origin,
        destination,
        destinationName,
        routeId: route._id.toString(),
        corridorSessionId: corridorSession._id.toString(),
        etaSeconds: etaResult.etaSeconds,
        junctionCount: junctionIds.length,
        notes,
        isSimulated,
      },
    });

    logger.info(
      `Emergency created: ${callSign} (${vehicleType}) ETA=${Math.round(etaResult.etaSeconds)}s junctions=${junctionIds.length}`
    );

    return {
      vehicle: (await EmergencyVehicle.findById(vehicle._id))!,
      route,
      corridorSession,
      etaSeconds: etaResult.etaSeconds,
      priority,
      distanceMeters: bestRoute.distanceMeters,
      junctionCount: junctionIds.length,
    };
  }

  // ── Cancel emergency ──────────────────────────────────────────────────────

  async cancelEmergency(
    vehicleId: string,
    operatorId: string,
    reason = 'operator_cancelled'
  ): Promise<void> {
    const vehicle = await EmergencyVehicle.findById(vehicleId);
    if (!vehicle) throw new Error(`Vehicle ${vehicleId} not found`);

    if (
      vehicle.status === VehicleStatus.OFFLINE ||
      vehicle.status === VehicleStatus.IDLE
    ) {
      throw new Error(`Emergency ${vehicle.callSign} is not active (status: ${vehicle.status})`);
    }

    const previousStatus = vehicle.status;

    // Deactivate corridor
    if (vehicle.activeCorridorId) {
      await corridorPlannerService.deactivateCorridor(
        vehicle.activeCorridorId.toString(),
        reason,
        operatorId
      );
    }

    // Cancel active route
    if (vehicle.currentRouteId) {
      await Route.findByIdAndUpdate(vehicle.currentRouteId, {
        status: RouteStatus.CANCELLED,
      });
    }

    // Mark vehicle as idle/offline
    await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
      status: VehicleStatus.IDLE,
      activeCorridorId: undefined,
      routeStatus: RouteStatus.CANCELLED,
      gpsIsFresh: false,
    });

    // Socket broadcast
    const io = getSocketServer();
    io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CORRIDOR_DEACTIVATE, {
      vehicleId,
      callSign: vehicle.callSign,
      vehicleType: vehicle.vehicleType,
      reason,
      cancelledBy: operatorId,
      cancelledAt: new Date(),
    });
    io.to(SOCKET_ROOMS.VEHICLES).emit(SOCKET_EVENTS.VEHICLE_UPDATE, {
      vehicleId,
      status: VehicleStatus.IDLE,
      cancelled: true,
    });
    io.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.ALERT_NEW, {
      type: 'emergency_cancelled',
      severity: AlertSeverity.INFO,
      title: `Emergency Cancelled: ${vehicle.callSign}`,
      message: `${vehicle.vehicleType} emergency cancelled by operator. Reason: ${reason}`,
      vehicleId,
    });

    // Audit
    await auditService.log({
      actorId: new mongoose.Types.ObjectId(operatorId),
      actorType: 'user',
      action: 'emergency.cancel',
      entityType: 'EmergencyVehicle',
      entityId: vehicleId,
      sourceModule: 'emergency.service',
      severity: 'high',
      before: { status: previousStatus },
      after: { status: VehicleStatus.IDLE, reason },
      metadata: { reason, callSign: vehicle.callSign },
    });

    logger.info(`Emergency cancelled: ${vehicle.callSign} — ${reason}`);
  }

  // ── Update destination ────────────────────────────────────────────────────

  async updateDestination(dto: UpdateDestinationDTO): Promise<{
    route: IRoute;
    etaSeconds: number;
  }> {
    const { vehicleId, operatorId } = dto;

    const vehicle = await EmergencyVehicle.findById(vehicleId);
    if (!vehicle) throw new Error(`Vehicle ${vehicleId} not found`);
    if (!vehicle.livePosition) throw new Error('Vehicle has no live position for reroute');

    const oldDestination = {
      name: vehicle.destination,
      lat: vehicle.destinationLat,
      lng: vehicle.destinationLng,
    };

    // Resolve new destination
    const newDest = await resolveToLatLng(dto.newDestination);
    const newDestName =
      dto.newDestination.address ??
      (await resolveAddressFromLatLng(newDest.lat, newDest.lng));

    const origin = {
      lat: vehicle.livePosition.lat,
      lng: vehicle.livePosition.lng,
    };

    // Compute new route
    const routeOptions = await googleMapsService.getRouteOptions(origin, newDest, 3);
    if (routeOptions.length === 0) {
      throw new Error(`No route found to new destination "${newDestName}"`);
    }
    const best = routeOptions[0];

    const signalCandidates = await trafficPredictionService.getSignalsAlongRoute(
      best.points,
      config.SIGNAL_CONTROL_RADIUS_METERS
    );
    const junctionIds = await googleMapsService.getRouteJunctionIds(
      best.points,
      signalCandidates
    );

    const etaResult = await etaService.compute(origin, newDest, vehicle.currentSpeed || 40);

    // Cancel old route
    if (vehicle.currentRouteId) {
      await Route.findByIdAndUpdate(vehicle.currentRouteId, { status: RouteStatus.CANCELLED });
    }

    // Create new route
    const newRoute = await Route.create({
      vehicleId: vehicle._id,
      originLat: origin.lat,
      originLng: origin.lng,
      destinationLat: newDest.lat,
      destinationLng: newDest.lng,
      destinationName: newDestName,
      encodedPolyline: best.encodedPolyline,
      overviewPolyline: best.overviewPolyline,
      segments: [],
      junctionIds,
      totalDistanceMeters: best.distanceMeters,
      totalDurationSeconds: best.durationSeconds,
      congestionScore: best.congestionScore,
      confidence: 0.9,
      routeScore: best.routeScore,
      etaSeconds: etaResult.etaSeconds,
      etaUpdatedAt: new Date(),
      validUntil: new Date(Date.now() + config.ROUTE_RECALCULATION_INTERVAL_MS * 3),
      status: RouteStatus.ACTIVE,
      isAlternate: true,
      parentRouteId: vehicle.currentRouteId,
      rerouteReason: 'destination_changed_by_operator',
      warnings: best.warnings,
    });

    // Update vehicle
    await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
      destination: newDestName,
      destinationLat: newDest.lat,
      destinationLng: newDest.lng,
      currentRouteId: newRoute._id,
      routeStatus: RouteStatus.ACTIVE,
    });

    // Rebuild corridor if active
    if (vehicle.activeCorridorId) {
      await corridorPlannerService.rebuildCorridorPlan(
        vehicle.activeCorridorId.toString(),
        newRoute._id.toString(),
        origin,
        vehicle.currentSpeed || 40
      );
    }

    // Emit socket events
    const io = getSocketServer();
    io.to(SOCKET_ROOMS.ROUTES).emit(SOCKET_EVENTS.ROUTE_PREDICTION, {
      vehicleId,
      callSign: vehicle.callSign,
      newRouteId: newRoute._id,
      newDestination: newDestName,
      etaSeconds: etaResult.etaSeconds,
      distanceMeters: best.distanceMeters,
      junctionCount: junctionIds.length,
      updatedAt: new Date(),
    });
    io.to(SOCKET_ROOMS.VEHICLES).emit(SOCKET_EVENTS.VEHICLE_REROUTE, {
      vehicleId,
      trigger: 'destination_changed',
      newDestination: newDestName,
      etaSeconds: etaResult.etaSeconds,
    });

    // Audit
    await auditService.log({
      actorId: new mongoose.Types.ObjectId(operatorId),
      actorType: 'user',
      action: 'emergency.update_destination',
      entityType: 'EmergencyVehicle',
      entityId: vehicleId,
      sourceModule: 'emergency.service',
      severity: 'high',
      before: { destination: oldDestination },
      after: {
        destination: { name: newDestName, lat: newDest.lat, lng: newDest.lng },
        routeId: newRoute._id.toString(),
      },
      metadata: { callSign: vehicle.callSign },
    });

    logger.info(`Emergency destination updated: ${vehicle.callSign} → "${newDestName}"`);

    return { route: newRoute, etaSeconds: etaResult.etaSeconds };
  }

  // ── Socket broadcast helper ───────────────────────────────────────────────

  private emitEmergencyCreatedEvents(data: {
    vehicle: IEmergencyVehicle;
    route: IRoute;
    corridorSession: ICorridorSession;
    etaResult: { etaSeconds: number; distanceMeters: number; congestionScore: number };
    priority: number;
    alert: string;
  }): void {
    const io = getSocketServer();
    const { vehicle, route, corridorSession, etaResult, priority, alert } = data;

    const vehiclePayload = {
      vehicleId: vehicle._id.toString(),
      callSign: vehicle.callSign,
      vehicleType: vehicle.vehicleType,
      priority,
      status: vehicle.status,
      livePosition: vehicle.livePosition,
      destination: vehicle.destination,
      destinationLat: vehicle.destinationLat,
      destinationLng: vehicle.destinationLng,
      createdAt: new Date(),
    };

    const routePayload = {
      routeId: route._id.toString(),
      vehicleId: vehicle._id.toString(),
      encodedPolyline: route.encodedPolyline,
      distanceMeters: route.totalDistanceMeters,
      durationSeconds: route.totalDurationSeconds,
      etaSeconds: etaResult.etaSeconds,
      junctionCount: route.junctionIds.length,
      junctionIds: route.junctionIds,
      congestionScore: etaResult.congestionScore,
    };

    const corridorPayload = {
      corridorSessionId: corridorSession._id.toString(),
      vehicleId: vehicle._id.toString(),
      vehicleType: vehicle.vehicleType,
      priority,
      status: corridorSession.status,
      signalPlanCount: corridorSession.signalPlan.length,
      etaSeconds: etaResult.etaSeconds,
      activatedAt: corridorSession.activatedAt,
    };

    // vehicle:new → all vehicle subscribers + dashboard
    io.to(SOCKET_ROOMS.DASHBOARD).emit('vehicle:new', vehiclePayload);
    io.to(SOCKET_ROOMS.VEHICLES).emit('vehicle:new', vehiclePayload);

    // route:created → route subscribers
    io.to(SOCKET_ROOMS.ROUTES).emit('route:created', routePayload);
    io.to(SOCKET_ROOMS.DASHBOARD).emit('route:created', routePayload);

    // corridor:activate → all
    io.to(SOCKET_ROOMS.DASHBOARD).emit(SOCKET_EVENTS.CORRIDOR_ACTIVATE, corridorPayload);
    io.to(SOCKET_ROOMS.SIGNALS).emit(SOCKET_EVENTS.CORRIDOR_ACTIVATE, corridorPayload);

    // alert:new → operators
    io.to(SOCKET_ROOMS.ALERTS).emit(SOCKET_EVENTS.ALERT_NEW, {
      alertId: alert,
      type: 'emergency_created',
      severity: AlertSeverity.INFO,
      vehicleId: vehicle._id.toString(),
      callSign: vehicle.callSign,
    });

    // Also emit a vehicle:update so the map marker appears immediately
    io.to(SOCKET_ROOMS.VEHICLES).emit(SOCKET_EVENTS.VEHICLE_UPDATE, {
      vehicleId: vehicle._id.toString(),
      vehicleType: vehicle.vehicleType,
      lat: vehicle.livePosition!.lat,
      lng: vehicle.livePosition!.lng,
      speed: 0,
      heading: 0,
      etaSeconds: etaResult.etaSeconds,
      congestionScore: etaResult.congestionScore,
      corridorSessionId: corridorSession._id.toString(),
      timestamp: new Date(),
    });
  }
}

export const emergencyService = new EmergencyService();
