import sharp from 'sharp';
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from '@easywiki/contracts';
import { ApiError } from './errors.js';

const MAX_PIXELS = 16_000_000;
const MAX_EDGE = 8192;
const invalidImage = () => new ApiError(415, 'invalid_image', 'Use a valid PNG, JPEG, WebP or GIF file.');

function detect(bytes: Buffer): 'png' | 'jpg' | 'webp' | 'gif' | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'gif';
  return undefined;
}

export async function validateImage(bytes: Buffer, mediaType: string) {
  if (bytes.length > MAX_IMAGE_BYTES) throw new ApiError(413, 'image_too_large', 'Images must be 5 MiB or smaller.');
  const extension = detect(bytes);
  if (!extension || IMAGE_TYPES[extension] !== mediaType) throw invalidImage();

  const image = sharp(bytes, { animated: true, failOn: 'warning', limitInputPixels: MAX_PIXELS });
  try {
    const { width, height, pageHeight, pages, format } = await image.metadata();
    if (format !== (extension === 'jpg' ? 'jpeg' : extension)) throw invalidImage();
    const frameHeight = pageHeight ?? height;
    if (!width || !frameHeight || width > MAX_EDGE || frameHeight > MAX_EDGE ||
      width * frameHeight * (pages ?? 1) > MAX_PIXELS) {
      throw new ApiError(413, 'image_dimensions', 'Images may have up to 8,192 pixels per side and 16 million total decoded pixels.');
    }
    // Metadata alone can accept a valid header followed by corrupt image data.
    await image.stats();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalidImage();
  }
  return extension;
}

export function imageMediaType(name: string): string {
  const extension = name.slice(name.lastIndexOf('.') + 1);
  return extension === 'svg' ? 'image/svg+xml' : IMAGE_TYPES[extension as keyof typeof IMAGE_TYPES];
}
