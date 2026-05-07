import { diskStorage } from 'multer';
import { BadRequestException } from '@nestjs/common';

// A Map, not a plain object, so keys like 'constructor' or '__proto__' cannot match Object.prototype.
const IMAGE_EXTENSIONS = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/heic', '.heic'],
  ['image/heif', '.heif'],
]);

// The MIME type is client-declared, not verified. The file bytes are checked separately by sniffFileOnDisk
// in common/uploads/image-sniff.ts. The extension comes from this allowlist, never the client's file name, so an
// uploaded .html or .svg cannot be written and served from the static route.
export const multerConfig = {
  storage: diskStorage({
    destination: './listing_images',
    filename: (req, file, callback) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      callback(
        null,
        `${uniqueSuffix}${IMAGE_EXTENSIONS.get(file.mimetype) ?? ''}`,
      );
    },
  }),
  fileFilter: (req, file, callback) => {
    if (IMAGE_EXTENSIONS.has(file.mimetype)) {
      callback(null, true);
    } else {
      callback(
        new BadRequestException('Only image uploads are allowed.'),
        false,
      );
    }
  },
  limits: {
    fileSize: 1024 * 1024 * 10, // 10 MB per image
  },
};
