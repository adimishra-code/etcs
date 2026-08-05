export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_METERS = 6_371_000;

/** Haversine distance in metres between two coordinates */
export function haversineDistance(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
}

/** Compass bearing in degrees (0–360) from a to b */
export function bearing(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Move a point by a given distance (metres) at a given bearing */
export function destinationPoint(origin: LatLng, distanceMeters: number, bearingDeg: number): LatLng {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const δ = distanceMeters / EARTH_RADIUS_METERS;
  const θ = toRad(bearingDeg);
  const φ1 = toRad(origin.lat);
  const λ1 = toRad(origin.lng);
  const φ2 = Math.asin(
    Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ)
  );
  const λ2 =
    λ1 +
    Math.atan2(
      Math.sin(θ) * Math.sin(δ) * Math.cos(φ1),
      Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2)
    );
  return { lat: toDeg(φ2), lng: ((toDeg(λ2) + 540) % 360) - 180 };
}

/** Interpolate points along a route at fixed metre intervals */
export function interpolateRoute(points: LatLng[], stepMeters: number): LatLng[] {
  if (points.length < 2) return points;
  const result: LatLng[] = [points[0]];
  let remaining = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const segmentDist = haversineDistance(points[i], points[i + 1]);
    const segBearing = bearing(points[i], points[i + 1]);
    let walked = remaining;

    while (walked < segmentDist) {
      const pt = destinationPoint(points[i], walked, segBearing);
      result.push(pt);
      walked += stepMeters;
    }
    remaining = walked - segmentDist;
  }
  result.push(points[points.length - 1]);
  return result;
}

/** Cross-track deviation: distance in metres from point p to line a→b */
export function crossTrackDistance(p: LatLng, a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const d13 = haversineDistance(a, p) / EARTH_RADIUS_METERS;
  const θ13 = toRad(bearing(a, p));
  const θ12 = toRad(bearing(a, b));
  return Math.abs(Math.asin(Math.sin(d13) * Math.sin(θ13 - θ12)) * EARTH_RADIUS_METERS);
}

/**
 * Compute route deviation score (0–1) by finding the closest segment
 * in the route polyline and measuring cross-track error.
 * Returns 1.0 (maximum deviation) if no route points provided.
 */
export function computeRouteDeviationScore(position: LatLng, routePoints: LatLng[]): number {
  if (routePoints.length < 2) return 0;

  let minCrossTrack = Infinity;
  for (let i = 0; i < routePoints.length - 1; i++) {
    const ct = crossTrackDistance(position, routePoints[i], routePoints[i + 1]);
    if (ct < minCrossTrack) minCrossTrack = ct;
  }

  // Normalise: 0 = on route, 1 = 200m or more off route
  return Math.min(minCrossTrack / 200, 1);
}

/** Find N closest points from a list of candidates to the given position */
export function findNearestPoints<T extends LatLng>(
  position: LatLng,
  candidates: T[],
  n: number
): Array<T & { distanceMeters: number }> {
  return candidates
    .map(c => ({ ...c, distanceMeters: haversineDistance(position, c) }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .slice(0, n);
}

/** Decode a Google Maps encoded polyline into an array of LatLng */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

/** Speed km/h → m/s */
export function kmhToMs(kmh: number): number {
  return kmh / 3.6;
}

/** ETA in seconds = distance(m) / speed(m/s) */
export function etaSeconds(distanceMeters: number, speedKmh: number): number {
  if (speedKmh <= 0) return Infinity;
  return distanceMeters / kmhToMs(speedKmh);
}
