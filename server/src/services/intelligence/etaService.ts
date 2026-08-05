import { googleMapsService } from '../googleMapsService';
import { LatLng, haversineDistance, etaSeconds } from '../../utils/geo';
import { logger } from '../../config/logger';

export interface ETAResult {
  etaSeconds: number;
  distanceMeters: number;
  congestionScore: number;
  isTrafficBased: boolean;
  computedAt: Date;
}

class ETAService {
  /**
   * Compute ETA using Google Maps live traffic when possible.
   * Falls back to kinematic estimate (distance / current speed) on API failure.
   */
  async compute(
    currentPosition: LatLng,
    destination: LatLng,
    currentSpeedKmh: number
  ): Promise<ETAResult> {
    try {
      const mapsResult = await googleMapsService.computeETA(currentPosition, destination);

      if (mapsResult.etaSeconds > 0) {
        return {
          etaSeconds: mapsResult.etaSeconds,
          distanceMeters: mapsResult.distanceMeters,
          congestionScore: mapsResult.congestionScore,
          isTrafficBased: true,
          computedAt: new Date(),
        };
      }
    } catch (err) {
      logger.warn('Maps ETA failed, falling back to kinematic estimate:', err);
    }

    // Kinematic fallback
    const distanceMeters = haversineDistance(currentPosition, destination);
    const eta = currentSpeedKmh > 0 ? etaSeconds(distanceMeters, currentSpeedKmh) : 0;

    return {
      etaSeconds: eta,
      distanceMeters,
      congestionScore: 0,
      isTrafficBased: false,
      computedAt: new Date(),
    };
  }

  /**
   * Estimate arrival time at a specific junction given current position and speed.
   */
  estimateJunctionETA(
    currentPosition: LatLng,
    junctionPosition: LatLng,
    speedKmh: number
  ): number {
    const dist = haversineDistance(currentPosition, junctionPosition);
    return speedKmh > 0 ? etaSeconds(dist, speedKmh) : 999;
  }

  /**
   * Determine if ETA is worsening significantly compared to last computed value.
   */
  isETADegrading(
    previousEtaSeconds: number,
    currentEtaSeconds: number,
    thresholdPercent = 20
  ): boolean {
    if (previousEtaSeconds <= 0) return false;
    const degradation = ((currentEtaSeconds - previousEtaSeconds) / previousEtaSeconds) * 100;
    return degradation >= thresholdPercent;
  }
}

export const etaService = new ETAService();
