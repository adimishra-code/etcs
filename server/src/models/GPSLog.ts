import mongoose, { Document, Schema } from 'mongoose';
import { VehicleType, GPSSource } from '../types/enums';

export interface IGPSLog extends Document {
  _id: mongoose.Types.ObjectId;
  vehicleId: mongoose.Types.ObjectId;
  vehicleType: VehicleType;

  // Coordinates
  lat: number;
  lng: number;
  snappedLat?: number;    // Road-snapped coordinate
  snappedLng?: number;
  altitude?: number;
  accuracy?: number;

  // Movement
  speed: number;          // km/h
  heading: number;        // degrees
  accelerationMs2?: number;

  // Route context
  destination?: string;
  destinationLat?: number;
  destinationLng?: number;
  routeId?: mongoose.Types.ObjectId;
  corridorSessionId?: mongoose.Types.ObjectId;

  // Quality
  confidence: number;     // 0.0–1.0
  freshness: number;      // ms since last update (lower = fresher)
  routeDeviationScore: number;
  isSnapped: boolean;

  // Source
  source: GPSSource;
  isSimulated: boolean;
  deviceTimestamp: Date;  // Timestamp from the GPS device
  serverTimestamp: Date;  // When the server received it

  createdAt: Date;
  updatedAt: Date;
}

const GPSLogSchema = new Schema<IGPSLog>(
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

    // Coordinates
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    snappedLat: { type: Number, min: -90, max: 90 },
    snappedLng: { type: Number, min: -180, max: 180 },
    altitude: { type: Number },
    accuracy: { type: Number },

    // Movement
    speed: { type: Number, required: true, min: 0 },
    heading: { type: Number, required: true, min: 0, max: 360 },
    accelerationMs2: { type: Number },

    // Route context
    destination: { type: String },
    destinationLat: { type: Number },
    destinationLng: { type: Number },
    routeId: { type: Schema.Types.ObjectId, ref: 'Route' },
    corridorSessionId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },

    // Quality
    confidence: { type: Number, required: true, min: 0, max: 1 },
    freshness: { type: Number, required: true, default: 0 },
    routeDeviationScore: { type: Number, default: 0, min: 0, max: 1 },
    isSnapped: { type: Boolean, default: false },

    // Source
    source: {
      type: String,
      enum: Object.values(GPSSource),
      required: true,
      default: GPSSource.DEVICE,
    },
    isSimulated: { type: Boolean, default: false },
    deviceTimestamp: { type: Date, required: true },
    serverTimestamp: { type: Date, required: true, default: Date.now },
  },
  {
    timestamps: true,
    // Expire raw GPS logs after 90 days
    expireAfterSeconds: 7776000,
  }
);

// Core compound index for vehicle history queries
GPSLogSchema.index({ vehicleId: 1, serverTimestamp: -1 });
GPSLogSchema.index({ vehicleId: 1, deviceTimestamp: -1 });
// 2dsphere for geo queries (find vehicles near a point)
GPSLogSchema.index({ lat: 1, lng: 1 });
GPSLogSchema.index({ source: 1 });
GPSLogSchema.index({ isSimulated: 1 });
GPSLogSchema.index({ corridorSessionId: 1 });
// TTL index on serverTimestamp for automatic expiry
GPSLogSchema.index({ serverTimestamp: 1 }, { expireAfterSeconds: 7776000 });

export const GPSLog = mongoose.model<IGPSLog>('GPSLog', GPSLogSchema);
