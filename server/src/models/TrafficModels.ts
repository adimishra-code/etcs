import mongoose, { Document, Schema } from 'mongoose';
import { RerouteTrigger, VehicleType } from '../types/enums';

// ─── TrafficSnapshot ────────────────────────────────────────────────────────

export interface ITrafficSnapshot extends Document {
  junctionId: string;
  segmentId?: string;
  lat: number;
  lng: number;

  congestionLevel: 'free' | 'light' | 'moderate' | 'heavy' | 'blocked';
  congestionScore: number;       // 0.0–1.0
  estimatedDelaySeconds: number;
  averageSpeedKmh: number;
  signalQueueLength: number;     // Number of vehicles queued
  occupancyPercent: number;      // Road occupancy

  source: 'google_maps' | 'internal_model' | 'manual';
  validUntilMs: number;

  createdAt: Date;
  updatedAt: Date;
}

const TrafficSnapshotSchema = new Schema<ITrafficSnapshot>(
  {
    junctionId: { type: String, required: true, index: true },
    segmentId: { type: String },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },

    congestionLevel: {
      type: String,
      enum: ['free', 'light', 'moderate', 'heavy', 'blocked'],
      required: true,
    },
    congestionScore: { type: Number, min: 0, max: 1, default: 0 },
    estimatedDelaySeconds: { type: Number, default: 0 },
    averageSpeedKmh: { type: Number, default: 50 },
    signalQueueLength: { type: Number, default: 0 },
    occupancyPercent: { type: Number, default: 0, min: 0, max: 100 },

    source: {
      type: String,
      enum: ['google_maps', 'internal_model', 'manual'],
      default: 'google_maps',
    },
    validUntilMs: { type: Number, required: true },
  },
  { timestamps: true }
);

TrafficSnapshotSchema.index({ junctionId: 1, createdAt: -1 });
TrafficSnapshotSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3600 });

export const TrafficSnapshot = mongoose.model<ITrafficSnapshot>(
  'TrafficSnapshot',
  TrafficSnapshotSchema
);

// ─── RoutePrediction ────────────────────────────────────────────────────────

export interface IPredictedJunction {
  junctionId: string;
  signalId?: string;
  lat: number;
  lng: number;
  etaSeconds: number;
  estimatedDelaySeconds: number;
  congestionScore: number;
  recommendedAction: 'pre_green' | 'hold' | 'skip';
}

export interface IRoutePrediction extends Document {
  vehicleId: mongoose.Types.ObjectId;
  vehicleType: VehicleType;
  routeId: mongoose.Types.ObjectId;
  corridorSessionId?: mongoose.Types.ObjectId;

  currentLat: number;
  currentLng: number;
  currentSpeedKmh: number;

  predictedJunctions: IPredictedJunction[];
  overallEtaSeconds: number;
  congestionScore: number;
  rerouteRecommended: boolean;
  rerouteReason?: string;
  alternateEtaGainSeconds?: number;

  confidence: number;
  validUntil: Date;

  createdAt: Date;
  updatedAt: Date;
}

const PredictedJunctionSchema = new Schema<IPredictedJunction>(
  {
    junctionId: { type: String, required: true },
    signalId: { type: String },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    etaSeconds: { type: Number, required: true },
    estimatedDelaySeconds: { type: Number, default: 0 },
    congestionScore: { type: Number, default: 0 },
    recommendedAction: {
      type: String,
      enum: ['pre_green', 'hold', 'skip'],
      default: 'pre_green',
    },
  },
  { _id: false }
);

const RoutePredictionSchema = new Schema<IRoutePrediction>(
  {
    vehicleId: { type: Schema.Types.ObjectId, ref: 'EmergencyVehicle', required: true },
    vehicleType: { type: String, enum: Object.values(VehicleType), required: true },
    routeId: { type: Schema.Types.ObjectId, ref: 'Route', required: true },
    corridorSessionId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },

    currentLat: { type: Number, required: true },
    currentLng: { type: Number, required: true },
    currentSpeedKmh: { type: Number, required: true },

    predictedJunctions: { type: [PredictedJunctionSchema], default: [] },
    overallEtaSeconds: { type: Number, default: 0 },
    congestionScore: { type: Number, default: 0, min: 0, max: 1 },
    rerouteRecommended: { type: Boolean, default: false },
    rerouteReason: { type: String },
    alternateEtaGainSeconds: { type: Number },

    confidence: { type: Number, min: 0, max: 1, default: 1 },
    validUntil: { type: Date, required: true },
  },
  { timestamps: true }
);

RoutePredictionSchema.index({ vehicleId: 1, createdAt: -1 });
RoutePredictionSchema.index({ validUntil: 1 }, { expireAfterSeconds: 0 });

export const RoutePrediction = mongoose.model<IRoutePrediction>(
  'RoutePrediction',
  RoutePredictionSchema
);

// ─── RerouteDecision ────────────────────────────────────────────────────────

export interface IRerouteDecision extends Document {
  vehicleId: mongoose.Types.ObjectId;
  corridorSessionId?: mongoose.Types.ObjectId;

  oldRouteId: mongoose.Types.ObjectId;
  newRouteId?: mongoose.Types.ObjectId;

  trigger: RerouteTrigger;
  reason: string;
  etaImprovementSeconds: number;   // Positive = new route is faster
  congestionDelta: number;          // Negative = new route has less congestion

  approvedBy: 'system' | 'operator';
  approvedByOperatorId?: mongoose.Types.ObjectId;

  status: 'pending' | 'approved' | 'rejected' | 'applied' | 'failed';
  appliedAt?: Date;
  failureReason?: string;

  metadata: Record<string, unknown>;

  createdAt: Date;
  updatedAt: Date;
}

const RerouteDecisionSchema = new Schema<IRerouteDecision>(
  {
    vehicleId: { type: Schema.Types.ObjectId, ref: 'EmergencyVehicle', required: true },
    corridorSessionId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },

    oldRouteId: { type: Schema.Types.ObjectId, ref: 'Route', required: true },
    newRouteId: { type: Schema.Types.ObjectId, ref: 'Route' },

    trigger: { type: String, enum: Object.values(RerouteTrigger), required: true },
    reason: { type: String, required: true },
    etaImprovementSeconds: { type: Number, default: 0 },
    congestionDelta: { type: Number, default: 0 },

    approvedBy: { type: String, enum: ['system', 'operator'], required: true },
    approvedByOperatorId: { type: Schema.Types.ObjectId, ref: 'User' },

    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'applied', 'failed'],
      default: 'pending',
    },
    appliedAt: { type: Date },
    failureReason: { type: String },

    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

RerouteDecisionSchema.index({ vehicleId: 1, createdAt: -1 });
RerouteDecisionSchema.index({ status: 1 });
RerouteDecisionSchema.index({ corridorSessionId: 1 });

export const RerouteDecision = mongoose.model<IRerouteDecision>(
  'RerouteDecision',
  RerouteDecisionSchema
);
