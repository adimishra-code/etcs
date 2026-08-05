import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config/env';
import { logger } from '../config/logger';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';

const s3 = new S3Client({
  region: config.CLOUD_STORAGE_REGION,
  credentials: {
    accessKeyId: config.CLOUD_ACCESS_KEY,
    secretAccessKey: config.CLOUD_SECRET_KEY,
  },
  ...(config.CLOUD_ENDPOINT_URL && { endpoint: config.CLOUD_ENDPOINT_URL }),
  forcePathStyle: !!config.CLOUD_ENDPOINT_URL, // Required for MinIO
});

export interface UploadResult {
  storageKey: string;
  storageUrl: string;
  publicUrl: string;
}

class CloudStorageService {
  private readonly bucket = config.CLOUD_STORAGE_BUCKET;

  /**
   * Upload a file buffer to cloud storage and return public + storage URLs.
   */
  async upload(
    buffer: Buffer,
    originalFilename: string,
    mimeType: string,
    folder: 'media/uploads' | 'media/yolo-output' | 'exports' | 'system'
  ): Promise<UploadResult> {
    const ext = path.extname(originalFilename) || '';
    const key = `${folder}/${this.datePath()}/${uuidv4()}${ext}`;

    await s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        ServerSideEncryption: 'AES256',
        Metadata: {
          originalFilename,
          uploadedAt: new Date().toISOString(),
        },
      })
    );

    const storageUrl = `s3://${this.bucket}/${key}`;
    const publicUrl = `${config.CLOUD_PUBLIC_BASE_URL}/${key}`;

    logger.debug(`Uploaded to cloud: ${key}`);
    return { storageKey: key, storageUrl, publicUrl };
  }

  /**
   * Generate a pre-signed URL for private read access (1 hour expiry).
   */
  async getSignedReadUrl(storageKey: string, expiresInSeconds = 3600): Promise<string> {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: storageKey });
    return getSignedUrl(s3, command, { expiresIn: expiresInSeconds });
  }

  /**
   * Delete a file from cloud storage.
   */
  async delete(storageKey: string): Promise<void> {
    await s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }));
    logger.debug(`Deleted from cloud: ${storageKey}`);
  }

  /**
   * Upload a JSON object as a cloud file (used for log exports, annotations).
   */
  async uploadJSON(
    data: Record<string, unknown>,
    filename: string,
    folder: 'exports' | 'system'
  ): Promise<UploadResult> {
    const buffer = Buffer.from(JSON.stringify(data, null, 2), 'utf-8');
    return this.upload(buffer, filename, 'application/json', folder);
  }

  private datePath(): string {
    const now = new Date();
    return `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getDate()).padStart(2, '0')}`;
  }
}

export const cloudStorage = new CloudStorageService();
