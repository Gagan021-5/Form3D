import { vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/forma3d_test';
process.env.TRIPO_API_KEY = process.env.TRIPO_API_KEY || 'test-tripo-key';

// Mock Prisma
vi.mock('../config/database.js', () => {
  const prismaMock: Record<string, any> = {
    product: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    generationJob: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    modelAsset: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    modelAssetBlob: {
      create: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    modelAssetBlobChunk: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
      delete: vi.fn(),
    },
    $connect: vi.fn(),
    $disconnect: vi.fn(),
  };

  prismaMock.$transaction = vi.fn(async (callback: (tx: typeof prismaMock) => Promise<unknown>) => {
    return callback(prismaMock);
  });

  return {
    default: prismaMock,
  };
});

// Mock storage service
vi.mock('../services/storage.service.js', () => ({
  initStorage: vi.fn(),
  saveUploadedImage: vi.fn().mockResolvedValue({
    relativePath: 'uploads/test-uuid.jpg',
    absolutePath: '/data/uploads/test-uuid.jpg',
    fileSize: 12345,
  }),
  saveModelFile: vi.fn().mockResolvedValue({
    relativePath: 'models/test-uuid.glb',
    absolutePath: '/data/models/test-uuid.glb',
    fileSize: 67890,
  }),
  getAbsolutePath: vi.fn((rel: string) => `/data/${rel}`),
  fileExists: vi.fn().mockResolvedValue(true),
  deleteFile: vi.fn(),
}));

// Mock S3 object storage service (defaults to disabled -> PostgreSQL path)
vi.mock('../services/object-storage.service.js', () => ({
  isObjectStorageConfigured: vi.fn().mockReturnValue(false),
  buildAssetObjectKey: vi.fn(
    (productId: string, assetId: string, version: number, filename: string) =>
      `models/${productId}/${assetId}/v${version}/${filename}`
  ),
  getPublicObjectUrl: vi.fn((key: string) => `https://cdn.example.com/${key}`),
  uploadFileToObjectStorage: vi.fn().mockResolvedValue({
    storageKey: 'models/p/a/v1/model.glb',
    cdnUrl: 'https://cdn.example.com/models/p/a/v1/model.glb',
  }),
  getObjectStorageStream: vi.fn(),
  deleteFromObjectStorage: vi.fn(),
}));

// Mock job processor
vi.mock('../jobs/generation.processor.js', () => ({
  startGenerationJob: vi.fn().mockResolvedValue(undefined),
  resumeIncompleteJobs: vi.fn(),
  shutdownJobProcessor: vi.fn(),
}));
