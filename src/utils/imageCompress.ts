export const MAX_AVATAR_BYTES = 30 * 1024; // 30 KB decoded binary cap
const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB guard against freezing mobile browsers

export interface CompressedAvatarResult {
  dataUrl: string;
  byteSize: number;
  mimeType: 'image/webp' | 'image/jpeg';
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return Number.POSITIVE_INFINITY;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image file.'));
    };
    img.src = objectUrl;
  });
}

function renderSquareThumbnail(
  img: HTMLImageElement,
  size: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Your browser does not support image compression.');
  }

  // Center-crop to a clean square so portraits look balanced in circular avatars
  const srcSize = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.max(0, ((img.naturalWidth || img.width) - srcSize) / 2);
  const sy = Math.max(0, ((img.naturalHeight || img.height) - srcSize) / 2);

  // Fill white backing before drawing JPEG in case of transparent PNG inputs
  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, size, size);

  return canvas.toDataURL(mimeType, quality);
}

/**
 * Resizes and compresses an uploaded image to a square thumbnail <= 30 KB
 * suitable for storing in Firebase Realtime Database on the Spark Free plan.
 */
export async function compressAvatarFile(file: File): Promise<CompressedAvatarResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Please select an image smaller than 10 MB.');
  }

  const img = await loadImageElement(file);
  const sizes = [160, 144, 128, 112, 96];
  const qualities = [0.78, 0.68, 0.58, 0.48, 0.38];
  const preferredMimeTypes: Array<'image/webp' | 'image/jpeg'> = ['image/webp', 'image/jpeg'];

  for (const size of sizes) {
    for (const mimeType of preferredMimeTypes) {
      for (const quality of qualities) {
        const dataUrl = renderSquareThumbnail(img, size, mimeType, quality);
        // Safari/older browsers may fall back to image/png if webp is unsupported
        if (!dataUrl.startsWith(`data:${mimeType};base64,`)) continue;
        const byteSize = estimateBase64Bytes(dataUrl);
        if (byteSize > 0 && byteSize <= MAX_AVATAR_BYTES) {
          return { dataUrl, byteSize, mimeType };
        }
      }
    }
  }

  throw new Error(
    'Unable to compress this photo under 30 KB. Please choose a simpler or smaller image.'
  );
}
