import mongoose from 'mongoose';
import { AuditLog } from '../models/OperationalModels';
import { UserRole } from '../types/enums';
import { logger } from '../config/logger';

const toSafeObjectId = (value?: string | mongoose.Types.ObjectId): mongoose.Types.ObjectId | undefined => {
  if (!value) return undefined;
  const id = value.toString();
  return mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : undefined;
};

export interface AuditEntry {
  actorId?: mongoose.Types.ObjectId | string;
  actorRole?: UserRole;
  actorType: 'user' | 'system' | 'vehicle';
  action: string;
  entityType: string;
  entityId?: string;
  sourceModule: string;
  sourceIp?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  success?: boolean;
  errorMessage?: string;
}

class AuditService {
  async log(entry: AuditEntry): Promise<void> {
    try {
      await AuditLog.create({
        actorId: toSafeObjectId(entry.actorId),
        actorRole: entry.actorRole,
        actorType: entry.actorType,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        sourceModule: entry.sourceModule,
        sourceIp: entry.sourceIp,
        before: entry.before,
        after: entry.after,
        metadata: entry.metadata ?? {},
        severity: entry.severity ?? 'low',
        success: entry.success ?? true,
        errorMessage: entry.errorMessage,
      });
    } catch (err) {
      // Audit log failures must never crash the main flow — log and continue
      logger.error('Failed to write audit log:', { err, entry });
    }
  }

  async logGpsUpdate(
    vehicleId: string,
    lat: number,
    lng: number,
    source: string
  ): Promise<void> {
    await this.log({
      actorType: 'vehicle',
      action: 'gps.update',
      entityType: 'EmergencyVehicle',
      entityId: vehicleId,
      sourceModule: 'gps.service',
      metadata: { lat, lng, source },
      severity: 'low',
    });
  }

  async logCorridorActivation(
    sessionId: string,
    vehicleId: string,
    operatorId?: string
  ): Promise<void> {
    await this.log({
      actorId: toSafeObjectId(operatorId),
      actorType: operatorId ? 'user' : 'system',
      action: 'corridor.activate',
      entityType: 'CorridorSession',
      entityId: sessionId,
      sourceModule: 'corridor.service',
      metadata: { vehicleId },
      severity: 'high',
    });
  }

  async logCorridorDeactivation(
    sessionId: string,
    reason: string,
    operatorId?: string
  ): Promise<void> {
    await this.log({
      actorId: toSafeObjectId(operatorId),
      actorType: operatorId ? 'user' : 'system',
      action: 'corridor.deactivate',
      entityType: 'CorridorSession',
      entityId: sessionId,
      sourceModule: 'corridor.service',
      metadata: { reason },
      severity: 'high',
    });
  }

  async logSignalChange(
    signalId: string,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    sourceModule: string,
    actorId?: string
  ): Promise<void> {
    await this.log({
      actorId: toSafeObjectId(actorId),
      actorType: actorId ? 'user' : 'system',
      action: 'signal.state_change',
      entityType: 'Signal',
      entityId: signalId,
      sourceModule,
      before,
      after,
      severity: 'medium',
    });
  }

  async logRerouteDecision(
    vehicleId: string,
    oldRouteId: string,
    newRouteId: string,
    trigger: string,
    reason: string
  ): Promise<void> {
    await this.log({
      actorType: 'system',
      action: 'route.reroute',
      entityType: 'Route',
      entityId: newRouteId,
      sourceModule: 'decision.engine',
      metadata: { vehicleId, oldRouteId, trigger, reason },
      severity: 'high',
    });
  }

  async logManualOverride(
    operatorId: string,
    role: UserRole,
    action: string,
    entityType: string,
    entityId: string,
    reason: string,
    before: Record<string, unknown>
  ): Promise<void> {
    await this.log({
      actorId: toSafeObjectId(operatorId),
      actorRole: role,
      actorType: 'user',
      action: `manual_override.${action}`,
      entityType,
      entityId,
      sourceModule: 'override.service',
      before,
      metadata: { reason },
      severity: 'critical',
    });
  }

  async logUpload(
    userId: string,
    mediaId: string,
    filename: string,
    mediaType: string
  ): Promise<void> {
    await this.log({
      actorId: toSafeObjectId(userId),
      actorType: 'user',
      action: 'media.upload',
      entityType: 'MediaUpload',
      entityId: mediaId,
      sourceModule: 'media.service',
      metadata: { filename, mediaType },
      severity: 'low',
    });
  }

  async logAuthEvent(
    userId: string,
    action: 'login' | 'logout' | 'token_refresh' | 'failed_login',
    ip?: string,
    success = true,
    error?: string
  ): Promise<void> {
    await this.log({
      actorId: toSafeObjectId(userId),
      actorType: 'user',
      action: `auth.${action}`,
      entityType: 'User',
      entityId: userId,
      sourceModule: 'auth.controller',
      sourceIp: ip,
      severity: action === 'failed_login' ? 'medium' : 'low',
      success,
      errorMessage: error,
    });
  }
}

export const auditService = new AuditService();
