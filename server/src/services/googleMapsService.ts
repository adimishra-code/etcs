import {
  Client,
  DirectionsRequest,
  TravelMode,
  TrafficModel,
  UnitSystem,
  Status,
  DirectionsRoute,
} from '@googlemaps/google-maps-services-js';
import axios from 'axios';
import { config } from '../config/env';
import { logger } from '../config/logger';
import { redis, REDIS_KEYS, REDIS_TTL } from '../config/redis';
import { LatLng, decodePolyline } from '../utils/geo';

export interface RouteOption {
  encodedPolyline: string;
  overviewPolyline: string;
  points: LatLng[];
  distanceMeters: number;
  durationSeconds: number;
  durationInTrafficSeconds: number;
  junctionIds: string[];
  warnings: string[];
  copyrights: string;
  congestionScore: number;   // 0.0–1.0 derived from traffic ratio
  routeScore: number;        // Higher = better for emergency routing
  googleRouteId: string;
}

export interface SnappedPoint {
  lat: number;
  lng: number;
  placeId?: string;
  originalIndex?: number;
}

const mapsClient = new Client({});
const DIRECTIONS_KEY = config.GOOGLE_MAPS_DIRECTIONS_API_KEY ?? config.GOOGLE_MAPS_API_KEY;
const ROADS_KEY = config.GOOGLE_MAPS_ROADS_API_KEY ?? config.GOOGLE_MAPS_API_KEY;

function scoreCongestion(durationSeconds: number, durationInTrafficSeconds: number): number {
  if (durationSeconds <= 0) return 0;
  const ratio = durationInTrafficSeconds / durationSeconds;
  // ratio 1.0 = no traffic; ratio 3.0+ = heavily congested
  // Clamp to avoid negative values when traffic is lighter than free-flow estimates.
  return Math.max(0, Math.min((ratio - 1) / 2, 1));
}

function scoreRoute(route: RouteOption): number {
  // Lower duration-in-traffic + lower distance + lower congestion = higher score
  const timeScore = 1 - Math.min(route.durationInTrafficSeconds / 3600, 1); // normalise to 1hr
  const distScore = 1 - Math.min(route.distanceMeters / 30000, 1);          // normalise to 30km
  return (timeScore * 0.6 + distScore * 0.2 + (1 - route.congestionScore) * 0.2) * 100;
}

function parseGoogleRoute(route: DirectionsRoute, index: number): RouteOption {
  const leg = route.legs[0];
  const durationSeconds = leg.duration?.value ?? 0;
  const durationInTrafficSeconds = leg.duration_in_traffic?.value ?? durationSeconds;
  const encodedPolyline = route.overview_polyline.points;
  const points = decodePolyline(encodedPolyline);

  const congestionScore = scoreCongestion(durationSeconds, durationInTrafficSeconds);
  const option: RouteOption = {
    encodedPolyline,
    overviewPolyline: encodedPolyline,
    points,
    distanceMeters: leg.distance?.value ?? 0,
    durationSeconds,
    durationInTrafficSeconds,
    junctionIds: [], // populated by signal matching in decision engine
    warnings: route.warnings ?? [],
    copyrights: route.copyrights ?? '',
    congestionScore,
    routeScore: 0,
    googleRouteId: `gmaps-route-${index}-${Date.now()}`,
  };
  option.routeScore = scoreRoute(option);
  return option;
}

class GoogleMapsService {
  /**
   * Fetch up to `alternatives` route options between origin and destination.
   * Results are cached in Redis for `REDIS_TTL.routeCache` seconds.
   */
  async getRouteOptions(
    origin: LatLng,
    destination: LatLng,
    alternatives = 3
  ): Promise<RouteOption[]> {
    const cacheKey = `gmaps:route:${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}:${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;

    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as RouteOption[];
    }

    const request: DirectionsRequest = {
      params: {
        origin: `${origin.lat},${origin.lng}`,
        destination: `${destination.lat},${destination.lng}`,
        mode: TravelMode.driving,
        alternatives: alternatives > 1,
        departure_time: 'now',
        traffic_model: TrafficModel.best_guess,
        units: UnitSystem.metric,
        key: DIRECTIONS_KEY,
      },
    };

    try {
      const response = await mapsClient.directions(request);

      if (response.data.status !== Status.OK) {
        logger.warn('Google Maps Directions non-OK status:', {
          status: response.data.status,
          origin,
          destination,
        });
        return [];
      }

      const options = response.data.routes.map((r, i) => parseGoogleRoute(r, i));
      options.sort((a, b) => b.routeScore - a.routeScore);

      await redis.setex(cacheKey, REDIS_TTL.routeCache, JSON.stringify(options));
      return options;
    } catch (err) {
      logger.error('Google Maps Directions API error:', err);
      return [];
    }
  }

  /**
   * Snap raw GPS coordinates to the nearest road using the Roads API.
   * Falls back to original coordinates if Roads API fails.
   */
  async snapToRoad(points: LatLng[]): Promise<SnappedPoint[]> {
    if (!ROADS_KEY) {
      return points.map(p => ({ lat: p.lat, lng: p.lng }));
    }

    const pathStr = points.map(p => `${p.lat},${p.lng}`).join('|');
    try {
      const response = await axios.get<{
        snappedPoints: Array<{
          location: { latitude: number; longitude: number };
          placeId: string;
          originalIndex?: number;
        }>;
      }>('https://roads.googleapis.com/v1/snapToRoads', {
        params: { path: pathStr, interpolate: false, key: ROADS_KEY },
        timeout: 5000,
      });

      return response.data.snappedPoints.map(sp => ({
        lat: sp.location.latitude,
        lng: sp.location.longitude,
        placeId: sp.placeId,
        originalIndex: sp.originalIndex,
      }));
    } catch (err) {
      logger.warn('Roads API snap failed, using raw coordinates:', err);
      return points.map(p => ({ lat: p.lat, lng: p.lng }));
    }
  }

  /**
   * Snap a single GPS point to the nearest road.
   */
  async snapSinglePoint(point: LatLng): Promise<SnappedPoint> {
    const results = await this.snapToRoad([point]);
    return results[0] ?? { lat: point.lat, lng: point.lng };
  }

  /**
   * Compute current ETA from a position to a destination using live traffic.
   */
  async computeETA(
    currentPosition: LatLng,
    destination: LatLng
  ): Promise<{ etaSeconds: number; distanceMeters: number; congestionScore: number }> {
    const options = await this.getRouteOptions(currentPosition, destination, 1);
    if (options.length === 0) {
      return { etaSeconds: 0, distanceMeters: 0, congestionScore: 0 };
    }
    const best = options[0];
    return {
      etaSeconds: best.durationInTrafficSeconds,
      distanceMeters: best.distanceMeters,
      congestionScore: best.congestionScore,
    };
  }

  /**
   * Compare the current route against fresh alternatives to determine
   * if a reroute would yield a meaningful improvement.
   */
  async compareRouteAlternatives(
    currentPosition: LatLng,
    destination: LatLng,
    currentRouteEtaSeconds: number,
    improvementThresholdPercent: number
  ): Promise<{
    shouldReroute: boolean;
    bestAlternative: RouteOption | null;
    etaGainSeconds: number;
    reason: string;
  }> {
    const options = await this.getRouteOptions(currentPosition, destination, 3);

    if (options.length === 0) {
      return {
        shouldReroute: false,
        bestAlternative: null,
        etaGainSeconds: 0,
        reason: 'No alternative routes available',
      };
    }

    const best = options[0];
    const etaGain = currentRouteEtaSeconds - best.durationInTrafficSeconds;
    const improvementPercent =
      currentRouteEtaSeconds > 0 ? (etaGain / currentRouteEtaSeconds) * 100 : 0;

    if (improvementPercent >= improvementThresholdPercent && etaGain > 30) {
      return {
        shouldReroute: true,
        bestAlternative: best,
        etaGainSeconds: etaGain,
        reason: `Alternative route is ${improvementPercent.toFixed(1)}% faster (${etaGain}s gain)`,
      };
    }

    // Also reroute if congestion on current route is critical and alternative is clear
    if (best.congestionScore < 0.3 && options[0].congestionScore > 0.7) {
      return {
        shouldReroute: true,
        bestAlternative: best,
        etaGainSeconds: etaGain,
        reason: 'Current route heavily congested; clear alternate available',
      };
    }

    return {
      shouldReroute: false,
      bestAlternative: best,
      etaGainSeconds: etaGain,
      reason: `Improvement (${improvementPercent.toFixed(1)}%) below threshold`,
    };
  }

  /**
   * Generate ordered junction IDs along a route polyline by matching
   * the route points against the known signal database bounding box.
   * Used by the corridor planner to determine the signal activation sequence.
   */
  async getRouteJunctionIds(
    routePoints: LatLng[],
    junctionCandidates: Array<{ junctionId: string; lat: number; lng: number }>
  ): Promise<string[]> {
    const MATCH_RADIUS = config.SIGNAL_CONTROL_RADIUS_METERS;
    const matched: Array<{ junctionId: string; routeIndex: number; distance: number }> = [];

    for (const junction of junctionCandidates) {
      let closestIndex = -1;
      let closestDist = Infinity;
      routePoints.forEach((pt, idx) => {
        const d = Math.hypot(pt.lat - junction.lat, pt.lng - junction.lng) * 111_320;
        if (d < closestDist) {
          closestDist = d;
          closestIndex = idx;
        }
      });
      if (closestDist <= MATCH_RADIUS && closestIndex >= 0) {
        matched.push({ junctionId: junction.junctionId, routeIndex: closestIndex, distance: closestDist });
      }
    }

    // Sort in route traversal order
    matched.sort((a, b) => a.routeIndex - b.routeIndex);
    // Deduplicate by junctionId keeping earliest
    const seen = new Set<string>();
    return matched
      .filter(m => {
        if (seen.has(m.junctionId)) return false;
        seen.add(m.junctionId);
        return true;
      })
      .map(m => m.junctionId);
  }

  /**
   * Invalidate the route cache for a vehicle position (called on reroute).
   */
  async invalidateRouteCache(vehicleId: string): Promise<void> {
    const key = REDIS_KEYS.routeCache(vehicleId);
    await redis.del(key);
  }
}

export const googleMapsService = new GoogleMapsService();
