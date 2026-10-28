import { createReadStream } from 'fs';
import { open, unlink } from 'fs/promises';
import { Prisma } from '@prisma/client';
import { validateGlbSignature } from '../middleware/upload.js';

export const MODEL_BLOB_CHUNK_SIZE = 1024 * 1024;

export async function validateGlbFile(filePath: string): Promise<boolean> {
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return validateGlbSignature(header.subarray(0, bytesRead)).valid;
  } finally {
    await handle.close();
  }
}

async function* readChunks(filePath: string): AsyncGenerator<Buffer> {
  let carry = Buffer.alloc(0);
  for await (const piece of createReadStream(filePath)) {
    const current = carry.length ? Buffer.concat([carry, piece]) : piece;
    let offset = 0;
    while (current.length - offset >= MODEL_BLOB_CHUNK_SIZE) {
      yield current.subarray(offset, offset + MODEL_BLOB_CHUNK_SIZE);
      offset += MODEL_BLOB_CHUNK_SIZE;
    }
    carry = current.subarray(offset);
  }
  if (carry.length) yield carry;
}

export async function persistModelBlobChunks(
  tx: Prisma.TransactionClient,
  assetId: string,
  filePath: string,
): Promise<number> {
  let chunkIndex = 0;
  for await (const chunk of readChunks(filePath)) {
    const data = new Uint8Array(
      chunk.buffer as ArrayBuffer,
      chunk.byteOffset,
      chunk.byteLength,
    );
    await tx.modelAssetBlobChunk.create({
      data: { assetId, chunkIndex, data },
    });
    chunkIndex += 1;
  }
  if (chunkIndex === 0) throw new Error('Uploaded model file was empty.');
  return chunkIndex;
}

export async function removeTemporaryModel(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  try {
    await unlink(filePath);
  } catch (err) {
    if (err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
}
