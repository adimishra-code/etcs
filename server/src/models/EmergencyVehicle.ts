import mongoose, { Document, Schema } from 'mongoose';
import { VehicleType, VehicleStatus, RouteStatus, VEHICLE_PRIORITY } from '../types/enums';

export interface ILivePosition {
  lat: number;
  lng: number;
  speed: number;        // km/h
  heading: number;      // degrees 0–360
  altitude?: number;    // metres
  accuracy?: number;    // metres
  updatedAt: Date;
}

export interface IEmergencyVehicle extends Document {
  _id: mongoose.Types.ObjectId;
  callSign: string;
  registration: string;
  vehicleType: VehicleType;
  priority: number;
  status: VehicleStatus;
  assignedOperator?: mongoose.Types.ObjectId;

  // Live operational state
  livePosition?: ILivePosition;
  destination?: string;
  destinationLat?: number;
  destinationLng?: number;
  currentRouteId?: mongoose.Types.ObjectId;
  activeCorridorId?: mongoose.Types.ObjectId;
  routeStatus: RouteStatus;

  // GPS freshness tracking
  lastGpsAt?: Date;
  gpsConfidence: number;        // 0.0–1.0
  gpsIsFresh: boolean;
  gpsSource?: string;

  // Movement analytics
  currentSpeed: number;         // km/h
  heading: number;              // degrees
  rerouteCount: number;
  routeDeviationScore: number;  // 0.0–1.0 (higher = more deviation)

  // Operational metadata
  deviceId?: string;
  firmwareVersion?: string;
  isSimulated: boolean;

  createdAt: Date;
  updatedAt: Date;
}

const LivePositionSchema = new Schema<ILivePosition>(
  {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    speed: { type: Number, required: true, min: 0, default: 0 },
    heading: { type: Number, required: true, min: 0, max: 360 },
    altitude: { type: Number },
    accuracy: { type: Number },
    updatedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const EmergencyVehicleSchema = new Schema<IEmergencyVehicle>(
  {
    callSign: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 20,
    },
    registration: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    vehicleType: {
      type: String,
      enum: Object.values(VehicleType),
      required: true,
    },
    priority: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(VehicleStatus),
      default: VehicleStatus.IDLE,
    },
    assignedOperator: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },

    // Live state
    livePosition: LivePositionSchema,
    destination: { type: String, trim: true, maxlength: 200 },
    destinationLat: { type: Number, min: -90, max: 90 },
    destinationLng: { type: Number, min: -180, max: 180 },
    currentRouteId: { type: Schema.Types.ObjectId, ref: 'Route' },
    activeCorridorId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },
    routeStatus: {
      type: String,
      enum: Object.values(RouteStatus),
      default: RouteStatus.PLANNED,
    },

    // GPS freshness
    lastGpsAt: { type: Date },
    gpsConfidence: { type: Number, min: 0, max: 1, default: 0 },
    gpsIsFresh: { type: Boolean, default: false },
    gpsSource: { type: String },

    // Movement
    currentSpeed: { type: Number, default: 0 },
    heading: { type: Number, default: 0 },
    rerouteCount: { type: Number, default: 0 },
    routeDeviationScore: { type: Number, default: 0, min: 0, max: 1 },

    // Metadata
    deviceId: { type: String },
    firmwareVersion: { type: String },
    isSimulated: { type: Boolean, default: false },
  },
  { timestamps: true }
);

EmergencyVehicleSchema.index({ callSign: 1 }, { unique: true });
EmergencyVehicleSchema.index({ vehicleType: 1 });
EmergencyVehicleSchema.index({ status: 1 });
EmergencyVehicleSchema.index({ priority: 1 });
EmergencyVehicleSchema.index({ 'livePosition.lat': 1, 'livePosition.lng': 1 });
EmergencyVehicleSchema.index({ lastGpsAt: 1 });
EmergencyVehicleSchema.index({ isSimulated: 1 });

EmergencyVehicleSchema.pre<IEmergencyVehicle>('save', function (next) {
  if (this.isModified('vehicleType')) {
    this.priority = VEHICLE_PRIORITY[this.vehicleType as VehicleType];
  }
  next();
});

export const EmergencyVehicle = mongoose.model<IEmergencyVehicle>(
  'EmergencyVehicle',
  EmergencyVehicleSchema
);
