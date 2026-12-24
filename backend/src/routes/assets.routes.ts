import { Router, Request, Response, NextFunction } from 'express';
import { once } from 'events';
import multer from 'multer';
import path from 'path';
import prisma from '../config/database.js';
import { assetIdParamSchema, MAX_MODEL_UPLOAD_SIZE_BYTES } from '@forma3d/shared';
import { validateParams } from '../middleware/validation.js';
import { createAppError } from '../middleware/error-handler.js';
import { getAbsolutePath, fileExists, deleteFile } from '../services/storage.service.js';
import { config } from '../config/env.js';
import { validateUsdzSignature } from '../services/model-optimizer.service.js';
import {
  buildAssetObjectKey,
  deleteFromObjectStorage,
  getObjectStorageStream,
  isObjectStorageConfigured,
  uploadFileToObjectStorage,
} from '../services/object-storage.service.js';

const router = Router();

const uploadUsdz = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.upload.maxModelSizeBytes || MAX_MODEL_UPLOAD_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.usdz') cb(null, true);
    else cb(new Error('Invalid model file type. Only .usdz files are supported for iOS Quick Look.'));
  },
});

function setAssetAccessHeaders(req: Request, res: Response, assetVersion: number, assetId: string) {
  const allowedOrigins = config.security.allowedEmbedOrigins;
  const reqOrigin = req.headers.origin;
  if (allowedOrigins.length > 0 && reqOrigin && !allowedOrigins.includes(reqOrigin)) {
    throw createAppError('Origin not authorized for asset access', 403, 'ORIGIN_FORBIDDEN');
  }

  res.setHeader(
    'Access-Control-Allow-Origin',
    allowedOrigins.length > 0 && reqOrigin ? reqOrigin : '*'
  );
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Type, ETag');
  res.setHeader('ETag', `W/"${assetId}-v${assetVersion}"`);
  res.setHeader(
    'Cache-Control',
    req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
  );
}

async function streamDatabaseChunks(assetId: string, res: Response): Promise<void> {
  for (let chunkIndex = 0; ; chunkIndex += 1) {
    const chunk = await prisma.modelAssetBlobChunk.findUnique({
      where: { assetId_chunkIndex: { assetId, chunkIndex } },
    });
    if (!chunk) break;
    if (!res.write(Buffer.from(chunk.data))) await once(res, 'drain');
  }
  res.end();
}

// ─── GET /assets/:id/download ───────────────────────────────────────
router.get(
  '/:id/download',
  validateParams(assetIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const asset = await prisma.modelAsset.findUnique({
        where: { id },
        include: { product: true, blob: true },
      });

      if (!asset) {
        throw createAppError('Asset not found', 404, 'NOT_FOUND');
      }

      const isS3 = asset.storageProvider === 's3' && Boolean(asset.storageKey) && isObjectStorageConfigured();
      const hasDatabaseBlob = Boolean(asset.blob?.data);
      const hasDatabaseChunks =
        !isS3 && !hasDatabaseBlob
          ? (await prisma.modelAssetBlobChunk.count({ where: { assetId: id } })) > 0
          : false;
      const exists =
        isS3 || hasDatabaseBlob || hasDatabaseChunks || (await fileExists(asset.localFilePath));
      if (!exists) {
        throw createAppError(
          'Model file not found on disk. It may have been deleted.',
          404,
          'FILE_NOT_FOUND'
        );
      }

      const downloadName = `${asset.product.name.replace(/[^a-zA-Z0-9-_ ]/g, '')}.${asset.format}`;

      setAssetAccessHeaders(req, res, asset.assetVersion ?? 1, id);
      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('Content-Length', asset.fileSize);

      if (isS3 && asset.storageKey) {
        const { stream } = await getObjectStorageStream(asset.storageKey);
        stream.pipe(res);
      } else if (hasDatabaseBlob) {
        res.send(Buffer.from(asset.blob!.data));
      } else if (hasDatabaseChunks) {
        await streamDatabaseChunks(id, res);
      } else {
        res.sendFile(getAbsolutePath(asset.localFilePath!), (err) => {
          if (err && !res.headersSent) next(createAppError('Error downloading file', 500, 'DOWNLOAD_ERROR'));
        });
      }
    } catch (err) {
      next(err);
    }
  }
);

// ─── GET /assets/:id/serve ──────────────────────────────────────────
// Serves the GLB inline (with S3/CDN redirect, ETag, and PostgreSQL fallback)
router.get(
  '/:id/serve',
  validateParams(assetIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const asset = await prisma.modelAsset.findUnique({
        where: { id },
        include: { blob: true },
      });

      if (!asset) {
        throw createAppError('Asset not found', 404, 'NOT_FOUND');
      }

      const assetVersion = asset.assetVersion ?? 1;
      setAssetAccessHeaders(req, res, assetVersion, id);

      const etag = `W/"${id}-v${assetVersion}"`;
      if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      if (asset.storageProvider === 's3' && asset.cdnUrl && config.objectStorage.cdnBaseUrl) {
        res.redirect(302, asset.cdnUrl);
        return;
      }

      const isS3 = asset.storageProvider === 's3' && Boolean(asset.storageKey) && isObjectStorageConfigured();
      const hasDatabaseBlob = Boolean(asset.blob?.data);
      const hasDatabaseChunks =
        !isS3 && !hasDatabaseBlob
          ? (await prisma.modelAssetBlobChunk.count({ where: { assetId: id } })) > 0
          : false;
      const exists =
        isS3 || hasDatabaseBlob || hasDatabaseChunks || (await fileExists(asset.localFilePath));
      if (!exists) {
        throw createAppError(
          'This model file is missing from both PostgreSQL and local storage. Re-upload the GLB to restore it.',
          404,
          'FILE_NOT_FOUND'
        );
      }

      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Content-Length', asset.fileSize);

      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }

      if (isS3 && asset.storageKey) {
        const { stream } = await getObjectStorageStream(asset.storageKey);
        stream.pipe(res);
      } else if (hasDatabaseBlob) {
        res.send(Buffer.from(asset.blob!.data));
      } else if (hasDatabaseChunks) {
        await streamDatabaseChunks(id, res);
      } else {
        res.sendFile(getAbsolutePath(asset.localFilePath!), (err) => {
          if (err && !res.headersSent) next(createAppError('Error serving file', 500, 'SERVE_ERROR'));
        });
      }
    } catch (err) {
      next(err);
    }
  }
);

// ─── POST /assets/:id/usdz ──────────────────────────────────────────
// Attach an iOS Quick Look .usdz sidecar file to an existing asset
router.post(
  '/:id/usdz',
  validateParams(assetIdParamSchema),
  uploadUsdz.single('usdz'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const asset = await prisma.modelAsset.findUnique({ where: { id } });
      if (!asset) {
        throw createAppError('Asset not found', 404, 'NOT_FOUND');
      }
      if (!req.file) {
        throw createAppError('No .usdz file provided', 400, 'NO_FILE');
      }
      if (!validateUsdzSignature(req.file.buffer)) {
        throw createAppError('Invalid USDZ archive signature.', 400, 'INVALID_USDZ_SIGNATURE');
      }

      let usdzStorageKey: string | null = null;
      let usdzUrl = `/api/v1/assets/${id}/usdz`;

      if (isObjectStorageConfigured()) {
        const key = buildAssetObjectKey(
          asset.productId,
          asset.id,
          asset.assetVersion ?? 1,
          'model.usdz'
        );
        const uploaded = await uploadFileToObjectStorage(
          req.file.buffer,
          key,
          'model/vnd.usdz+zip'
        );
        usdzStorageKey = uploaded.storageKey;
        usdzUrl = uploaded.cdnUrl;
      }

      const updated = await prisma.modelAsset.update({
        where: { id },
        data: {
          usdzStorageKey,
          usdzUrl,
        },
      });

      res.status(201).json({
        success: true,
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── GET /assets/:id/usdz ───────────────────────────────────────────
router.get(
  '/:id/usdz',
  validateParams(assetIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const asset = await prisma.modelAsset.findUnique({ where: { id } });
      if (!asset) {
        throw createAppError('Asset not found', 404, 'NOT_FOUND');
      }

      if (asset.usdzUrl && asset.usdzUrl.startsWith('http')) {
        res.redirect(302, asset.usdzUrl);
        return;
      }

      if (asset.usdzStorageKey && isObjectStorageConfigured()) {
        setAssetAccessHeaders(req, res, asset.assetVersion ?? 1, `${id}-usdz`);
        res.setHeader('Content-Type', 'model/vnd.usdz+zip');
        const { stream, contentLength } = await getObjectStorageStream(asset.usdzStorageKey);
        if (contentLength) res.setHeader('Content-Length', contentLength);
        stream.pipe(res);
        return;
      }

      throw createAppError('USDZ asset not available for this model', 404, 'USDZ_NOT_FOUND');
    } catch (err) {
      next(err);
    }
  }
);

// ─── DELETE /assets/:id ─────────────────────────────────────────────
router.delete(
  '/:id',
  validateParams(assetIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const asset = await prisma.modelAsset.findUnique({
        where: { id },
      });

      if (!asset) {
        throw createAppError('Asset not found', 404, 'NOT_FOUND');
      }

      await deleteFile(asset.localFilePath);
      await deleteFromObjectStorage(asset.storageKey);
      await deleteFromObjectStorage(asset.usdzStorageKey);

      await prisma.modelAsset.delete({
        where: { id },
      });

      res.json({
        success: true,
        data: { deleted: true, assetId: id },
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
