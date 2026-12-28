/**
 * Generates an analytic, smooth 3-channel corner metaball field packed into RGB
 * matching the 1440×968 Landing Hero design frame:
 *   R channel = top-left liquid ink bay
 *   G channel = bottom-left liquid ink bay
 *   B channel = bottom-right liquid ink bay
 *
 * Each channel encodes a smooth scalar field around threshold 0.5 so the
 * WebGL2 shader can merge cursor ink strokes seamlessly into the corner bays.
 */

export interface BlobLobe {
  x: number;
  y: number;
  rx: number;
  ry: number;
  w: number;
}

const FRAME_W = 1440;
const FRAME_H = 968;
const TEX_W = 512;
const TEX_H = 344;

// Hand-tuned organic coastal lobes anchored to each viewport corner.
// Kept clear of the central headline while bleeding generously off the outer edges.
const TOP_LEFT_LOBES: BlobLobe[] = [
  { x: -20, y: -15, rx: 360, ry: 138, w: 1.15 },
  { x: 250, y: -8, rx: 220, ry: 112, w: 0.92 },
  { x: 42, y: 120, rx: 145, ry: 88, w: 0.7 },
  { x: 455, y: -26, rx: 190, ry: 82, w: 0.76 },
  { x: 185, y: 82, rx: 130, ry: 68, w: 0.56 },
];

const BOTTOM_LEFT_LOBES: BlobLobe[] = [
  { x: 40, y: 955, rx: 380, ry: 200, w: 1.18 },
  { x: -10, y: 745, rx: 185, ry: 150, w: 0.88 },
  { x: 345, y: 965, rx: 255, ry: 130, w: 0.86 },
  { x: 225, y: 845, rx: 145, ry: 105, w: 0.6 },
  { x: 540, y: 985, rx: 175, ry: 95, w: 0.6 },
];

const BOTTOM_RIGHT_LOBES: BlobLobe[] = [
  { x: 1420, y: 925, rx: 410, ry: 270, w: 1.18 },
  { x: 1110, y: 960, rx: 300, ry: 165, w: 0.95 },
  { x: 1455, y: 635, rx: 220, ry: 225, w: 0.94 },
  { x: 1275, y: 735, rx: 180, ry: 148, w: 0.66 },
  { x: 875, y: 980, rx: 220, ry: 110, w: 0.65 },
  { x: 1415, y: 455, rx: 155, ry: 125, w: 0.54 },
];

function evalField(lobes: BlobLobe[], fx: number, fy: number): number {
  let sum = 0;
  for (let i = 0; i < lobes.length; i++) {
    const l = lobes[i];
    const dx = (fx - l.x) / l.rx;
    const dy = (fy - l.y) / l.ry;
    const d2 = dx * dx + dy * dy;
    sum += l.w * Math.exp(-d2 * 1.16);
  }
  return Math.max(0, Math.min(1, sum));
}

export function createBlobFieldCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(TEX_W, TEX_H);
  const data = img.data;

  for (let py = 0; py < TEX_H; py++) {
    const fy = (py / (TEX_H - 1)) * FRAME_H;
    for (let px = 0; px < TEX_W; px++) {
      const fx = (px / (TEX_W - 1)) * FRAME_W;
      const idx = (py * TEX_W + px) * 4;
      data[idx] = Math.round(evalField(TOP_LEFT_LOBES, fx, fy) * 255);
      data[idx + 1] = Math.round(evalField(BOTTOM_LEFT_LOBES, fx, fy) * 255);
      data[idx + 2] = Math.round(evalField(BOTTOM_RIGHT_LOBES, fx, fy) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}
