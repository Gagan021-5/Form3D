import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import prisma from '../config/database.js';
import { config } from '../config/env.js';
import { validateUsdzSignature } from '../services/model-optimizer.service.js';

const app = createApp();

describe('Product Dimensions, Frame Variants & Asset Caching', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (config.security as any).allowedEmbedOrigins = [];
  });

  describe('Product Dimensions & Variants Metadata', () => {
    it('should create a product with real widthCm, heightCm, depthCm, frameFinishes, and sizeVariants', async () => {
      const payload = {
        name: 'Textured Ochre Relief',
        category: 'wall-art',
        widthCm: 60,
        heightCm: 90,
        depthCm: 4.5,
        frameFinishes: [
          { id: 'oak', name: 'Natural Oak', hex: '#B68A5A', roughness: 0.7, metalness: 0.05 },
          { id: 'matte-black', name: 'Matte Black', hex: '#1F242D', roughness: 0.55, metalness: 0.2 },
        ],
        sizeVariants: [
          { id: 'sm', label: '24 × 36 in', widthCm: 60, heightCm: 90, depthCm: 4.5 },
          { id: 'lg', label: '36 × 48 in', widthCm: 90, heightCm: 120, depthCm: 5.0 },
        ],
      };

      vi.mocked(prisma.product.create).mockResolvedValue({
        id: '11111111-1111-1111-1111-111111111111',
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any);

      const res = await request(app).post('/api/v1/products').send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.widthCm).toBe(60);
      expect(res.body.data.heightCm).toBe(90);
      expect(res.body.data.frameFinishes).toHaveLength(2);
      expect(res.body.data.sizeVariants).toHaveLength(2);
    });

    it('should reject invalid negative dimensions or invalid hex finish color', async () => {
      const res = await request(app)
        .post('/api/v1/products')
        .send({
          name: 'Invalid Product',
          widthCm: -10,
          frameFinishes: [{ id: 'bad', name: 'Bad', hex: 'not-a-hex' }],
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('Asset Versioning, ETag, Origin Protection & USDZ', () => {
    const assetId = '123e4567-e89b-12d3-a456-426614174000';

    it('should return immutable cache headers when ?v= is present and 304 when ETag matches', async () => {
      vi.mocked(prisma.modelAsset.findUnique).mockResolvedValue({
        id: assetId,
        productId: '223e4567-e89b-12d3-a456-426614174000',
        localFilePath: 'models/valid.glb',
        format: 'glb',
        mimeType: 'model/gltf-binary',
        fileSize: 1000,
        assetVersion: 3,
        storageProvider: 'local',
        createdAt: new Date(),
      } as any);

      const res = await request(app).get(`/api/v1/assets/${assetId}/serve?v=3`);
      expect(res.headers['etag']).toBe(`W/"${assetId}-v3"`);
      expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');

      const cachedRes = await request(app)
        .get(`/api/v1/assets/${assetId}/serve?v=3`)
        .set('If-None-Match', `W/"${assetId}-v3"`);
      expect(cachedRes.status).toBe(304);
    });

    it('should enforce ALLOWED_EMBED_ORIGINS when configured', async () => {
      (config.security as any).allowedEmbedOrigins = ['https://www.qibo.in'];
      vi.mocked(prisma.modelAsset.findUnique).mockResolvedValue({
        id: assetId,
        productId: '223e4567-e89b-12d3-a456-426614174000',
        localFilePath: 'models/valid.glb',
        format: 'glb',
        mimeType: 'model/gltf-binary',
        fileSize: 1000,
        assetVersion: 1,
        createdAt: new Date(),
      } as any);

      const forbiddenRes = await request(app)
        .get(`/api/v1/assets/${assetId}/serve`)
        .set('Origin', 'https://untrusted.example.com');
      expect(forbiddenRes.status).toBe(403);
      expect(forbiddenRes.body.error.code).toBe('ORIGIN_FORBIDDEN');
    });

    it('should validate USDZ archive magic bytes and reject corrupt USDZ uploads', async () => {
      const validZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
      expect(validateUsdzSignature(validZip)).toBe(true);
      expect(validateUsdzSignature(Buffer.from('NOT_USDZ'))).toBe(false);

      vi.mocked(prisma.modelAsset.findUnique).mockResolvedValue({
        id: assetId,
        productId: '223e4567-e89b-12d3-a456-426614174000',
        assetVersion: 1,
      } as any);

      const badRes = await request(app)
        .post(`/api/v1/assets/${assetId}/usdz`)
        .attach('usdz', Buffer.from('FAKE_USDZ'), 'artwork.usdz');

      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('INVALID_USDZ_SIGNATURE');

      vi.mocked(prisma.modelAsset.update).mockResolvedValue({
        id: assetId,
        usdzUrl: `/api/v1/assets/${assetId}/usdz`,
      } as any);

      const goodRes = await request(app)
        .post(`/api/v1/assets/${assetId}/usdz`)
        .attach('usdz', validZip, 'artwork.usdz');

      expect(goodRes.status).toBe(201);
      expect(goodRes.body.data.usdzUrl).toBe(`/api/v1/assets/${assetId}/usdz`);
    });
  });
});
