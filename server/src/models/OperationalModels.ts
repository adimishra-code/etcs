import mongoose, { Document, Schema } from 'mongoose';
import { AlertType, AlertSeverity, OverrideAction, UserRole } from '../types/enums';

// ─── Alert ──────────────────────────────────────────────────────────────────

export interface IAlert extends Document {
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  message: string;
  relatedVehicleId?: mongoose.Types.ObjectId;
  relatedCorridorId?: mongoose.Types.ObjectId;
  relatedSignalId?: mongoose.Types.ObjectId;
  sourceModule: string;
  isAcknowledged: boolean;
  acknowledgedByOperatorId?: mongoose.Types.ObjectId;
  acknowledgedAt?: Date;
  resolvedAt?: Date;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const AlertSchema = new Schema<IAlert>(
  {
    type: { type: String, enum: Object.values(AlertType), required: true },
    severity: { type: String, enum: Object.values(AlertSeverity), required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    relatedVehicleId: { type: Schema.Types.ObjectId, ref: 'EmergencyVehicle' },
    relatedCorridorId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },
    relatedSignalId: { type: Schema.Types.ObjectId, ref: 'Signal' },
    sourceModule: { type: String, required: true },
    isAcknowledged: { type: Boolean, default: false },
    acknowledgedByOperatorId: { type: Schema.Types.ObjectId, ref: 'User' },
    acknowledgedAt: { type: Date },
    resolvedAt: { type: Date },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

AlertSchema.index({ isAcknowledged: 1, createdAt: -1 });
AlertSchema.index({ severity: 1 });
AlertSchema.index({ relatedVehicleId: 1 });
AlertSchema.index({ type: 1 });

export const Alert = mongoose.model<IAlert>('Alert', AlertSchema);

// ─── ManualOverride ─────────────────────────────────────────────────────────

export interface IManualOverride extends Document {
  operatorId: mongoose.Types.ObjectId;
  operatorRole: UserRole;
  signalId?: mongoose.Types.ObjectId;
  corridorSessionId?: mongoose.Types.ObjectId;
  vehicleId?: mongoose.Types.ObjectId;

  action: OverrideAction;
  reason: string;
  previousState: Record<string, unknown>;

  startedAt: Date;
  scheduledRevertAt?: Date;
  revertedAt?: Date;
  revertedByOperatorId?: mongoose.Types.ObjectId;
  isActive: boolean;

  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const ManualOverrideSchema = new Schema<IManualOverride>(
  {
    operatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    operatorRole: { type: String, enum: Object.values(UserRole), required: true },
    signalId: { type: Schema.Types.ObjectId, ref: 'Signal' },
    corridorSessionId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'EmergencyVehicle' },

    action: { type: String, enum: Object.values(OverrideAction), required: true },
    reason: { type: String, required: true, trim: true },
    previousState: { type: Schema.Types.Mixed, required: true },

    startedAt: { type: Date, required: true, default: Date.now },
    scheduledRevertAt: { type: Date },
    revertedAt: { type: Date },
    revertedByOperatorId: { type: Schema.Types.ObjectId, ref: 'User' },
    isActive: { type: Boolean, default: true },

    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

ManualOverrideSchema.index({ operatorId: 1 });
ManualOverrideSchema.index({ signalId: 1, isActive: 1 });
ManualOverrideSchema.index({ isActive: 1 });
ManualOverrideSchema.index({ createdAt: -1 });

export const ManualOverride = mongoose.model<IManualOverride>('ManualOverride', ManualOverrideSchema);

// ─── AuditLog ───────────────────────────────────────────────────────────────

export interface IAuditLog extends Document {
  actorId?: mongoose.Types.ObjectId;
  actorRole?: UserRole;
  actorType: 'user' | 'system' | 'vehicle';

  action: string;
  entityType: string;
  entityId?: string;

  sourceModule: string;
  sourceIp?: string;

  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata: Record<string, unknown>;

  severity: 'low' | 'medium' | 'high' | 'critical';
  success: boolean;
  errorMessage?: string;

  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: { type: String, enum: Object.values(UserRole) },
    actorType: { type: String, enum: ['user', 'system', 'vehicle'], required: true },

    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String },

    sourceModule: { type: String, required: true },
    sourceIp: { type: String },

    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    metadata: { type: Schema.Types.Mixed, default: {} },

    severity: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'low',
    },
    success: { type: Boolean, required: true, default: true },
    errorMessage: { type: String },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Immutable — no updates allowed
AuditLogSchema.pre('findOneAndUpdate', function () {
  throw new Error('AuditLog is immutable — updates are not permitted');
});

AuditLogSchema.index({ actorId: 1, createdAt: -1 });
AuditLogSchema.index({ entityType: 1, entityId: 1 });
AuditLogSchema.index({ action: 1 });
AuditLogSchema.index({ createdAt: -1 });
AuditLogSchema.index({ severity: 1 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);

// ─── YOLODetection ──────────────────────────────────────────────────────────

export interface IBoundingBox {
  x: number; y: number; width: number; height: number;
}

export interface IYOLODetection extends Document {
  mediaId: mongoose.Types.ObjectId;
  vehicleId?: mongoose.Types.ObjectId;
  sessionId?: string;

  detectedVehicleType: string;
  confidence: number;
  boundingBox: IBoundingBox;
  frameIndex?: number;
  timestampMs?: number;

  annotatedImageUrl?: string;
  rawLabel: string;
  modelVersion: string;

  usedAsFallback: boolean;
  triggeredAction?: string;

  createdAt: Date;
  updatedAt: Date;
}

const YOLODetectionSchema = new Schema<IYOLODetection>(
  {
    mediaId: { type: Schema.Types.ObjectId, ref: 'MediaUpload', required: true },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'EmergencyVehicle' },
    sessionId: { type: String },

    detectedVehicleType: { type: String, required: true },
    confidence: { type: Number, required: true, min: 0, max: 1 },
    boundingBox: {
      x: { type: Number, required: true },
      y: { type: Number, required: true },
      width: { type: Number, required: true },
      height: { type: Number, required: true },
    },
    frameIndex: { type: Number },
    timestampMs: { type: Number },

    annotatedImageUrl: { type: String },
    rawLabel: { type: String, required: true },
    modelVersion: { type: String, required: true },

    usedAsFallback: { type: Boolean, default: false },
    triggeredAction: { type: String },
  },
  { timestamps: true }
);

YOLODetectionSchema.index({ mediaId: 1 });
YOLODetectionSchema.index({ vehicleId: 1 });
YOLODetectionSchema.index({ detectedVehicleType: 1 });
YOLODetectionSchema.index({ createdAt: -1 });

export const YOLODetection = mongoose.model<IYOLODetection>('YOLODetection', YOLODetectionSchema);

// ─── MediaUpload ─────────────────────────────────────────────────────────────

export interface IMediaUpload extends Document {
  uploadedById: mongoose.Types.ObjectId;
  vehicleId?: mongoose.Types.ObjectId;

  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  mediaType: 'image' | 'video' | 'live_frame';

  storageKey: string;
  storageUrl: string;
  publicUrl?: string;

  source: 'upload' | 'live_feed' | 'simulation';
  liveSessionId?: string;

  processingStatus: 'pending' | 'processing' | 'completed' | 'failed';
  processingError?: string;
  processedAt?: Date;

  detectionCount: number;

  createdAt: Date;
  updatedAt: Date;
}

const MediaUploadSchema = new Schema<IMediaUpload>(
  {
    uploadedById: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    vehicleId: { type: Schema.Types.ObjectId, ref: 'EmergencyVehicle' },

    originalFilename: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    mediaType: { type: String, enum: ['image', 'video', 'live_frame'], required: true },

    storageKey: { type: String, required: true },
    storageUrl: { type: String, required: true },
    publicUrl: { type: String },

    source: { type: String, enum: ['upload', 'live_feed', 'simulation'], required: true },
    liveSessionId: { type: String },

    processingStatus: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
    },
    processingError: { type: String },
    processedAt: { type: Date },
    detectionCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

MediaUploadSchema.index({ uploadedById: 1 });
MediaUploadSchema.index({ vehicleId: 1 });
MediaUploadSchema.index({ processingStatus: 1 });
MediaUploadSchema.index({ createdAt: -1 });

export const MediaUpload = mongoose.model<IMediaUpload>('MediaUpload', MediaUploadSchema);

// ─── SystemHealth ────────────────────────────────────────────────────────────

export interface ISystemHealth extends Document {
  component: string;
  status: 'healthy' | 'degraded' | 'down';
  message?: string;
  latencyMs?: number;
  metadata: Record<string, unknown>;
  checkedAt: Date;
  createdAt: Date;
}

const SystemHealthSchema = new Schema<ISystemHealth>(
  {
    component: { type: String, required: true },
    status: { type: String, enum: ['healthy', 'degraded', 'down'], required: true },
    message: { type: String },
    latencyMs: { type: Number },
    metadata: { type: Schema.Types.Mixed, default: {} },
    checkedAt: { type: Date, required: true, default: Date.now },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    expireAfterSeconds: 86400,
  }
);

SystemHealthSchema.index({ component: 1, checkedAt: -1 });
SystemHealthSchema.index({ status: 1 });

export const SystemHealth = mongoose.model<ISystemHealth>('SystemHealth', SystemHealthSchema);
