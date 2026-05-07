import { mkdtemp, writeFile, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  isMatchingImage,
  removeFiles,
  sniffFileOnDisk,
  sniffImageType,
} from './image-sniff';

const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 0x01,
]);
const png = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48,
]);
const gif87 = Buffer.from('GIF87a' + '\x01\x00\x01\x00', 'binary');
const gif89 = Buffer.from('GIF89a' + '\x01\x00\x01\x00', 'binary');
const webp = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
]);

describe('sniffImageType', () => {
  it('recognises real-looking headers for each supported type', () => {
    expect(sniffImageType(jpeg)).toBe('jpeg');
    expect(sniffImageType(png)).toBe('png');
    expect(sniffImageType(gif87)).toBe('gif');
    expect(sniffImageType(gif89)).toBe('gif');
    expect(sniffImageType(webp)).toBe('webp');
  });

  it('returns null for a text file renamed .jpg', () => {
    expect(sniffImageType(Buffer.from('hello world'))).toBeNull();
  });

  it('returns null for an empty buffer and does not throw on short buffers', () => {
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
    expect(() => sniffImageType(Buffer.from([0xff, 0xd8]))).not.toThrow();
    expect(sniffImageType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(sniffImageType(Buffer.from([0x52, 0x49, 0x46, 0x46]))).toBeNull();
  });

  it('returns null for a GIF prefix with an unknown version', () => {
    expect(sniffImageType(Buffer.from('GIF81a', 'binary'))).toBeNull();
  });
});

describe('isMatchingImage', () => {
  it('accepts each type with its matching mimetype', () => {
    expect(isMatchingImage(jpeg, 'image/jpeg')).toBe(true);
    expect(isMatchingImage(png, 'image/png')).toBe(true);
    expect(isMatchingImage(gif89, 'image/gif')).toBe(true);
    expect(isMatchingImage(webp, 'image/webp')).toBe(true);
  });

  it('rejects PNG bytes declared as image/jpeg', () => {
    expect(isMatchingImage(png, 'image/jpeg')).toBe(false);
  });

  it('rejects text bytes and empty buffers for any declared type', () => {
    expect(isMatchingImage(Buffer.from('hello world'), 'image/jpeg')).toBe(
      false,
    );
    expect(isMatchingImage(Buffer.alloc(0), 'image/png')).toBe(false);
  });
});

describe('sniffFileOnDisk and removeFiles', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'image-sniff-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('checks the first 12 bytes of a stored file against the declared mimetype', async () => {
    const pngPath = join(dir, 'a.jpg');
    const textPath = join(dir, 'b.jpg');
    await writeFile(pngPath, png);
    await writeFile(textPath, 'hello world');

    expect(await sniffFileOnDisk(pngPath, 'image/png')).toBe(true);
    expect(await sniffFileOnDisk(pngPath, 'image/jpeg')).toBe(false);
    expect(await sniffFileOnDisk(textPath, 'image/jpeg')).toBe(false);
    expect(await sniffFileOnDisk(pngPath)).toBe(true);
    expect(await sniffFileOnDisk(textPath)).toBe(false);
  });

  it('removeFiles deletes existing files and ignores missing ones', async () => {
    const p = join(dir, 'x.jpg');
    await writeFile(p, jpeg);
    await expect(
      removeFiles([p, join(dir, 'missing.jpg')]),
    ).resolves.toBeUndefined();
    expect(existsSync(p)).toBe(false);
  });

  it('removeFiles rethrows errors other than ENOENT', async () => {
    await expect(removeFiles([dir])).rejects.toThrow();
  });
});
