import { open, unlink } from 'fs/promises';

export type SniffedImageType =
  'jpeg' | 'png' | 'gif' | 'webp' | 'heic' | 'heif';

// Map, not a plain object, so keys such as 'constructor' are never matched.
const DECLARED_TO_SNIFFED = new Map<string, SniffedImageType[]>([
  ['image/jpeg', ['jpeg']],
  ['image/png', ['png']],
  ['image/gif', ['gif']],
  ['image/webp', ['webp']],
  ['image/heic', ['heic', 'heif']],
  ['image/heif', ['heic', 'heif']],
]);

// HEIC and HEIF files (default iPhone photo format) use an ISO file-type box with a brand code.
const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'heim', 'heis'];
const HEIF_BRANDS = ['mif1', 'msf1', 'heif'];

const startsWith = (buffer: Buffer, bytes: number[], offset = 0): boolean =>
  buffer.length >= offset + bytes.length &&
  bytes.every((b, i) => buffer[offset + i] === b);

// Reads only the leading magic bytes. Returns null for anything else, including buffers shorter than a signature.
export function sniffImageType(buffer: Buffer): SniffedImageType | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return 'png';
  if (
    startsWith(buffer, [0x47, 0x49, 0x46, 0x38]) &&
    (startsWith(buffer, [0x37, 0x61], 4) || startsWith(buffer, [0x39, 0x61], 4))
  ) {
    return 'gif';
  }
  if (
    startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  )
    return 'webp';
  if (startsWith(buffer, [0x66, 0x74, 0x79, 0x70], 4) && buffer.length >= 12) {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (HEIC_BRANDS.includes(brand)) return 'heic';
    if (HEIF_BRANDS.includes(brand)) return 'heif';
  }
  return null;
}

// True only when the bytes are a known image type and that type matches the client-declared mimetype.
export function isMatchingImage(buffer: Buffer, declaredMime: string): boolean {
  const sniffed = sniffImageType(buffer);
  return (
    sniffed !== null &&
    (DECLARED_TO_SNIFFED.get(declaredMime)?.includes(sniffed) ?? false)
  );
}

// Reads the first 12 bytes of a stored file. Without declaredMime, any known image type passes.
export async function sniffFileOnDisk(
  path: string,
  declaredMime?: string,
): Promise<boolean> {
  const handle = await open(path, 'r');
  try {
    const head = Buffer.alloc(12);
    const { bytesRead } = await handle.read(head, 0, 12, 0);
    const bytes = head.subarray(0, bytesRead);
    return declaredMime === undefined
      ? sniffImageType(bytes) !== null
      : isMatchingImage(bytes, declaredMime);
  } finally {
    await handle.close();
  }
}

// Deletes files, ignoring ones already gone. Other errors propagate.
export async function removeFiles(paths: string[]): Promise<void> {
  await Promise.all(
    paths.map((path) =>
      unlink(path).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
      }),
    ),
  );
}
