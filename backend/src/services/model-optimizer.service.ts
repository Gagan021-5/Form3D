import { stat } from 'fs/promises';
import path from 'path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, draco, textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import { config } from '../config/env.js';

export interface OptimizeGlbResult {
  outputPath: string;
  originalSize: number;
  optimizedSize: number;
  isOptimized: boolean;
  compressionCodec: string | null;
}

let cachedIO: Promise<NodeIO> | null = null;

async function getNodeIO(): Promise<NodeIO> {
  if (!cachedIO) {
    cachedIO = (async () => {
      const [decoderModule, encoderModule] = await Promise.all([
        draco3d.createDecoderModule(),
        draco3d.createEncoderModule(),
      ]);
      return new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({
          'draco3d.decoder': decoderModule,
          'draco3d.encoder': encoderModule,
        });
    })();
  }
  return cachedIO;
}

/**
 * Compress a binary glTF (.glb) using Draco geometry compression and
 * sharp-backed WebP texture compression while preserving artwork relief,
 * normal maps, and frame thickness.
 */
export async function optimizeGlbFile(
  inputPath: string,
  options?: {
    outputPath?: string;
    maxTexturePx?: number;
    targetMaxBytes?: number;
  }
): Promise<OptimizeGlbResult> {
  const fileStat = await stat(inputPath);
  const originalSize = fileStat.size;
  const outputPath =
    options?.outputPath ||
    path.join(
      path.dirname(inputPath),
      `${path.basename(inputPath, '.glb')}.optimized.glb`
    );

  // Skip tiny files (e.g. 12-byte unit test headers or ultra-light icons)
  if (!config.optimization.enabled || originalSize < 64 * 1024) {
    return {
      outputPath: inputPath,
      originalSize,
      optimizedSize: originalSize,
      isOptimized: false,
      compressionCodec: null,
    };
  }

  const maxTexturePx = options?.maxTexturePx ?? config.optimization.maxTexturePx;
  const targetMaxBytes = options?.targetMaxBytes ?? config.optimization.targetMaxBytes;

  try {
    const io = await getNodeIO();
    const doc = await io.read(inputPath);

    await doc.transform(
      dedup(),
      prune(),
      // Preserve normal / metallic-roughness surface relief with near-lossless WebP
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        resize: [maxTexturePx, maxTexturePx],
        slots: /^(normal|metallicRoughness|occlusion)Texture$/,
        nearLossless: true,
        quality: 92,
      }),
      // High-detail WebP for base color / emissive artwork layers
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        resize: [maxTexturePx, maxTexturePx],
        slots: /^(baseColor|emissive)Texture$/,
        quality: 85,
      }),
      draco({
        method: 'edgebreaker',
        quantizePosition: 14,
        quantizeNormal: 10,
        quantizeTexcoord: 12,
      })
    );

    await io.write(outputPath, doc);
    let optimizedSize = (await stat(outputPath)).size;

    // Second pass if still over targetMaxBytes (cap textures at 768px)
    if (optimizedSize > targetMaxBytes && maxTexturePx > 768) {
      const secondDoc = await io.read(inputPath);
      await secondDoc.transform(
        dedup(),
        prune(),
        textureCompress({
          encoder: sharp,
          targetFormat: 'webp',
          resize: [768, 768],
          slots: /^(normal|metallicRoughness|occlusion)Texture$/,
          nearLossless: true,
          quality: 88,
        }),
        textureCompress({
          encoder: sharp,
          targetFormat: 'webp',
          resize: [768, 768],
          slots: /^(baseColor|emissive)Texture$/,
          quality: 80,
        }),
        draco({
          method: 'edgebreaker',
          quantizePosition: 14,
          quantizeNormal: 10,
          quantizeTexcoord: 12,
        })
      );
      await io.write(outputPath, secondDoc);
      optimizedSize = (await stat(outputPath)).size;
    }

    // Keep original if optimization did not reduce size
    if (optimizedSize >= originalSize) {
      return {
        outputPath: inputPath,
        originalSize,
        optimizedSize: originalSize,
        isOptimized: false,
        compressionCodec: null,
      };
    }

    return {
      outputPath,
      originalSize,
      optimizedSize,
      isOptimized: true,
      compressionCodec: 'draco+webp',
    };
  } catch (err) {
    console.warn(
      '[ModelOptimizer] Falling back to original GLB:',
      err instanceof Error ? err.message : err
    );
    return {
      outputPath: inputPath,
      originalSize,
      optimizedSize: originalSize,
      isOptimized: false,
      compressionCodec: null,
    };
  }
}

/**
 * Validate ZIP / USDZ magic bytes (PK\x03\x04).
 */
export function validateUsdzSignature(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}
