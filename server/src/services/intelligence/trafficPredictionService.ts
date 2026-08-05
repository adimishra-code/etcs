import { TrafficSnapshot } from '../../models/TrafficModels';
import { Signal } from '../../models/Signal';
import { LatLng, haversineDistance } from '../../utils/geo';
import { redis, REDIS_KEYS, REDIS_TTL } from '../../config/redis';

export interface JunctionTrafficState {
  junctionId: string;
  congestionScore: number;
  estimatedDelaySeconds: number;
  averageSpeedKmh: number;
  signalQueueLength: number;
  congestionLevel: 'free' | 'light' | 'moderate' | 'heavy' | 'blocked';
  isStale: boolean;
}

export interface TrafficWindow {
  junctions: JunctionTrafficState[];
  overallCongestionScore: number;
  totalDelaySeconds: number;
  worstJunctionId?: string;
}

class TrafficPredictionService {
  /**
   * Fetch live traffic state for a set of junction IDs.
   * Redis hot cache → MongoDB → default optimistic values.
   */
  async getJunctionTrafficStates(junctionIds: string[]): Promise<Map<string, JunctionTrafficState>> {
    const result = new Map<string, JunctionTrafficState>();

    await Promise.all(
      junctionIds.map(async junctionId => {
        const cacheKey = REDIS_KEYS.trafficSnapshot(junctionId);
        const cached = await redis.get(cacheKey);

        if (cached) {
          result.set(junctionId, JSON.parse(cached) as JunctionTrafficState);
          return;
        }

        const snapshot = await TrafficSnapshot.findOne({ junctionId })
          .sort({ createdAt: -1 })
          .lean();

        const now = Date.now();
        const isStale = !snapshot || snapshot.validUntilMs < now;

        const state: JunctionTrafficState = {
          junctionId,
          congestionScore: snapshot?.congestionScore ?? 0,
          estimatedDelaySeconds: snapshot?.estimatedDelaySeconds ?? 0,
          averageSpeedKmh: snapshot?.averageSpeedKmh ?? 50,
          signalQueueLength: snapshot?.signalQueueLength ?? 0,
          congestionLevel: snapshot?.congestionLevel ?? 'free',
          isStale,
        };

        result.set(junctionId, state);

        if (!isStale) {
          await redis.setex(cacheKey, REDIS_TTL.trafficSnapshot, JSON.stringify(state));
        }
      })
    );

    return result;
  }

  async analyseRouteTrafficWindow(junctionIds: string[]): Promise<TrafficWindow> {
    const states = await this.getJunctionTrafficStates(junctionIds);
    const junctionStates = Array.from(states.values());

    const totalDelay = junctionStates.reduce((sum, j) => sum + j.estimatedDelaySeconds, 0);
    const avgCongestion =
      junctionStates.length > 0
        ? junctionStates.reduce((sum, j) => sum + j.congestionScore, 0) / junctionStates.length
        : 0;

    const worstJunction = [...junctionStates].sort((a, b) => b.congestionScore - a.congestionScore)[0];

    return {
      junctions: junctionStates,
      overallCongestionScore: avgCongestion,
      totalDelaySeconds: totalDelay,
      worstJunctionId: worstJunction?.junctionId,
    };
  }

  async isCorridorFeasible(junctionIds: string[]): Promise<{
    feasible: boolean;
    blockedJunctionId?: string;
    reason?: string;
  }> {
    const states = await this.getJunctionTrafficStates(junctionIds);

    for (const [junctionId, state] of states.entries()) {
      if (state.congestionLevel === 'blocked') {
        return {
          feasible: false,
          blockedJunctionId: junctionId,
          reason: `Junction ${junctionId} is blocked`,
        };
      }
    }
    return { feasible: true };
  }

  async upsertTrafficSnapshot(data: {
    junctionId: string;
    lat: number;
    lng: number;
    congestionLevel: 'free' | 'light' | 'moderate' | 'heavy' | 'blocked';
    congestionScore: number;
    estimatedDelaySeconds: number;
    averageSpeedKmh: number;
    signalQueueLength: number;
    source: 'google_maps' | 'internal_model' | 'manual';
    validForMs?: number;
  }): Promise<void> {
    const validUntilMs = Date.now() + (data.validForMs ?? 60_000);

    await TrafficSnapshot.create({ ...data, validUntilMs });

    const cacheState: JunctionTrafficState = {
      junctionId: data.junctionId,
      congestionScore: data.congestionScore,
      estimatedDelaySeconds: data.estimatedDelaySeconds,
      averageSpeedKmh: data.averageSpeedKmh,
      signalQueueLength: data.signalQueueLength,
      congestionLevel: data.congestionLevel,
      isStale: false,
    };

    await redis.setex(
      REDIS_KEYS.trafficSnapshot(data.junctionId),
      REDIS_TTL.trafficSnapshot,
      JSON.stringify(cacheState)
    );
  }

  async getSignalsAlongRoute(
    routePoints: LatLng[],
    radiusMeters: number
  ): Promise<Array<{ junctionId: string; signalId: string; lat: number; lng: number }>> {
    const lats = routePoints.map(p => p.lat);
    const lngs = routePoints.map(p => p.lng);
    const marginDeg = (radiusMeters / 111_320) * 1.2;

    const signals = await Signal.find({
      lat: { $gte: Math.min(...lats) - marginDeg, $lte: Math.max(...lats) + marginDeg },
      lng: { $gte: Math.min(...lngs) - marginDeg, $lte: Math.max(...lngs) + marginDeg },
      isOnline: true,
    })
      .select('junctionId lat lng _id')
      .lean();

    const result: Array<{ junctionId: string; signalId: string; lat: number; lng: number }> = [];

    for (const signal of signals) {
      const isNear = routePoints.some(
        pt => haversineDistance(pt, { lat: signal.lat, lng: signal.lng }) <= radiusMeters
      );
      if (isNear) {
        result.push({
          junctionId: signal.junctionId,
          signalId: signal._id.toString(),
          lat: signal.lat,
          lng: signal.lng,
        });
      }
    }

    return result;
  }
}

export const trafficPredictionService = new TrafficPredictionService();
