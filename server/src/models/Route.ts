import mongoose, { Document, Schema } from 'mongoose';
import { RouteStatus } from '../types/enums';

export interface IRouteSegment {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  distanceMeters: number;
  durationSeconds: number;
  congestionLevel: 'free' | 'light' | 'moderate' | 'heavy' | 'blocked';
  signalId?: string;
}

export interface IRoute extends Document {
  _id: mongoose.Types.ObjectId;
  vehicleId: mongoose.Types.ObjectId;
  corridorSessionId?: mongoose.Types.ObjectId;

  // Route geometry
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  destinationName: string;
  encodedPolyline: string;    // Google Maps encoded polyline
  overviewPolyline: string;

  // Segments and junctions
  segments: IRouteSegment[];
  junctionIds: string[];      // Ordered list of signal junction IDs on this route
  totalDistanceMeters: number;
  totalDurationSeconds: number;

  // Traffic and scoring
  congestionScore: number;    // 0.0–1.0 (higher = worse)
  confidence: number;
  routeScore: number;         // Higher is better
  alternativeScore?: number;

  // Timing
  etaSeconds: number;
  etaUpdatedAt: Date;
  validUntil: Date;

  // Status
  status: RouteStatus;
  isAlternate: boolean;
  parentRouteId?: mongoose.Types.ObjectId;
  rerouteReason?: string;

  // Google Maps response metadata
  googleRouteId?: string;
  warnings: string[];
  copyrights?: string;

  createdAt: Date;
  updatedAt: Date;
}

const RouteSegmentSchema = new Schema<IRouteSegment>(
  {
    from: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    to: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    distanceMeters: { type: Number, required: true },
    durationSeconds: { type: Number, required: true },
    congestionLevel: {
      type: String,
      enum: ['free', 'light', 'moderate', 'heavy', 'blocked'],
      default: 'free',
    },
    signalId: { type: String },
  },
  { _id: false }
);

const RouteSchema = new Schema<IRoute>(
  {
    vehicleId: {
      type: Schema.Types.ObjectId,
      ref: 'EmergencyVehicle',
      required: true,
    },
    corridorSessionId: { type: Schema.Types.ObjectId, ref: 'CorridorSession' },

    // Geometry
    originLat: { type: Number, required: true },
    originLng: { type: Number, required: true },
    destinationLat: { type: Number, required: true },
    destinationLng: { type: Number, required: true },
    destinationName: { type: String, required: true, trim: true },
    encodedPolyline: { type: String, required: true },
    overviewPolyline: { type: String, default: '' },

    segments: { type: [RouteSegmentSchema], default: [] },
    junctionIds: { type: [String], default: [] },
    totalDistanceMeters: { type: Number, default: 0 },
    totalDurationSeconds: { type: Number, default: 0 },

    // Scoring
    congestionScore: { type: Number, min: 0, max: 1, default: 0 },
    confidence: { type: Number, min: 0, max: 1, default: 1 },
    routeScore: { type: Number, default: 0 },
    alternativeScore: { type: Number },

    // Timing
    etaSeconds: { type: Number, default: 0 },
    etaUpdatedAt: { type: Date, default: Date.now },
    validUntil: { type: Date, required: true },

    // Status
    status: {
      type: String,
      enum: Object.values(RouteStatus),
      default: RouteStatus.PLANNED,
    },
    isAlternate: { type: Boolean, default: false },
    parentRouteId: { type: Schema.Types.ObjectId, ref: 'Route' },
    rerouteReason: { type: String },

    // Google
    googleRouteId: { type: String },
    warnings: { type: [String], default: [] },
    copyrights: { type: String },
  },
  { timestamps: true }
);

RouteSchema.index({ vehicleId: 1, status: 1 });
RouteSchema.index({ vehicleId: 1, createdAt: -1 });
RouteSchema.index({ corridorSessionId: 1 });
RouteSchema.index({ status: 1 });
RouteSchema.index({ validUntil: 1 });

export const Route = mongoose.model<IRoute>('Route', RouteSchema);
