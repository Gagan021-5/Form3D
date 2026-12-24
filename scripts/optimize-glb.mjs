#!/usr/bin/env node
import { stat } from 'fs/promises';
import path from 'path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, draco, textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const [, , inputArg, outputArg, maxPxArg] = process.argv;

if (!inputArg) {
  console.error('Usage: node scripts/optimize-glb.mjs <input.glb> [output.glb] [maxTexturePx]');
  process.exit(1);
}

const inputPath = path.resolve(inputArg);
const outputPath = outputArg
  ? path.resolve(outputArg)
  : path.join(path.dirname(inputPath), `${path.basename(inputPath, '.glb')}.optimized.glb`);
const maxTexturePx = parseInt(maxPxArg || '1024', 10) || 1024;

const originalBytes = (await stat(inputPath)).size;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

const doc = await io.read(inputPath);
await doc.transform(
  dedup(),
  prune(),
  textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    resize: [maxTexturePx, maxTexturePx],
    slots: /^(normal|metallicRoughness|occlusion)Texture$/,
    nearLossless: true,
    quality: 92,
  }),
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
const optimizedBytes = (await stat(outputPath)).size;
const ratio = (((originalBytes - optimizedBytes) / originalBytes) * 100).toFixed(1);

console.log(
  JSON.stringify(
    {
      inputPath,
      outputPath,
      originalBytes,
      optimizedBytes,
      originalMB: Number((originalBytes / (1024 * 1024)).toFixed(2)),
      optimizedMB: Number((optimizedBytes / (1024 * 1024)).toFixed(2)),
      reductionPct: Number(ratio),
    },
    null,
    2
  )
);
