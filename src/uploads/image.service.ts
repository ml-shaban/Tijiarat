import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { ErrorCode } from '../common/constants/error-codes';

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
const MIN_SIDE = 100;
const MAX_SIDE = 10_000;
const MAX_PIXELS = 40_000_000;

export interface ProcessedImage {
  main: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
}

@Injectable()
export class ImageService {
  /**
   * Validates the real bytes (not the client-declared type), applies EXIF rotation, strips ALL metadata
   * (incl. GPS), and produces a compressed WebP plus a thumbnail.
   */
  async process(input: Buffer, kind: 'listing' | 'avatar'): Promise<ProcessedImage> {
    const invalid = (message: string) => new BadRequestException({ message, code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'image', messages: [message] }] });
    try {
      const probe = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
      if (!probe.format || !ALLOWED_FORMATS.has(probe.format)) throw invalid('Only JPEG, PNG and WebP images are allowed');
      if (!probe.width || !probe.height || probe.width < MIN_SIDE || probe.height < MIN_SIDE) throw invalid(`Image must be at least ${MIN_SIDE}x${MIN_SIDE} pixels`);
      if (probe.width > MAX_SIDE || probe.height > MAX_SIDE) throw invalid(`Image must be at most ${MAX_SIDE}x${MAX_SIDE} pixels`);

      const base = () => sharp(input, { limitInputPixels: MAX_PIXELS }).rotate(); // rotate() applies EXIF orientation; output has no metadata
      const mainPipe = kind === 'avatar' ? base().resize(512, 512, { fit: 'cover' }) : base().resize(1600, 1600, { fit: 'inside', withoutEnlargement: true });
      const { data: main, info } = await mainPipe.webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      const thumb = await (kind === 'avatar' ? base().resize(128, 128, { fit: 'cover' }) : base().resize(400, 400, { fit: 'inside', withoutEnlargement: true }))
        .webp({ quality: 75 }).toBuffer();
      return { main, thumb, width: info.width, height: info.height };
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw invalid('The uploaded file is not a valid image');
    }
  }
}
