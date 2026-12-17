import type { BoardObject } from '@lienzo/shared';
import { boundsOfAll } from './geometry.js';
import { Renderer } from './renderer.js';

const PADDING = 24;
/** Browsers refuse canvases past roughly this size; stay well under it. */
const MAX_SIDE = 8192;

/** Renders the whole board (not just the viewport) to a PNG at up to 2x. */
export async function exportPng(objects: readonly BoardObject[]): Promise<Blob | null> {
  const sorted = [...objects].sort((a, b) => a.z - b.z);
  const bounds = boundsOfAll(sorted) ?? { x: 0, y: 0, w: 100, h: 100 };
  const w = bounds.w + PADDING * 2;
  const h = bounds.h + PADDING * 2;
  const scale = Math.min(2, MAX_SIDE / w, MAX_SIDE / h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (PADDING - bounds.x) * scale, (PADDING - bounds.y) * scale);
  new Renderer(ctx).drawObjects(sorted);
  return new Promise((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });
}

/** Hands a blob to the browser's download flow. File names are reduced to a safe subset. */
export function download(blob: Blob, name: string): void {
  const safe = name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'lienzo';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safe;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
