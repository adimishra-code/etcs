/**
 * DecisionEngine — the central intelligence layer of the platform.
 *
 * decisionEngine.ts lives at src/services/
 *   → models are at ../models/
 *   → types are at ../types/
 *   → config/utils are at ../config/ and ../utils/
 *   → peer services are at ./  (same directory)
 *   → intelligence sub-services are at ./intelligence/
 */

import mongoose from 'mongoose';
import { EventEmitter } from 'events';
import { EmergencyVehicle, IEmergencyVehicle } from '../models/EmergencyVehicle';
import { Route, IRoute } from '../models/Route';
import { RoutePrediction } from '../models/TrafficModels';
import { Alert } from '../models/OperationalModels';
import { RouteStatus, RerouteTrigger, AlertType, AlertSeverity, VehicleType } from '../types/enums';
import { googleMapsService, RouteOption } from './googleMapsService';
import { auditService } from './auditService';
import { etaService } from './intelligence/etaService';
import { trafficPredictionService } from './intelligence/trafficPredictionService';
import { corridorPlannerService } from './intelligence/corridorPlannerService';
import { reroutePolicyService } from './intelligence/reroutePolicyService';
import type { JunctionTrafficState } from './intelligence/trafficPredictionService';
import { LatLng, computeRouteDeviationScore, decodePolyline } from '../utils/geo';
import { redis, REDIS_KEYS, REDIS_TTL } from '../config/redis';
import { config } from '../config/env';
import { logger } from '../config/logger';

export interface GPSUpdatePayload {
  vehicleId: string;
  lat: number;
  lng: number;
  speed: number;
  heading: number;
  timestamp: Date;
  vehicleType?: VehicleType;
  destination?: string;
  destinationLat?: number;
  destinationLng?: number;
  confidence: number;
  source: string;
  routeId?: string;
  isSimulated?: boolean;
}

export interface EngineUpdateResult {
  vehicleId: string;
  position: LatLng;
  speed: number;
  heading: number;
  etaSeconds: number;
  routeDeviationScore: number;
  rerouteDecisionId?: string;
  requiresOperatorApproval?: boolean;
  corridorSessionId?: string;
  predictedJunctionCount: number;
  events: string[];
}

export class DecisionEngine extends EventEmitter {
  private processingVehicles = new Set<string>();

  async processGPSUpdate(payload: GPSUpdatePayload): Promise<EngineUpdateResult> {
    const { vehicleId } = payload;
    const events: string[] = [];

    if (this.processingVehicles.has(vehicleId)) {
      logger.debug(`Skipping duplicate engine run for vehicle ${vehicleId}`);
      return this.emptyResult(vehicleId, payload, events);
    }

    this.processingVehicles.add(vehicleId);
    try {
      return await this._process(payload, events);
    } finally {
      this.processingVehicles.delete(vehicleId);
    }
  }

  private async _process(
    payload: GPSUpdatePayload,
    events: string[]
  ): Promise<EngineUpdateResult> {
    const {
      vehicleId, lat, lng, speed, heading,
      confidence, destination, destinationLat, destinationLng,
      source, isSimulated = false,
    } = payload;

    const position: LatLng = { lat, lng };

    // ── Step 1: Freshness & confidence gate ───────────────────────────────
    const freshnessMs = Date.now() - new Date(payload.timestamp).getTime();
    const isFresh =
      freshnessMs < config.GPS_UPDATE_STALE_MS &&
      confidence >= config.GPS_CONFIDENCE_THRESHOLD;

    if (!isFresh) {
      events.push(`GPS rejected: staleness=${freshnessMs}ms confidence=${confidence}`);
      await this.handleStaleGPS(vehicleId, freshnessMs, confidence);
      return this.emptyResult(vehicleId, payload, events);
    }

    // ── Step 2: Load vehicle ───────────────────────────────────────────────
    const vehicle = await EmergencyVehicle.findById(vehicleId);
    if (!vehicle) {
      events.push('Vehicle not found');
      return this.emptyResult(vehicleId, payload, events);
    }

    // ── Step 3: Road snap ─────────────────────────────────────────────────
    let snappedPosition = position;
    try {
      const snapped = await googleMapsService.snapSinglePoint(position);
      snappedPosition = { lat: snapped.lat, lng: snapped.lng };
      events.push(
        `Road-snapped: (${lat.toFixed(5)},${lng.toFixed(5)}) → (${snapped.lat.toFixed(5)},${snapped.lng.toFixed(5)})`
      );
    } catch {
      events.push('Road snap unavailable — using raw coordinates');
    }

    // ── Step 4: Load active route ──────────────────────────────────────────
    let activeRoute: IRoute | null = null;
    if (vehicle.currentRouteId) {
      activeRoute = await Route.findById(vehicle.currentRouteId);
    }

    // ── Step 5: Compute route deviation ───────────────────────────────────
    let routeDeviationScore = 0;
    if (activeRoute?.encodedPolyline) {
      const routePoints = decodePolyline(activeRoute.encodedPolyline);
      routeDeviationScore = computeRouteDeviationScore(snappedPosition, routePoints);
      events.push(`Route deviation score: ${routeDeviationScore.toFixed(3)}`);
    }

    // ── Step 6: Update vehicle live state ─────────────────────────────────
    await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
      livePosition: { lat: snappedPosition.lat, lng: snappedPosition.lng, speed, heading, updatedAt: new Date() },
      currentSpeed: speed,
      heading,
      lastGpsAt: new Date(),
      gpsConfidence: confidence,
      gpsIsFresh: true,
      gpsSource: source,
      routeDeviationScore,
    });

    await redis.setex(
      REDIS_KEYS.vehicleLiveState(vehicleId),
      REDIS_TTL.vehicleLiveState,
      JSON.stringify({ lat: snappedPosition.lat, lng: snappedPosition.lng, speed, heading, updatedAt: new Date() })
    );

    // ── Step 7: ETA computation ────────────────────────────────────────────
    let etaSec = 0;
    let congestionScore = 0;

    if (destinationLat !== undefined && destinationLng !== undefined) {
      const dest: LatLng = { lat: destinationLat, lng: destinationLng };
      const etaResult = await etaService.compute(snappedPosition, dest, speed);
      etaSec = etaResult.etaSeconds;
      congestionScore = etaResult.congestionScore;
      events.push(`ETA: ${Math.round(etaSec)}s congestion: ${congestionScore.toFixed(2)}`);
    }

    // ── Step 8: Reroute evaluation ─────────────────────────────────────────
    let rerouteDecisionId: string | undefined;
    let requiresOperatorApproval = false;

    if (activeRoute && destinationLat !== undefined && destinationLng !== undefined) {
      const dest: LatLng = { lat: destinationLat, lng: destinationLng };
      const rerouteResult = await this.evaluateReroute(
        vehicle, activeRoute, snappedPosition, dest,
        routeDeviationScore, congestionScore, etaSec, isSimulated, events
      );
      if (rerouteResult.triggered) {
        rerouteDecisionId = rerouteResult.decisionId;
        requiresOperatorApproval = rerouteResult.requiresApproval;
      }
    }

    // ── Step 9: Initial route computation ─────────────────────────────────
    if (!activeRoute && destinationLat !== undefined && destinationLng !== undefined) {
      const newRoute = await this.computeAndSaveRoute(
        vehicleId,
        snappedPosition,
        { lat: destinationLat, lng: destinationLng },
        destination ?? 'Destination',
        isSimulated
      );
      if (newRoute) {
        await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
          currentRouteId: newRoute._id,
          routeStatus: RouteStatus.ACTIVE,
        });
        activeRoute = newRoute;
        events.push(`Initial route computed: ${newRoute._id}`);
      }
    }

    // ── Step 10: Corridor advancement ─────────────────────────────────────
    let corridorSessionId: string | undefined;

    if (vehicle.activeCorridorId) {
      corridorSessionId = vehicle.activeCorridorId.toString();
      await corridorPlannerService.advanceCorridor(corridorSessionId, snappedPosition, speed);
      events.push(`Corridor advanced: ${corridorSessionId}`);
    } else if (activeRoute && ['dispatched', 'en_route'].includes(vehicle.status)) {
      try {
        const result = await corridorPlannerService.activateCorridor(
          vehicleId,
          activeRoute._id.toString(),
          isSimulated
        );
        corridorSessionId = result.session._id.toString();
        events.push(`Corridor auto-activated: ${corridorSessionId}`);
        this.emit('corridor:activated', {
          corridorSessionId,
          vehicleId,
          vehicleType: vehicle.vehicleType,
          requiresApproval: result.requiresOperatorApproval,
        });

        if (result.conflictingSessionIds.length > 0) {
          const conflictPayload = {
            corridorSessionId,
            vehicleId,
            vehicleType: vehicle.vehicleType,
            conflictingSessionIds: result.conflictingSessionIds,
            requiresApproval: result.requiresOperatorApproval,
            conflictCount: result.conflictingSessionIds.length,
          };
          this.emit('conflict:detected', conflictPayload);
          if (!result.requiresOperatorApproval) {
            this.emit('conflict:resolved', conflictPayload);
          }
          await this.createAlert(
            AlertType.CORRIDOR_CONFLICT,
            AlertSeverity.WARNING,
            'Corridor Conflict Detected',
            result.requiresOperatorApproval
              ? `Activated corridor for vehicle ${vehicle.callSign} conflicts with ${result.conflictingSessionIds.length} corridor(s) and requires operator approval.`
              : `Conflicting corridor(s) were paused to prioritize vehicle ${vehicle.callSign}.`,
            vehicle._id.toString()
          );
        }
      } catch (err) {
        logger.warn('Corridor activation failed:', err);
        events.push('Corridor activation failed');
      }
    }

    // ── Step 11: Junction prediction ──────────────────────────────────────
    let predictedJunctionCount = 0;

    if (activeRoute) {
      const junctionTraffic = await trafficPredictionService.analyseRouteTrafficWindow(
        activeRoute.junctionIds.slice(0, config.CORRIDOR_LOOKAHEAD_SIGNALS)
      );
      predictedJunctionCount = junctionTraffic.junctions.length;

      const predictionData = {
        vehicleType: vehicle.vehicleType,
        routeId: activeRoute._id,
        corridorSessionId: corridorSessionId ? new mongoose.Types.ObjectId(corridorSessionId) : undefined,
        currentLat: snappedPosition.lat,
        currentLng: snappedPosition.lng,
        currentSpeedKmh: speed,
        predictedJunctions: junctionTraffic.junctions.map((j: JunctionTrafficState) => ({
          junctionId: j.junctionId,
          lat: 0,
          lng: 0,
          etaSeconds: 0,
          estimatedDelaySeconds: j.estimatedDelaySeconds,
          congestionScore: j.congestionScore,
          recommendedAction: 'pre_green' as const,
        })),
        overallEtaSeconds: etaSec,
        congestionScore: junctionTraffic.overallCongestionScore,
        rerouteRecommended: false,
        confidence,
        validUntil: new Date(Date.now() + 30_000),
      };

      // vehicleId not in predictionData, so no TS2783 duplicate-key error
      await RoutePrediction.create({ vehicleId, ...predictionData });
      this.emit('route:prediction', { vehicleId, ...predictionData });
      events.push(`Predicted ${predictedJunctionCount} junctions ahead`);
    }

    // ── Step 12: Broadcast vehicle update ─────────────────────────────────
    this.emit('vehicle:update', {
      vehicleId,
      vehicleType: vehicle.vehicleType,
      lat: snappedPosition.lat,
      lng: snappedPosition.lng,
      speed,
      heading,
      etaSeconds: etaSec,
      congestionScore,
      routeDeviationScore,
      corridorSessionId,
      timestamp: new Date(),
    });
    events.push('vehicle:update emitted');

    if (rerouteDecisionId) {
      this.emit('vehicle:reroute', { vehicleId, rerouteDecisionId, requiresOperatorApproval });
    }

    await auditService.logGpsUpdate(vehicleId, snappedPosition.lat, snappedPosition.lng, source);

    return {
      vehicleId,
      position: snappedPosition,
      speed,
      heading,
      etaSeconds: etaSec,
      routeDeviationScore,
      rerouteDecisionId,
      requiresOperatorApproval,
      corridorSessionId,
      predictedJunctionCount,
      events,
    };
  }

  // ── Reroute evaluation ────────────────────────────────────────────────────

  private async evaluateReroute(
    vehicle: IEmergencyVehicle,
    activeRoute: IRoute,
    position: LatLng,
    destination: LatLng,
    deviationScore: number,
    congestionScore: number,
    currentEtaSec: number,
    isSimulated: boolean,
    events: string[]
  ): Promise<{ triggered: boolean; decisionId?: string; requiresApproval: boolean }> {
    // ── Reroute loop prevention: hard cap at 8 reroutes per journey ────────
    const MAX_REROUTES = 8;
    if ((vehicle.rerouteCount ?? 0) >= MAX_REROUTES) {
      events.push(`Reroute suppressed: vehicle has reached the ${MAX_REROUTES}-reroute limit`);
      logger.warn(`Vehicle ${vehicle.callSign} hit reroute limit (${MAX_REROUTES})`);
      return { triggered: false, requiresApproval: false };
    }

    let trigger: RerouteTrigger | null = null;

    if (deviationScore > 0.6) {
      trigger = RerouteTrigger.GPS_DEVIATION;
    } else if (congestionScore > 0.7) {
      trigger = RerouteTrigger.TRAFFIC_JAM;
    } else if (etaService.isETADegrading(activeRoute.etaSeconds, currentEtaSec, 20)) {
      trigger = RerouteTrigger.ETA_DEGRADED;
    }

    if (!trigger) {
      const { shouldReroute, bestAlternative, etaGainSeconds } =
        await googleMapsService.compareRouteAlternatives(
          position, destination, currentEtaSec, config.REROUTE_IMPROVEMENT_THRESHOLD_PERCENT
        );
      if (!shouldReroute || !bestAlternative) return { triggered: false, requiresApproval: false };
      trigger = RerouteTrigger.ETA_DEGRADED;
      events.push(`Alternate route identified: ${etaGainSeconds}s faster`);
    }

    const alternatives = await googleMapsService.getRouteOptions(position, destination, 3);
    if (alternatives.length === 0) {
      events.push('No alternates found for reroute');
      return { triggered: false, requiresApproval: false };
    }

    const best = alternatives[0];
    const decision = reroutePolicyService.evaluateReroutePolicy(
      trigger, currentEtaSec, best.durationInTrafficSeconds,
      congestionScore, best.congestionScore, deviationScore, isSimulated
    );
    events.push(`Reroute policy: ${decision.shouldReroute ? 'REROUTE' : 'HOLD'} — ${decision.reason}`);

    if (!decision.shouldReroute) return { triggered: false, requiresApproval: false };

    const decisionId = await reroutePolicyService.persistRerouteDecision(
      vehicle._id.toString(), vehicle.activeCorridorId?.toString(),
      activeRoute._id.toString(), decision, isSimulated
    );

    if (!decision.requiresOperatorApproval) {
      await this.applyReroute(
        vehicle._id.toString(), activeRoute, best, destination,
        vehicle.livePosition?.lat ?? position.lat,
        vehicle.livePosition?.lng ?? position.lng,
        decision.reason, isSimulated, decisionId
      );
      events.push(`Reroute applied: ${decision.reason}`);
    } else {
      events.push(`Reroute pending operator approval: ${decision.reason}`);
      await this.createAlert(
        AlertType.OVERRIDE_REQUIRED, AlertSeverity.WARNING,
        'Operator Approval Required',
        `Reroute recommendation for vehicle ${vehicle.callSign}: ${decision.reason}`,
        vehicle._id.toString()
      );
      this.emit('override:requested', { vehicleId: vehicle._id, decisionId, reason: decision.reason });
    }

    await auditService.logRerouteDecision(
      vehicle._id.toString(), activeRoute._id.toString(), decisionId, trigger, decision.reason
    );

    return { triggered: true, decisionId, requiresApproval: decision.requiresOperatorApproval };
  }

  private async applyReroute(
    vehicleId: string,
    oldRoute: IRoute,
    newRouteOption: RouteOption,
    destination: LatLng,
    originLat: number,
    originLng: number,
    reason: string,
    isSimulated: boolean,
    decisionId: string
  ): Promise<IRoute | null> {
    await Route.findByIdAndUpdate(oldRoute._id, { status: RouteStatus.CANCELLED });

    const signalCandidates = await trafficPredictionService.getSignalsAlongRoute(
      newRouteOption.points, config.SIGNAL_CONTROL_RADIUS_METERS
    );
    const junctionIds = await googleMapsService.getRouteJunctionIds(newRouteOption.points, signalCandidates);

    const newRoute = await Route.create({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      originLat, originLng,
      destinationLat: destination.lat, destinationLng: destination.lng,
      destinationName: oldRoute.destinationName,
      encodedPolyline: newRouteOption.encodedPolyline,
      overviewPolyline: newRouteOption.overviewPolyline,
      segments: [], junctionIds,
      totalDistanceMeters: newRouteOption.distanceMeters,
      totalDurationSeconds: newRouteOption.durationSeconds,
      congestionScore: newRouteOption.congestionScore,
      confidence: 0.9,
      routeScore: newRouteOption.routeScore,
      etaSeconds: newRouteOption.durationInTrafficSeconds,
      etaUpdatedAt: new Date(),
      validUntil: new Date(Date.now() + config.ROUTE_RECALCULATION_INTERVAL_MS * 3),
      status: RouteStatus.ACTIVE, isAlternate: true,
      parentRouteId: oldRoute._id, rerouteReason: reason,
      warnings: newRouteOption.warnings, copyrights: newRouteOption.copyrights,
      isSimulated,
    });

    await EmergencyVehicle.findByIdAndUpdate(vehicleId, {
      currentRouteId: newRoute._id,
      rerouteCount: { $inc: 1 },
      routeStatus: RouteStatus.ACTIVE,
    });

    await googleMapsService.invalidateRouteCache(vehicleId);
    await reroutePolicyService.applyRerouteDecision(decisionId, newRoute._id.toString());

    const refreshed = await EmergencyVehicle.findById(vehicleId).lean();
    if (refreshed?.activeCorridorId) {
      await corridorPlannerService.rebuildCorridorPlan(
        refreshed.activeCorridorId.toString(), newRoute._id.toString(),
        { lat: originLat, lng: originLng }, refreshed.currentSpeed
      );
    }
    return newRoute;
  }

  // ── Stale GPS handling ────────────────────────────────────────────────────

  private async handleStaleGPS(vehicleId: string, freshnessMs: number, confidence: number): Promise<void> {
    await EmergencyVehicle.findByIdAndUpdate(vehicleId, { gpsIsFresh: false, gpsConfidence: confidence });

    const isGPSLost = freshnessMs > config.GPS_UPDATE_STALE_MS * 3;
    await this.createAlert(
      isGPSLost ? AlertType.GPS_LOST : AlertType.GPS_STALE,
      isGPSLost ? AlertSeverity.CRITICAL : AlertSeverity.WARNING,
      isGPSLost ? 'GPS Signal Lost' : 'GPS Signal Stale',
      `Vehicle ${vehicleId}: last update ${Math.round(freshnessMs / 1000)}s ago (confidence: ${confidence})`,
      vehicleId
    );
    this.emit('health:gps_stale', { vehicleId, freshnessMs, confidence, isGPSLost });
  }

  // ── Route computation ─────────────────────────────────────────────────────

  async computeAndSaveRoute(
    vehicleId: string,
    origin: LatLng,
    destination: LatLng,
    destinationName: string,
    isSimulated: boolean
  ): Promise<IRoute | null> {
    const options = await googleMapsService.getRouteOptions(origin, destination, 3);

    if (options.length === 0) {
      logger.warn(`No route options returned for vehicle ${vehicleId}`);
      await this.createAlert(
        AlertType.MAPS_API_FAILURE, AlertSeverity.WARNING,
        'Route Computation Failed',
        `Could not compute route for vehicle ${vehicleId} to ${destinationName}`,
        vehicleId
      );
      return null;
    }

    const best = options[0];
    const signalCandidates = await trafficPredictionService.getSignalsAlongRoute(
      best.points, config.SIGNAL_CONTROL_RADIUS_METERS
    );
    const junctionIds = await googleMapsService.getRouteJunctionIds(best.points, signalCandidates);

    return Route.create({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      originLat: origin.lat, originLng: origin.lng,
      destinationLat: destination.lat, destinationLng: destination.lng,
      destinationName,
      encodedPolyline: best.encodedPolyline,
      overviewPolyline: best.overviewPolyline,
      segments: [], junctionIds,
      totalDistanceMeters: best.distanceMeters,
      totalDurationSeconds: best.durationSeconds,
      congestionScore: best.congestionScore,
      confidence: 0.95, routeScore: best.routeScore,
      etaSeconds: best.durationInTrafficSeconds,
      etaUpdatedAt: new Date(),
      validUntil: new Date(Date.now() + config.ROUTE_RECALCULATION_INTERVAL_MS * 3),
      status: RouteStatus.ACTIVE, isAlternate: false,
      warnings: best.warnings, copyrights: best.copyrights,
      isSimulated,
    });
  }

  // ── Alert helper ──────────────────────────────────────────────────────────

  private async createAlert(
    type: AlertType, severity: AlertSeverity,
    title: string, message: string, vehicleId: string
  ): Promise<void> {
    const alert = await Alert.create({
      type, severity, title, message,
      relatedVehicleId: new mongoose.Types.ObjectId(vehicleId),
      sourceModule: 'decision.engine',
      metadata: {},
    });
    this.emit('alert:new', { alertId: alert._id.toString(), type, severity, title, message, vehicleId });
  }

  private emptyResult(vehicleId: string, payload: GPSUpdatePayload, events: string[]): EngineUpdateResult {
    return {
      vehicleId,
      position: { lat: payload.lat, lng: payload.lng },
      speed: payload.speed,
      heading: payload.heading,
      etaSeconds: 0,
      routeDeviationScore: 0,
      predictedJunctionCount: 0,
      events,
    };
  }
}

export const decisionEngine = new DecisionEngine();
