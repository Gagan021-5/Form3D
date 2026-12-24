import { Router, Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../config/database.js';
import {
  createProductSchema,
  updateProductSchema,
  productIdParamSchema,
  paginationSchema,
  PRODUCT_CATEGORIES,
  MAX_MODEL_UPLOAD_SIZE_BYTES,
} from '@forma3d/shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validation.js';
import {
  uploadImage,
  uploadModel,
  validateImageSignature,
} from '../middleware/upload.js';
import { saveUploadedImage, deleteFile } from '../services/storage.service.js';
import { createAppError } from '../middleware/error-handler.js';
import { config } from '../config/env.js';
import { persistModelBlobChunks, removeTemporaryModel, validateGlbFile } from '../services/model-blob.service.js';
import { optimizeGlbFile } from '../services/model-optimizer.service.js';
import {
  buildAssetObjectKey,
  deleteFromObjectStorage,
  isObjectStorageConfigured,
  uploadFileToObjectStorage,
} from '../services/object-storage.service.js';

const router = Router();

function parseOptionalJsonField(raw: unknown): unknown {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  return raw;
}

function parseOptionalNumberField(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function toPrismaJson(
  value: unknown
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.JsonNull;
  return value as Prisma.InputJsonValue;
}

function extractProductMetadataFromBody(body: Record<string, unknown>) {
  const candidate = {
    widthCm: parseOptionalNumberField(body.widthCm),
    heightCm: parseOptionalNumberField(body.heightCm),
    depthCm: parseOptionalNumberField(body.depthCm),
    frameFinishes: parseOptionalJsonField(body.frameFinishes),
    sizeVariants: parseOptionalJsonField(body.sizeVariants),
  };
  const parsed = createProductSchema.safeParse(candidate);
  if (!parsed.success) {
    throw createAppError('Invalid product dimensions or variant metadata', 400, 'VALIDATION_ERROR');
  }
  const data = parsed.data;
  return {
    ...(data.widthCm !== undefined && { widthCm: data.widthCm }),
    ...(data.heightCm !== undefined && { heightCm: data.heightCm }),
    ...(data.depthCm !== undefined && { depthCm: data.depthCm }),
    ...(data.frameFinishes !== undefined && { frameFinishes: toPrismaJson(data.frameFinishes) }),
    ...(data.sizeVariants !== undefined && { sizeVariants: toPrismaJson(data.sizeVariants) }),
  };
}

// ─── GET /products ──────────────────────────────────────────────────
router.get(
  '/',
  validateQuery(paginationSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, pageSize, search, status } = req.query as unknown as {
        page: number;
        pageSize: number;
        search?: string;
        status?: string;
      };

      const where: Record<string, unknown> = {};

      if (search) {
        where.name = { contains: search, mode: 'insensitive' };
      }

      if (status) {
        if (status === 'SUCCEEDED') {
          where.OR = [
            { generationJobs: { some: { status: 'SUCCEEDED' } } },
            { modelAssets: { some: { sourceType: 'UPLOAD' } } },
          ];
        } else {
          where.generationJobs = {
            some: { status },
          };
        }
      }

      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          include: {
            generationJobs: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
            modelAssets: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.product.count({ where }),
      ]);

      const formatted = products.map((p) => ({
        ...p,
        latestJob: p.generationJobs[0] || null,
        assets: p.modelAssets,
        generationJobs: undefined,
        modelAssets: undefined,
      }));

      res.json({
        success: true,
        data: formatted,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── POST /products ─────────────────────────────────────────────────
router.post(
  '/',
  validateBody(createProductSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, category, widthCm, heightCm, depthCm, frameFinishes, sizeVariants } = req.body;

      const product = await prisma.product.create({
        data: {
          name: name?.trim() || 'Untitled Product',
          category: category || null,
          ...(widthCm !== undefined && { widthCm }),
          ...(heightCm !== undefined && { heightCm }),
          ...(depthCm !== undefined && { depthCm }),
          ...(frameFinishes !== undefined && { frameFinishes: toPrismaJson(frameFinishes) }),
          ...(sizeVariants !== undefined && { sizeVariants: toPrismaJson(sizeVariants) }),
        },
      });

      res.status(201).json({
        success: true,
        data: product,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── GET /products/:id ─────────────────────────────────────────────
router.get(
  '/:id',
  validateParams(productIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const product = await prisma.product.findUnique({
        where: { id },
        include: {
          generationJobs: {
            orderBy: { createdAt: 'desc' },
          },
          modelAssets: {
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      if (!product) {
        throw createAppError('Product not found', 404, 'NOT_FOUND');
      }

      res.json({
        success: true,
        data: {
          ...product,
          latestJob: product.generationJobs[0] || null,
          assets: product.modelAssets,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── PATCH /products/:id ───────────────────────────────────────────
router.patch(
  '/:id',
  validateParams(productIdParamSchema),
  validateBody(updateProductSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const { name, category, widthCm, heightCm, depthCm, frameFinishes, sizeVariants } = req.body;

      const product = await prisma.product.findUnique({
        where: { id },
      });

      if (!product) {
        throw createAppError('Product not found', 404, 'NOT_FOUND');
      }

      const updated = await prisma.product.update({
        where: { id },
        data: {
          ...(name !== undefined && { name: name.trim() || 'Untitled Product' }),
          ...(category !== undefined && { category }),
          ...(widthCm !== undefined && { widthCm }),
          ...(heightCm !== undefined && { heightCm }),
          ...(depthCm !== undefined && { depthCm }),
          ...(frameFinishes !== undefined && { frameFinishes: toPrismaJson(frameFinishes) }),
          ...(sizeVariants !== undefined && { sizeVariants: toPrismaJson(sizeVariants) }),
        },
      });

      res.json({
        success: true,
        data: updated,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── DELETE /products/:id ───────────────────────────────────────────
router.delete(
  '/:id',
  validateParams(productIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const product = await prisma.product.findUnique({
        where: { id },
        include: {
          modelAssets: true,
        },
      });

      if (!product) {
        throw createAppError('Product not found', 404, 'NOT_FOUND');
      }

      // Delete associated files and S3 objects
      if (product.sourceImagePath) {
        await deleteFile(product.sourceImagePath);
      }

      for (const asset of product.modelAssets) {
        await deleteFile(asset.localFilePath);
        await deleteFromObjectStorage(asset.storageKey);
        await deleteFromObjectStorage(asset.usdzStorageKey);
      }

      // Delete from database (cascades to jobs and assets)
      await prisma.product.delete({
        where: { id },
      });

      res.json({
        success: true,
        data: { deleted: true },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── POST /products/:id/upload ──────────────────────────────────────
router.post(
  '/:id/upload',
  validateParams(productIdParamSchema),
  uploadImage.single('image'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const product = await prisma.product.findUnique({
        where: { id },
      });

      if (!product) {
        throw createAppError('Product not found', 404, 'NOT_FOUND');
      }

      if (!req.file) {
        throw createAppError('No image file provided', 400, 'NO_FILE');
      }

      // Validate file signature (magic bytes)
      const { valid, detectedType } = validateImageSignature(req.file.buffer);
      if (!valid) {
        throw createAppError(
          'Invalid image file. The file does not appear to be a valid image.',
          400,
          'INVALID_FILE_SIGNATURE'
        );
      }

      // Delete old image if exists
      if (product.sourceImagePath) {
        await deleteFile(product.sourceImagePath);
      }

      // Save new image
      const { relativePath, fileSize } = await saveUploadedImage(
        req.file.buffer,
        req.file.originalname
      );

      // Update product with image info
      const updated = await prisma.product.update({
        where: { id },
        data: {
          sourceImagePath: relativePath,
          sourceImageMimeType: detectedType || req.file.mimetype,
          sourceImageSize: fileSize,
        },
      });

      res.json({
        success: true,
        data: updated,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('File too large')) {
        res.status(400).json({
          success: false,
          error: {
            code: 'FILE_TOO_LARGE',
            message: 'Image file exceeds the 10 MB size limit.',
          },
        });
        return;
      }
      next(err);
    }
  }
);

// ─── GET /products/:id/assets ───────────────────────────────────────
router.get(
  '/:id/assets',
  validateParams(productIdParamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const product = await prisma.product.findUnique({
        where: { id },
      });

      if (!product) {
        throw createAppError('Product not found', 404, 'NOT_FOUND');
      }

      const assets = await prisma.modelAsset.findMany({
        where: { productId: id },
        orderBy: { createdAt: 'desc' },
      });

      res.json({
        success: true,
        data: assets,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── POST /products/upload-model ────────────────────────────────────
// Direct 3D model (.glb) upload with optional compression & S3 offloading
router.post(
  '/upload-model',
  uploadModel.single('model'),
  async (req: Request, res: Response, next: NextFunction) => {
    let optimizedFilePath: string | undefined;
    try {
      if (!req.file) {
        throw createAppError('No 3D model file provided', 400, 'NO_FILE');
      }

      // Validate GLB binary signature (glTF magic header)
      if (!(await validateGlbFile(req.file.path))) {
        throw createAppError(
          'Invalid 3D model file. The uploaded file does not match the binary glTF (.glb) specification.',
          400,
          'INVALID_GLB_SIGNATURE'
        );
      }

      const metadataFields = extractProductMetadataFromBody(req.body as Record<string, unknown>);
      const rawName = (req.body.name as string | undefined)?.trim();
      const rawCategory = (req.body.category as string | undefined)?.trim().toLowerCase();
      const validCategory = (PRODUCT_CATEGORIES as readonly string[]).includes(rawCategory || '')
        ? rawCategory
        : null;

      const defaultName = req.file.originalname
        .replace(/\.[^/.]+$/, '')
        .replace(/[-_]/g, ' ')
        .trim();
      const finalName =
        rawName ||
        (defaultName
          ? defaultName.charAt(0).toUpperCase() + defaultName.slice(1)
          : 'Untitled 3D Model');

      const optimization = await optimizeGlbFile(req.file.path);
      if (optimization.outputPath !== req.file.path) {
        optimizedFilePath = optimization.outputPath;
      }

      const finalFileSize = optimization.optimizedSize || req.file.size;
      const useObjectStorage = isObjectStorageConfigured();

      let product;
      let asset;

      if (useObjectStorage) {
        const createdProduct = await prisma.product.create({
          data: { name: finalName, category: validCategory, ...metadataFields },
        });
        const assetId = randomUUID();
        const storageKey = buildAssetObjectKey(createdProduct.id, assetId, 1, 'model.glb');
        const uploaded = await uploadFileToObjectStorage(
          optimization.outputPath,
          storageKey,
          'model/gltf-binary'
        );
        const createdAsset = await prisma.modelAsset.create({
          data: {
            id: assetId,
            productId: createdProduct.id,
            generationJobId: null,
            sourceType: 'UPLOAD',
            localFilePath: null,
            format: 'glb',
            mimeType: 'model/gltf-binary',
            fileSize: finalFileSize,
            originalFileSize: optimization.originalSize,
            storageProvider: 's3',
            storageKey: uploaded.storageKey,
            cdnUrl: uploaded.cdnUrl,
            assetVersion: 1,
            compressionCodec: optimization.compressionCodec,
            isOptimized: optimization.isOptimized,
          },
        });
        product = createdProduct;
        asset = createdAsset;
      } else {
        ({ product, asset } = await prisma.$transaction(
          async (tx) => {
            const createdProduct = await tx.product.create({
              data: { name: finalName, category: validCategory, ...metadataFields },
            });
            const createdAsset = await tx.modelAsset.create({
              data: {
                productId: createdProduct.id,
                generationJobId: null,
                sourceType: 'UPLOAD',
                localFilePath: null,
                format: 'glb',
                mimeType: 'model/gltf-binary',
                fileSize: finalFileSize,
                ...(optimization.isOptimized
                  ? {
                      originalFileSize: optimization.originalSize,
                      compressionCodec: optimization.compressionCodec,
                      isOptimized: true,
                    }
                  : {}),
              },
            });
            await persistModelBlobChunks(tx, createdAsset.id, optimization.outputPath);
            return { product: createdProduct, asset: createdAsset };
          },
          { maxWait: 10_000, timeout: 120_000 }
        ));
      }

      await removeTemporaryModel(req.file.path);
      if (optimizedFilePath) await removeTemporaryModel(optimizedFilePath);

      console.log(
        `✓ Direct 3D model uploaded: "${finalName}" (${(finalFileSize / (1024 * 1024)).toFixed(
          2
        )} MB${optimization.isOptimized ? `, optimized from ${(optimization.originalSize / (1024 * 1024)).toFixed(2)} MB` : ''}) -> asset ${asset.id}`
      );

      res.status(201).json({
        success: true,
        data: {
          ...product,
          latestJob: null,
          assets: [asset],
        },
      });
    } catch (err) {
      if (req.file?.path) await removeTemporaryModel(req.file.path).catch(() => undefined);
      if (optimizedFilePath) await removeTemporaryModel(optimizedFilePath).catch(() => undefined);
      if (err instanceof Error && err.message.includes('File too large')) {
        const maxMb = Math.round((config.upload.maxModelSizeBytes || MAX_MODEL_UPLOAD_SIZE_BYTES) / (1024 * 1024));
        res.status(400).json({
          success: false,
          error: {
            code: 'FILE_TOO_LARGE',
            message: `3D model exceeds the ${maxMb} MB upload limit.`,
          },
        });
        return;
      }
      if (err instanceof Error && err.message.includes('Only .glb')) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_FILE_TYPE',
            message: err.message,
          },
        });
        return;
      }
      next(err);
    }
  }
);

// ─── POST /products/:id/upload-model ────────────────────────────────
router.post(
  '/:id/upload-model',
  validateParams(productIdParamSchema),
  uploadModel.single('model'),
  async (req: Request, res: Response, next: NextFunction) => {
    let optimizedFilePath: string | undefined;
    try {
      const id = req.params.id as string;
      const product = await prisma.product.findUnique({
        where: { id },
        include: { modelAssets: true },
      });

      if (!product) {
        throw createAppError('Product not found', 404, 'NOT_FOUND');
      }

      if (!req.file) {
        throw createAppError('No 3D model file provided', 400, 'NO_FILE');
      }

      if (!(await validateGlbFile(req.file.path))) {
        throw createAppError(
          'Invalid 3D model file. The uploaded file does not match the binary glTF (.glb) specification.',
          400,
          'INVALID_GLB_SIGNATURE'
        );
      }

      const optimization = await optimizeGlbFile(req.file.path);
      if (optimization.outputPath !== req.file.path) {
        optimizedFilePath = optimization.outputPath;
      }

      const fileSize = optimization.optimizedSize || req.file.size;
      const nextVersion = (product.modelAssets[0]?.assetVersion ?? 0) + 1;
      let asset;

      if (isObjectStorageConfigured()) {
        const assetId = randomUUID();
        const storageKey = buildAssetObjectKey(id, assetId, nextVersion, 'model.glb');
        const uploaded = await uploadFileToObjectStorage(
          optimization.outputPath,
          storageKey,
          'model/gltf-binary'
        );
        asset = await prisma.modelAsset.create({
          data: {
            id: assetId,
            productId: id,
            generationJobId: null,
            sourceType: 'UPLOAD',
            localFilePath: null,
            format: 'glb',
            mimeType: 'model/gltf-binary',
            fileSize,
            originalFileSize: optimization.originalSize,
            storageProvider: 's3',
            storageKey: uploaded.storageKey,
            cdnUrl: uploaded.cdnUrl,
            assetVersion: nextVersion,
            compressionCodec: optimization.compressionCodec,
            isOptimized: optimization.isOptimized,
          },
        });
      } else {
        asset = await prisma.$transaction(
          async (tx) => {
            const createdAsset = await tx.modelAsset.create({
              data: {
                productId: id,
                generationJobId: null,
                sourceType: 'UPLOAD',
                localFilePath: null,
                format: 'glb',
                mimeType: 'model/gltf-binary',
                fileSize,
                assetVersion: nextVersion,
                ...(optimization.isOptimized
                  ? {
                      originalFileSize: optimization.originalSize,
                      compressionCodec: optimization.compressionCodec,
                      isOptimized: true,
                    }
                  : {}),
              },
            });
            await persistModelBlobChunks(tx, createdAsset.id, optimization.outputPath);
            return createdAsset;
          },
          { maxWait: 10_000, timeout: 120_000 }
        );
      }

      await removeTemporaryModel(req.file.path);
      if (optimizedFilePath) await removeTemporaryModel(optimizedFilePath);

      res.status(201).json({
        success: true,
        data: {
          ...product,
          assets: [asset, ...product.modelAssets],
        },
      });
    } catch (err) {
      if (req.file?.path) await removeTemporaryModel(req.file.path).catch(() => undefined);
      if (optimizedFilePath) await removeTemporaryModel(optimizedFilePath).catch(() => undefined);
      if (err instanceof Error && err.message.includes('File too large')) {
        const maxMb = Math.round((config.upload.maxModelSizeBytes || MAX_MODEL_UPLOAD_SIZE_BYTES) / (1024 * 1024));
        res.status(400).json({
          success: false,
          error: {
            code: 'FILE_TOO_LARGE',
            message: `3D model exceeds the ${maxMb} MB upload limit.`,
          },
        });
        return;
      }
      if (err instanceof Error && err.message.includes('Only .glb')) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_FILE_TYPE',
            message: err.message,
          },
        });
        return;
      }
      next(err);
    }
  }
);

export default router;
