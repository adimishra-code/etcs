import mongoose, { Document, Schema } from 'mongoose';
import { CorridorStatus, VehicleType } from '../types/enums';

export interface ICorridorSignalPlan {
  signalId: mongoose.Types.ObjectId;
  junctionId: string;
  plannedGreenAt: Date;
  actualGreenAt?: Date;
  durationSeconds: number;
  sequenceIndex: number;
  distanceFromVehicleMeters: number;
  status: 'pending' | 'active' | 'completed' | 'skipped';
}

export interface ICorridorSession extends Document {
  _id: mongoose.Types.ObjectId;
  vehicleId: mongoose.Types.ObjectId;
  vehicleType: VehicleType;
  routeId: mongoose.Types.ObjectId;
  priority: number;

  // State
  status: CorridorStatus;
  activatedAt?: Date;
  deactivatedAt?: Date;
  deactivationReason?: string;

  // Signal plan (ordered list of signals to control)
  signalPlan: ICorridorSignalPlan[];
  currentSignalIndex: number;
  lookaheadCount: number;       // How many signals ahead we manage

  // Progress
  distanceTravelledMeters: number;
  etaSeconds: number;
  etaUpdatedAt: Date;

  // Operational context
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  destinationName: string;

  // Conflict tracking
  conflictingSessionIds: mongoose.Types.ObjectId[];
  operatorApprovalRequired: boolean;
  approvedByOperatorId?: mongoose.Types.ObjectId;
  approvedAt?: Date;

  isSimulated: boolean;

  createdAt: Date;
  updatedAt: Date;
}

const CorridorSignalPlanSchema = new Schema<ICorridorSignalPlan>(
  {
    signalId: { type: Schema.Types.ObjectId, ref: 'Signal', required: true },
    junctionId: { type: String, required: true },
    plannedGreenAt: { type: Date, required: true },
    actualGreenAt: { type: Date },
    durationSeconds: { type: Number, required: true },
    sequenceIndex: { type: Number, required: true },
    distanceFromVehicleMeters: { type: Number, required: true },
    status: {
      type: String,
      enum: ['pending', 'active', 'completed', 'skipped'],
      default: 'pending',
    },
  },
  { _id: false }
);

const CorridorSessionSchema = new Schema<ICorridorSession>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: 'EmergencyVehicle',
      required: true,
    },
    vehicleType: {
      type: String,
      enum: Object.values(VehicleType),
      required: true,
    },
    routeId: { type: Schema.Types.ObjectId, ref: 'Route', required: true },
    priority: { type: Number, required: true },

    status: {
      type: String,
      enum: Object.values(CorridorStatus),
      default: CorridorStatus.PENDING,
    },
    activatedAt: { type: Date },
    deactivatedAt: { type: Date },
    deactivationReason: { type: String },

    signalPlan: { type: [CorridorSignalPlanSchema], default: [] },
    currentSignalIndex: { type: Number, default: 0 },
    lookaheadCount: { type: Number, default: 5 },

    distanceTravelledMeters: { type: Number, default: 0 },
    etaSeconds: { type: Number, default: 0 },
    etaUpdatedAt: { type: Date, default: Date.now },

    originLat: { type: Number, required: true },
    originLng: { type: Number, required: true },
    destinationLat: { type: Number, required: true },
    destinationLng: { type: Number, required: true },
    destinationName: { type: String, required: true },

    conflictingSessionIds: [{ type: Schema.Types.ObjectId, ref: 'CorridorSession' }],
    operatorApprovalRequired: { type: Boolean, default: false },
    approvedByOperatorId: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },

    isSimulated: { type: Boolean, default: false },
  },
  { timestamps: true }
);

CorridorSessionSchema.index({ vehicleId: 1, status: 1 });
CorridorSessionSchema.index({ status: 1 });
CorridorSessionSchema.index({ priority: 1 });
CorridorSessionSchema.index({ createdAt: -1 });
CorridorSessionSchema.index({ 'signalPlan.signalId': 1 });

export const CorridorSession = mongoose.model<ICorridorSession>(
  'CorridorSession',
  CorridorSessionSchema
);
