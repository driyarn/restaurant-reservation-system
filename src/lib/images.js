import sharp from 'sharp';

export const maxImageBytes = 4 * 1024 * 1024;
const maxImageDimension = 8192;
const maxImagePixels = 16 * 1024 * 1024;

export function imageType(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16) return null;
  if (bytes.length >= 45 &&
      bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR' &&
      bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0 &&
      bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) &&
      bytes.readUInt16BE(bytes.length - 2) === 0xffd9) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' &&
      ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16)) &&
      bytes.readUInt32LE(4) + 8 === bytes.length) return 'image/webp';
  return null;
}

export async function isDecodableImage(bytes, type) {
  try {
    const image = sharp(bytes, { animated: true, failOn: 'warning', limitInputPixels: maxImagePixels });
    const { format, width, height, pageHeight = height, pages = 1 } = await image.metadata();
    if (`image/${format}` !== type || !width || !pageHeight ||
        width > maxImageDimension || pageHeight > maxImageDimension || width * pageHeight * pages > maxImagePixels) {
      return false;
    }
    await image.raw().toBuffer();
    return true;
  } catch {
    return false;
  }
}

