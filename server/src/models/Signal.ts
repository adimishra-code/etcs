import mongoose, { Document, Schema } from 'mongoose';
import { SignalState } from '../types/enums';

export interface ISignalPhase {
  state: SignalState;
  durationSeconds: number;
}

export interface ISignal extends Document {
  _id: mongoose.Types.ObjectId;
  junctionId: string;
  name: string;
  lat: number;
  lng: number;

  // Current state
  currentState: SignalState;
  stateChangedAt: Date;
  stateExpiresAt?: Date;
  controlledByCorridorId?: mongoose.Types.ObjectId;
  isUnderManualOverride: boolean;
  overrideOperatorId?: mongoose.Types.ObjectId;

  // Normal cycle
  normalPhases: ISignalPhase[];
  cycleOffsetSeconds: number;

  // Emergency config
  emergencyGreenDurationSeconds: number;
  clearanceTimeSeconds: number;

  // Physical metadata
  approachDirections: string[];    // ['north', 'south', 'east', 'west']
  laneCount: number;
  hasRightTurnSignal: boolean;
  hasPedestrianPhase: boolean;

  // Operational status
  isOnline: boolean;
  lastHeartbeatAt?: Date;
  firmwareVersion?: string;
  hardwareId?: string;

  createdAt: Date;
  updatedAt: Date;
}

const SignalPhaseSchema = new Schema<ISignalPhase>(
  {
    state: { type: String, enum: Object.values(SignalState), required: true },
    durationSeconds: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const SignalSchema = new Schema<ISignal>(
  {
    junctionId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },

    // Current state
    currentState: {
      type: String,
      enum: Object.values(SignalState),
      default: SignalState.RED,
    },
    stateChangedAt: { type: Date, default: Date.now },
    stateExpiresAt: { type: Date },
    controlledByCorridorId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },
    isUnderManualOverride: { type: Boolean, default: false },
    overrideOperatorId: { type: Schema.Types.ObjectId, ref: 'User' },

    // Normal cycle
    normalPhases: { type: [SignalPhaseSchema], default: [] },
    cycleOffsetSeconds: { type: Number, default: 0 },

    // Emergency config
    emergencyGreenDurationSeconds: { type: Number, default: 30 },
    clearanceTimeSeconds: { type: Number, default: 5 },

    // Physical metadata
    approachDirections: { type: [String], default: [] },
    laneCount: { type: Number, default: 2 },
    hasRightTurnSignal: { type: Boolean, default: false },
    hasPedestrianPhase: { type: Boolean, default: false },

    // Operational
    isOnline: { type: Boolean, default: true },
    lastHeartbeatAt: { type: Date },
    firmwareVersion: { type: String },
    hardwareId: { type: String },
  },
  { timestamps: true }
);

SignalSchema.index({ junctionId: 1 });
SignalSchema.index({ lat: 1, lng: 1 });
SignalSchema.index({ currentState: 1 });
SignalSchema.index({ controlledByCorridorId: 1 });
SignalSchema.index({ isUnderManualOverride: 1 });
SignalSchema.index({ isOnline: 1 });

export const Signal = mongoose.model<ISignal>('Signal', SignalSchema);
