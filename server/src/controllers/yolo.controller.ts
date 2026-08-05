import { Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import axios from 'axios';
import { MediaUpload, YOLODetection } from '../models/OperationalModels';
import { cloudStorage } from '../services/cloudStorageService';
import { auditService } from '../services/auditService';
import { AppError, sendSuccess, asyncHandler } from '../middleware/errorHandler';
import { emitYoloDetection } from '../sockets/socket.server';
import { config } from '../config/env';
import { logger } from '../config/logger';
import { v4 as uuidv4 } from 'uuid';

// Multer — memory storage with size + MIME validation
export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.UPLOAD_MAX_SIZE_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/jpeg', 'image/png', 'image/webp', 'image/tiff',
      'video/mp4', 'video/webm', 'video/avi', 'video/x-matroska',
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

/**
 * POST /api/yolo/upload
 * Upload an image or video, save to cloud, trigger YOLO inference.
 */
export const uploadForDetection = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) throw new AppError('No file provided', 400, 'NO_FILE');

  const {
    vehicleId,
    source = 'upload',
  } = req.body as { vehicleId?: string; source?: string };

  const operatorId = req.user!.sub;
  const isVideo = req.file.mimetype.startsWith('video/');
  const mediaType = isVideo ? 'video' : 'image';

  // Upload to cloud storage
  const uploadResult = await cloudStorage.upload(
    req.file.buffer,
    req.file.originalname,
    req.file.mimetype,
    'media/uploads'
  );

  // Persist media record
  const media = await MediaUpload.create({
    uploadedById: new mongoose.Types.ObjectId(operatorId),
    vehicleId: vehicleId ? new mongoose.Types.ObjectId(vehicleId) : undefined,
    originalFilename: req.file.originalname,
    mimeType: req.file.mimetype,
    sizeBytes: req.file.size,
    mediaType,
    storageKey: uploadResult.storageKey,
    storageUrl: uploadResult.storageUrl,
    publicUrl: uploadResult.publicUrl,
    source: source as 'upload' | 'live_feed' | 'simulation',
    processingStatus: 'pending',
  });

  await auditService.logUpload(operatorId, media._id.toString(), req.file.originalname, mediaType);

  // Trigger YOLO inference asynchronously
  if (config.YOLO_ENABLED) {
    triggerYOLOInference(media._id.toString(), uploadResult.publicUrl, mediaType, vehicleId).catch(
      err => logger.error('YOLO inference error:', err)
    );
  }

  sendSuccess(
    res,
    {
      mediaId: media._id,
      processingStatus: media.processingStatus,
      publicUrl: uploadResult.publicUrl,
    },
    202
  );
});

/**
 * POST /api/yolo/live/start
 * Start a live detection session (returns a session ID for frame submission).
 */
export const startLiveFeed = asyncHandler(async (req: Request, res: Response) => {
  const { vehicleId } = req.body as { vehicleId?: string };
  const sessionId = uuidv4();

  logger.info(`YOLO live session started: ${sessionId} (vehicle: ${vehicleId ?? 'none'})`);
  sendSuccess(res, { sessionId, started: true, vehicleId });
});

/**
 * POST /api/yolo/live/frame
 * Submit a single frame from a live feed for detection.
 */
export const submitLiveFrame = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) throw new AppError('No frame provided', 400);
  const { sessionId, vehicleId } = req.body as { sessionId: string; vehicleId?: string };

  const operatorId = req.user!.sub;

  // Upload frame to cloud
  const uploadResult = await cloudStorage.upload(
    req.file.buffer,
    `frame-${Date.now()}.jpg`,
    'image/jpeg',
    'media/uploads'
  );

  const media = await MediaUpload.create({
    uploadedById: new mongoose.Types.ObjectId(operatorId),
    vehicleId: vehicleId ? new mongoose.Types.ObjectId(vehicleId) : undefined,
    originalFilename: `live_frame_${sessionId}_${Date.now()}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: req.file.size,
    mediaType: 'live_frame',
    storageKey: uploadResult.storageKey,
    storageUrl: uploadResult.storageUrl,
    publicUrl: uploadResult.publicUrl,
    source: 'live_feed',
    liveSessionId: sessionId,
    processingStatus: 'pending',
  });

  if (config.YOLO_ENABLED) {
    triggerYOLOInference(media._id.toString(), uploadResult.publicUrl, 'image', vehicleId).catch(
      err => logger.warn('YOLO live frame error:', err)
    );
  }

  sendSuccess(res, { mediaId: media._id, sessionId, processed: config.YOLO_ENABLED });
});

/**
 * POST /api/yolo/live/stop
 */
export const stopLiveFeed = asyncHandler(async (req: Request, res: Response) => {
  const { sessionId } = req.body as { sessionId: string };

  const frameCount = await MediaUpload.countDocuments({ liveSessionId: sessionId });
  const detectionCount = await YOLODetection.countDocuments({ sessionId });

  logger.info(`YOLO live session stopped: ${sessionId} (${frameCount} frames, ${detectionCount} detections)`);
  sendSuccess(res, { sessionId, frameCount, detectionCount, stopped: true });
});

/**
 * GET /api/yolo/detections/:mediaId
 */
export const getDetectionsForMedia = asyncHandler(async (req: Request, res: Response) => {
  const { mediaId } = req.params;
  const detections = await YOLODetection.find({
    mediaId: new mongoose.Types.ObjectId(mediaId),
  }).lean();

  sendSuccess(res, { mediaId, detections, count: detections.length });
});

/**
 * POST /api/yolo/result
 * Receive detections from the Python YOLO service (webhook).
 */
export const receiveYoloResult = asyncHandler(async (req: Request, res: Response) => {
  const secret = config.YOLO_WEBHOOK_SECRET;
  if (secret) {
    const provided = req.header('x-yolo-webhook-secret') ?? '';
    if (provided !== secret) {
      throw new AppError('Unauthorized YOLO webhook', 401, 'YOLO_WEBHOOK_UNAUTHORIZED');
    }
  }

  const payload = req.body as {
    mediaId?: string;
    vehicleId?: string;
    sessionId?: string;
    modelVersion?: string;
    annotatedUrl?: string;
    detections?: Array<{
      label: string;
      confidence: number;
      bbox: { x: number; y: number; width: number; height: number };
      frameIndex?: number;
      timestampMs?: number;
    }>;
    source?: string;
    usedAsFallback?: boolean;
  };

  const detections = payload.detections ?? [];
  if (detections.length === 0) {
    throw new AppError('Detections array is required', 400, 'YOLO_NO_DETECTIONS');
  }

  const media = payload.mediaId ? await MediaUpload.findById(payload.mediaId) : null;
  const modelVersion = payload.modelVersion ?? 'unknown';
  const created: unknown[] = [];

  for (const det of detections) {
    const doc = await YOLODetection.create({
      mediaId: payload.mediaId ? new mongoose.Types.ObjectId(payload.mediaId) : undefined,
      vehicleId: payload.vehicleId ? new mongoose.Types.ObjectId(payload.vehicleId) : undefined,
      sessionId: payload.sessionId,
      detectedVehicleType: det.label,
      confidence: det.confidence,
      boundingBox: det.bbox,
      frameIndex: det.frameIndex,
      timestampMs: det.timestampMs,
      annotatedImageUrl: payload.annotatedUrl,
      rawLabel: det.label,
      modelVersion,
      usedAsFallback: payload.usedAsFallback ?? !payload.vehicleId,
      triggeredAction: det.label.toLowerCase().includes('ambulance') || det.label.toLowerCase().includes('fire') || det.label.toLowerCase().includes('police')
        ? 'emergency_vehicle_detected'
        : undefined,
    });
    created.push(doc.toObject());
  }

  if (media) {
    await MediaUpload.findByIdAndUpdate(media._id, {
      processingStatus: 'completed',
      processedAt: new Date(),
      detectionCount: detections.length,
      publicUrl: payload.annotatedUrl ?? media.publicUrl,
    });
  }

  for (const detection of created as Array<Record<string, unknown>>) {
    emitYoloDetection({
      ...detection,
      mediaId: payload.mediaId,
      vehicleId: payload.vehicleId,
      sessionId: payload.sessionId,
    });
  }

  sendSuccess(res, {
    accepted: true,
    mediaId: payload.mediaId,
    detections: created,
    count: created.length,
  }, 201);
});

// ── Internal: call Python YOLO sidecar ────────────────────────────────────

async function triggerYOLOInference(
  mediaId: string,
  imageUrl: string,
  mediaType: string,
  vehicleId?: string
): Promise<void> {
  await MediaUpload.findByIdAndUpdate(mediaId, { processingStatus: 'processing' });

  try {
    const response = await axios.post<{
      detections: Array<{
        label: string;
        confidence: number;
        bbox: { x: number; y: number; width: number; height: number };
        frame_index?: number;
      }>;
      annotated_url?: string;
      model_version: string;
    }>(
      `${config.YOLO_SIDECAR_URL}/detect`,
      { image_url: imageUrl, media_type: mediaType, media_id: mediaId },
      { timeout: 60_000 }
    );

    const { detections, annotated_url, model_version } = response.data;

    // Filter by confidence threshold
    const qualified = detections.filter(d => d.confidence >= config.YOLO_CONFIDENCE_THRESHOLD);

    const created = await Promise.all(
      qualified.map(d =>
        YOLODetection.create({
          mediaId: new mongoose.Types.ObjectId(mediaId),
          vehicleId: vehicleId ? new mongoose.Types.ObjectId(vehicleId) : undefined,
          detectedVehicleType: d.label,
          confidence: d.confidence,
          boundingBox: d.bbox,
          frameIndex: d.frame_index,
          annotatedImageUrl: annotated_url,
          rawLabel: d.label,
          modelVersion: model_version,
          usedAsFallback: !vehicleId,
        })
      )
    );

    for (const doc of created) {
      emitYoloDetection({
        id: doc._id.toString(),
        mediaId,
        vehicleId,
        detectedVehicleType: doc.detectedVehicleType,
        confidence: doc.confidence,
        boundingBox: doc.boundingBox,
        annotatedImageUrl: doc.annotatedImageUrl,
        modelVersion: doc.modelVersion,
        frameIndex: doc.frameIndex,
        createdAt: doc.createdAt,
        usedAsFallback: doc.usedAsFallback,
      });
    }

    await MediaUpload.findByIdAndUpdate(mediaId, {
      processingStatus: 'completed',
      processedAt: new Date(),
      detectionCount: qualified.length,
      publicUrl: annotated_url ?? undefined,
    });

    logger.info(`YOLO processed ${mediaId}: ${qualified.length} detections`);
  } catch (err) {
    logger.error(`YOLO inference failed for ${mediaId}:`, err);
    await MediaUpload.findByIdAndUpdate(mediaId, {
      processingStatus: 'failed',
      processingError: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}
