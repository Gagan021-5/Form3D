import { createReadStream } from 'fs';
import { Readable } from 'stream';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { config } from '../config/env.js';

let cachedClient: S3Client | null = null;

function getS3Client(): S3Client {
  if (!cachedClient) {
    cachedClient = new S3Client({
      region: config.objectStorage.region,
      ...(config.objectStorage.endpoint ? { endpoint: config.objectStorage.endpoint } : {}),
      credentials: {
        accessKeyId: config.objectStorage.accessKeyId,
        secretAccessKey: config.objectStorage.secretAccessKey,
      },
    });
  }
  return cachedClient;
}

export function isObjectStorageConfigured(): boolean {
  return config.objectStorage.isConfigured;
}

export function buildAssetObjectKey(
  productId: string,
  assetId: string,
  version: number,
  filename: string
): string {
  return `models/${productId}/${assetId}/v${version}/${filename}`;
}

export function getPublicObjectUrl(storageKey: string): string {
  if (config.objectStorage.cdnBaseUrl) {
    return `${config.objectStorage.cdnBaseUrl}/${storageKey}`;
  }
  if (config.objectStorage.endpoint) {
    const base = config.objectStorage.endpoint.replace(/\/+$/, '');
    return `${base}/${config.objectStorage.bucket}/${storageKey}`;
  }
  return `https://${config.objectStorage.bucket}.s3.${config.objectStorage.region}.amazonaws.com/${storageKey}`;
}

export async function uploadFileToObjectStorage(
  filePathOrBuffer: string | Buffer,
  storageKey: string,
  contentType: string
): Promise<{ storageKey: string; cdnUrl: string }> {
  const client = getS3Client();
  const body =
    typeof filePathOrBuffer === 'string'
      ? createReadStream(filePathOrBuffer)
      : filePathOrBuffer;

  await client.send(
    new PutObjectCommand({
      Bucket: config.objectStorage.bucket,
      Key: storageKey,
      Body: body,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return {
    storageKey,
    cdnUrl: getPublicObjectUrl(storageKey),
  };
}

export async function getObjectStorageStream(storageKey: string): Promise<{
  stream: Readable;
  contentLength?: number;
  contentType?: string;
}> {
  const client = getS3Client();
  const response = await client.send(
    new GetObjectCommand({
      Bucket: config.objectStorage.bucket,
      Key: storageKey,
    })
  );

  if (!response.Body) {
    throw new Error(`Empty S3 body for key: ${storageKey}`);
  }

  return {
    stream: response.Body as Readable,
    contentLength: response.ContentLength,
    contentType: response.ContentType,
  };
}

export async function deleteFromObjectStorage(storageKey: string | null | undefined): Promise<void> {
  if (!storageKey || !isObjectStorageConfigured()) return;
  try {
    const client = getS3Client();
    await client.send(
      new DeleteObjectCommand({
        Bucket: config.objectStorage.bucket,
        Key: storageKey,
      })
    );
  } catch (err) {
    console.warn(
      `[ObjectStorage] Failed to delete key ${storageKey}:`,
      err instanceof Error ? err.message : err
    );
  }
}
