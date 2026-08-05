import mongoose from 'mongoose';
import { CorridorSession } from '../../models/CorridorSession';
import { EmergencyVehicle } from '../../models/EmergencyVehicle';
import { Route } from '../../models/Route';
import { CorridorStatus, VehicleType, VEHICLE_PRIORITY } from '../../types/enums';
import { LatLng, decodePolyline, haversineDistance } from '../../utils/geo';
import { config } from '../../config/env';
import { logger } from '../../config/logger';

export interface ConflictMatch {
  sessionId: string;
  vehicleId: string;
  vehicleType: VehicleType;
  priority: number;
  overlapType: 'junction_overlap' | 'geometry_overlap' | 'mixed';
  sharedJunctionIds: string[];
  minSeparationMeters: number;
  recommendedAction: 'pause_existing' | 'requires_approval' | 'allow';
  reason: string;
}

export interface ConflictAnalysisResult {
  hasConflicts: boolean;
  requiresOperatorApproval: boolean;
  conflictingSessionIds: string[];
  matches: ConflictMatch[];
}

export interface ConflictAnalysisInput {
  routeJunctionIds: string[];
  routePoints?: LatLng[];
  vehicleType: VehicleType;
  priority: number;
  excludeSessionId?: string;
}

const GEOMETRY_CONFLICT_RADIUS_METERS = Math.max(60, config.SIGNAL_CONTROL_RADIUS_METERS * 0.6);
const SAMPLE_STRIDE = 4;

function samplePoints(points: LatLng[]): LatLng[] {
  if (points.length <= 2) return points;
  return points.filter((_, idx) => idx % SAMPLE_STRIDE === 0 || idx === points.length - 1);
}

function minSeparationMeters(a: LatLng[], b: LatLng[]): number {
  if (a.length === 0 || b.length === 0) return Infinity;
  const aSample = samplePoints(a);
  const bSample = samplePoints(b);

  let min = Infinity;
  for (const pa of aSample) {
    for (const pb of bSample) {
      const d = haversineDistance(pa, pb);
      if (d < min) min = d;
      if (min <= GEOMETRY_CONFLICT_RADIUS_METERS) return min;
    }
  }
  return min;
}

class ConflictService {
  async analyse(input: ConflictAnalysisInput): Promise<ConflictAnalysisResult> {
    const activeSessions = await CorridorSession.find({
      status: { $in: [CorridorStatus.ACTIVE, CorridorStatus.PENDING] },
      ...(input.excludeSessionId ? { _id: { $ne: new mongoose.Types.ObjectId(input.excludeSessionId) } } : {}),
    }).lean();

    const incomingPoints = input.routePoints ?? [];
    const incomingJunctionSet = new Set(input.routeJunctionIds);
    const matches: ConflictMatch[] = [];

    for (const session of activeSessions) {
      const sessionRoute = await Route.findById(session.routeId).lean();
      if (!sessionRoute) continue;

      const sessionVehicle = await EmergencyVehicle.findById(session.vehicleId).lean();
      if (!sessionVehicle) continue;

      const sharedJunctions = sessionRoute.junctionIds.filter(j => incomingJunctionSet.has(j));
      const sessionPoints = sessionRoute.encodedPolyline ? decodePolyline(sessionRoute.encodedPolyline) : [];
      const geometryDistance = incomingPoints.length > 0 && sessionPoints.length > 0
        ? minSeparationMeters(incomingPoints, sessionPoints)
        : Infinity;

      const hasJunctionOverlap = sharedJunctions.length > 0;
      const hasGeometryOverlap = geometryDistance <= GEOMETRY_CONFLICT_RADIUS_METERS;
      if (!hasJunctionOverlap && !hasGeometryOverlap) continue;

      const existingPriority = VEHICLE_PRIORITY[sessionVehicle.vehicleType as VehicleType] ?? sessionVehicle.priority ?? 999;
      const incomingPriority = input.priority ?? VEHICLE_PRIORITY[input.vehicleType];
      const overlapType: ConflictMatch['overlapType'] = hasJunctionOverlap && hasGeometryOverlap
        ? 'mixed'
        : hasJunctionOverlap
          ? 'junction_overlap'
          : 'geometry_overlap';

      let recommendedAction: ConflictMatch['recommendedAction'];
      let reason = '';

      if (incomingPriority < existingPriority) {
        recommendedAction = 'pause_existing';
        reason = `${input.vehicleType} has higher priority than existing ${sessionVehicle.vehicleType}`;
      } else if (incomingPriority > existingPriority) {
        recommendedAction = 'requires_approval';
        reason = `Existing ${sessionVehicle.vehicleType} corridor has higher priority`;
      } else {
        // Equal-priority: deterministic tiebreak by sessionId string comparison
        // prevents deadlock — the lexicographically smaller session always wins
        const incomingIdStr = input.excludeSessionId ?? '';
        const existingIdStr = session._id.toString();
        if (incomingIdStr < existingIdStr) {
          recommendedAction = 'pause_existing';
          reason = `Equal-priority ${sessionVehicle.vehicleType} conflict — incoming corridor takes precedence (deterministic tiebreak)`;
        } else {
          recommendedAction = 'requires_approval';
          reason = `Equal-priority ${sessionVehicle.vehicleType} conflict — existing corridor has priority (deterministic tiebreak)`;
        }
      }

      matches.push({
        sessionId: session._id.toString(),
        vehicleId: session.vehicleId.toString(),
        vehicleType: sessionVehicle.vehicleType as VehicleType,
        priority: existingPriority,
        overlapType,
        sharedJunctionIds: sharedJunctions,
        minSeparationMeters: Number.isFinite(geometryDistance) ? geometryDistance : 0,
        recommendedAction,
        reason,
      });
    }

    const requiresOperatorApproval = matches.some(match => match.recommendedAction === 'requires_approval');
    const conflictingSessionIds = matches.map(match => match.sessionId);

    if (matches.length > 0) {
      logger.info('Conflict analysis complete', {
        incomingVehicleType: input.vehicleType,
        conflicts: matches.length,
        requiresOperatorApproval,
      });
    }

    return {
      hasConflicts: matches.length > 0,
      requiresOperatorApproval,
      conflictingSessionIds,
      matches,
    };
  }
}

export const conflictService = new ConflictService();
