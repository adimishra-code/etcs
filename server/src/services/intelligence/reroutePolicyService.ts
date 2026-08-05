import mongoose from 'mongoose';
import { RerouteDecision } from '../../models/TrafficModels';
import { RerouteTrigger } from '../../types/enums';
import { config } from '../../config/env';
import { logger } from '../../config/logger';

export interface ReroutePolicyDecision {
  shouldReroute: boolean;
  requiresOperatorApproval: boolean;
  trigger: RerouteTrigger;
  reason: string;
  etaImprovementSeconds: number;
  congestionDelta: number;
}

/** Conditions that require operator sign-off before applying a reroute */
const HIGH_IMPACT_TRIGGERS = new Set<RerouteTrigger>([
  RerouteTrigger.ROAD_BLOCKED,
  RerouteTrigger.HIGHER_PRIORITY_CONFLICT,
  RerouteTrigger.DESTINATION_CHANGED,
]);

class ReroutePolicyService {
  evaluateReroutePolicy(
    trigger: RerouteTrigger,
    currentEtaSeconds: number,
    alternativeEtaSeconds: number,
    currentCongestionScore: number,
    alternativeCongestionScore: number,
    routeDeviationScore: number,
    isSimulated: boolean
  ): ReroutePolicyDecision {
    const etaImprovement = currentEtaSeconds - alternativeEtaSeconds;
    const improvementPercent =
      currentEtaSeconds > 0 ? (etaImprovement / currentEtaSeconds) * 100 : 0;
    const congestionDelta = currentCongestionScore - alternativeCongestionScore;

    const thresholdPercent = isSimulated
      ? 5
      : config.REROUTE_IMPROVEMENT_THRESHOLD_PERCENT;

    let shouldReroute = false;
    let reason = '';

    switch (trigger) {
      case RerouteTrigger.TRAFFIC_JAM:
        shouldReroute =
          currentCongestionScore > 0.7 &&
          alternativeCongestionScore < 0.4 &&
          etaImprovement > 45;
        reason = `Traffic jam detected; alternate saves ${etaImprovement}s`;
        break;

      case RerouteTrigger.SIGNAL_DELAY:
        shouldReroute = etaImprovement > 60 && improvementPercent >= thresholdPercent;
        reason = `Signal delay: alternate is ${improvementPercent.toFixed(1)}% faster`;
        break;

      case RerouteTrigger.ROAD_BLOCKED:
        shouldReroute = true;
        reason = 'Current route is blocked — immediate reroute required';
        break;

      case RerouteTrigger.GPS_DEVIATION:
        shouldReroute = routeDeviationScore > 0.6;
        reason = `Vehicle deviated ${(routeDeviationScore * 100).toFixed(0)}% from planned route`;
        break;

      case RerouteTrigger.HIGHER_PRIORITY_CONFLICT:
        shouldReroute = true;
        reason = 'Higher priority emergency vehicle has right-of-way on current corridor';
        break;

      case RerouteTrigger.ETA_DEGRADED:
        shouldReroute =
          improvementPercent >= thresholdPercent && etaImprovement > 30;
        reason = `ETA degraded; alternate saves ${etaImprovement}s (${improvementPercent.toFixed(1)}%)`;
        break;

      case RerouteTrigger.CORRIDOR_INFEASIBLE:
        shouldReroute = true;
        reason = 'Cannot maintain green corridor on current route';
        break;

      case RerouteTrigger.OPERATOR_REQUESTED:
        shouldReroute = true;
        reason = 'Operator requested reroute';
        break;

      case RerouteTrigger.DESTINATION_CHANGED:
        shouldReroute = true;
        reason = 'Destination changed — computing new optimal route';
        break;
    }

    const requiresOperatorApproval =
      HIGH_IMPACT_TRIGGERS.has(trigger) && !isSimulated;

    return {
      shouldReroute,
      requiresOperatorApproval,
      trigger,
      reason,
      etaImprovementSeconds: etaImprovement,
      congestionDelta,
    };
  }

  async persistRerouteDecision(
    vehicleId: string,
    corridorSessionId: string | undefined,
    oldRouteId: string,
    decision: ReroutePolicyDecision,
    isSimulated: boolean
  ): Promise<string> {
    const record = await RerouteDecision.create({
      vehicleId: new mongoose.Types.ObjectId(vehicleId),
      corridorSessionId: corridorSessionId
        ? new mongoose.Types.ObjectId(corridorSessionId)
        : undefined,
      oldRouteId: new mongoose.Types.ObjectId(oldRouteId),
      trigger: decision.trigger,
      reason: decision.reason,
      etaImprovementSeconds: decision.etaImprovementSeconds,
      congestionDelta: decision.congestionDelta,
      approvedBy: decision.requiresOperatorApproval ? 'operator' : 'system',
      status: decision.requiresOperatorApproval ? 'pending' : 'approved',
      metadata: { isSimulated },
    });

    return record._id.toString();
  }

  async applyRerouteDecision(decisionId: string, newRouteId: string): Promise<void> {
    await RerouteDecision.findByIdAndUpdate(decisionId, {
      newRouteId: new mongoose.Types.ObjectId(newRouteId),
      status: 'applied',
      appliedAt: new Date(),
    });
  }

  async operatorApprove(decisionId: string, operatorId: string): Promise<void> {
    await RerouteDecision.findByIdAndUpdate(decisionId, {
      status: 'approved',
      approvedByOperatorId: new mongoose.Types.ObjectId(operatorId),
    });
    logger.info(`Reroute decision ${decisionId} approved by operator ${operatorId}`);
  }

  async operatorReject(decisionId: string, operatorId: string): Promise<void> {
    await RerouteDecision.findByIdAndUpdate(decisionId, {
      status: 'rejected',
      approvedByOperatorId: new mongoose.Types.ObjectId(operatorId),
    });
    logger.info(`Reroute decision ${decisionId} rejected by operator ${operatorId}`);
  }
}

export const reroutePolicyService = new ReroutePolicyService();
