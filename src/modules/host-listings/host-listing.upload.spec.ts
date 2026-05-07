import { BadRequestException } from '@nestjs/common';
import { existsSync } from 'fs';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { HostListingsController } from './host-listing.controller';
import { HostListingsService } from './host-listing.service';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);

describe('HostListingsController upload validation', () => {
  let dir: string;
  let service: { addListing: jest.Mock };
  let controller: HostListingsController;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'listing-upload-'));
    service = { addListing: jest.fn().mockResolvedValue({ ok: true }) };
    controller = new HostListingsController(
      service as unknown as HostListingsService,
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const storeFile = async (name: string, bytes: Buffer, mimetype: string) => {
    const path = join(dir, name);
    await writeFile(path, bytes);
    return { filename: name, path, mimetype };
  };

  it('rejects a text file declared as image/jpeg and does not call the service', async () => {
    const place = await storeFile(
      'place.jpg',
      Buffer.from('hello world'),
      'image/jpeg',
    );
    const cover = await storeFile('cover.jpg', JPEG_BYTES, 'image/jpeg');
    const req = {
      user: { id: 'u1' },
      files: { placeImage: [place], coverImage: [cover] },
    };

    await expect(
      controller.addListingWithImages(req, {} as any),
    ).rejects.toThrow(
      new BadRequestException('Uploaded file is not a valid image.'),
    );
    expect(service.addListing).not.toHaveBeenCalled();
  });

  it('deletes every uploaded file from the request when one fails the check', async () => {
    const place = await storeFile('place.jpg', JPEG_BYTES, 'image/jpeg');
    const cover = await storeFile(
      'cover.jpg',
      Buffer.from('not an image'),
      'image/jpeg',
    );
    const extra = await storeFile('extra.jpg', JPEG_BYTES, 'image/jpeg');
    const req = {
      user: { id: 'u1' },
      files: {
        placeImage: [place],
        coverImage: [cover],
        additionalImages: [extra],
      },
    };

    await expect(
      controller.addListingWithImages(req, {} as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(existsSync(place.path)).toBe(false);
    expect(existsSync(cover.path)).toBe(false);
    expect(existsSync(extra.path)).toBe(false);
  });

  it('deletes uploaded files when a required image is missing', async () => {
    const place = await storeFile('place.jpg', JPEG_BYTES, 'image/jpeg');
    const req = { user: { id: 'u1' }, files: { placeImage: [place] } };

    await expect(
      controller.addListingWithImages(req, {} as any),
    ).rejects.toThrow('Cover image is required.');
    expect(existsSync(place.path)).toBe(false);
  });

  it('returns 400 and deletes all files when a file cannot be read', async () => {
    const place = await storeFile('place.jpg', JPEG_BYTES, 'image/jpeg');
    const cover = await storeFile('cover.jpg', JPEG_BYTES, 'image/jpeg');
    const missing = {
      filename: 'gone.jpg',
      path: join(dir, 'gone.jpg'),
      mimetype: 'image/jpeg',
    };
    const req = {
      user: { id: 'u1' },
      files: {
        placeImage: [place],
        coverImage: [cover],
        additionalImages: [missing],
      },
    };

    await expect(
      controller.addListingWithImages(req, {} as any),
    ).rejects.toThrow(
      new BadRequestException('Uploaded file could not be read.'),
    );
    expect(existsSync(place.path)).toBe(false);
    expect(existsSync(cover.path)).toBe(false);
  });

  it('deletes uploaded files when the service fails, and rethrows', async () => {
    const place = await storeFile('place.jpg', JPEG_BYTES, 'image/jpeg');
    const cover = await storeFile('cover.jpg', JPEG_BYTES, 'image/jpeg');
    const failure = new Error('write failed');
    service.addListing.mockRejectedValue(failure);
    const req = {
      user: { id: 'u1' },
      files: { placeImage: [place], coverImage: [cover] },
    };

    await expect(controller.addListingWithImages(req, {} as any)).rejects.toBe(
      failure,
    );
    expect(existsSync(place.path)).toBe(false);
    expect(existsSync(cover.path)).toBe(false);
  });

  it('passes a valid image upload through to the service', async () => {
    const place = await storeFile('place.jpg', JPEG_BYTES, 'image/jpeg');
    const cover = await storeFile('cover.jpg', JPEG_BYTES, 'image/jpeg');
    const req = {
      user: { id: 'u1' },
      files: { placeImage: [place], coverImage: [cover] },
    };

    const result = await controller.addListingWithImages(req, {
      title: 'x',
    } as any);

    expect(result).toEqual({ ok: true });
    expect(service.addListing).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'x',
        images: expect.objectContaining({ additionalPictures: [] }),
      }),
      'u1',
    );
    expect(existsSync(place.path)).toBe(true);
  });
});
