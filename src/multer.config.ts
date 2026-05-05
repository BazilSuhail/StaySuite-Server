import { diskStorage } from 'multer';
import { BadRequestException } from '@nestjs/common';

// The file extension comes from the verified MIME type, never from the client's file name.
// Serving an uploaded .html or .svg from the static route would otherwise allow script injection.
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
};

export const multerConfig = {
  storage: diskStorage({
    destination: './listing_images',
    filename: (req, file, callback) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      callback(null, `${uniqueSuffix}${IMAGE_EXTENSIONS[file.mimetype]}`);
    },
  }),
  fileFilter: (req, file, callback) => {
    if (IMAGE_EXTENSIONS[file.mimetype]) {
      callback(null, true);
    } else {
      callback(new BadRequestException('Only image uploads are allowed.'), false);
    }
  },
  limits: {
    fileSize: 1024 * 1024 * 10, // 10 MB per image
  },
};
