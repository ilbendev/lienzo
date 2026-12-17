import { DEFAULT_STICKY, DEFAULT_STROKE, type BoardObject } from '@lienzo/shared';
import { boundsOfAll, drawPolyline } from './geometry.js';
import { wrapText } from './text-wrap.js';

const HEX = /^#[0-9a-f]{6}$/i;
const PADDING = 24;
/** Text has no font metrics outside a browser: a fixed average advance keeps the export deterministic. */
const CHAR_WIDTH = 0.55;
const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';

/** Numbers are the only thing that reaches attribute values besides colours, and they are formatted here. */
const num = (n: number): string => (Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0');
const color = (value: string | null, fallback: string): string =>
  value !== null && HEX.test(value) ? value.toLowerCase() : fallback;

/** Escapes XML special characters and removes characters that are not allowed in XML 1.0 at all. */
export function escapeXml(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  );
}

function shape(o: BoardObject): string {
  const hw = Math.abs(o.w) / 2;
  const hh = Math.abs(o.h) / 2;
  const stroke = color(o.stroke, DEFAULT_STROKE);
  const paint = `stroke="${stroke}" stroke-width="${num(o.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"`;
  const fill = o.fill === null ? 'none' : color(o.fill, 'none');
  switch (o.type) {
    case 'rect':
      return `<rect x="${num(-hw)}" y="${num(-hh)}" width="${num(hw * 2)}" height="${num(hh * 2)}" fill="${fill}" ${paint}/>`;
    case 'ellipse':
      return `<ellipse cx="0" cy="0" rx="${num(hw)}" ry="${num(hh)}" fill="${fill}" ${paint}/>`;
    case 'line':
    case 'arrow': {
      const ax = -o.w / 2;
      const ay = -o.h / 2;
      const bx = o.w / 2;
      const by = o.h / 2;
      let d = `M${num(ax)} ${num(ay)}L${num(bx)} ${num(by)}`;
      const length = Math.hypot(bx - ax, by - ay);
      if (o.type === 'arrow' && length > 0) {
        const angle = Math.atan2(by - ay, bx - ax);
        const head = Math.min(14 + o.strokeWidth * 2, length);
        for (const side of [-1, 1]) {
          const hx = bx - head * Math.cos(angle + side * 0.45);
          const hy = by - head * Math.sin(angle + side * 0.45);
          d += `M${num(bx)} ${num(by)}L${num(hx)} ${num(hy)}`;
        }
      }
      return `<path d="${d}" fill="none" ${paint}/>`;
    }
    case 'draw': {
      const pts = drawPolyline(o);
      if (pts.length === 0) return '';
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${num(p.x)} ${num(p.y)}`).join('');
      return `<path d="${d}" fill="none" ${paint}/>`;
    }
    case 'sticky':
    case 'text': {
      const sticky = o.type === 'sticky';
      const inset = sticky ? 10 : 0;
      const body = sticky
        ? `<rect x="${num(-hw)}" y="${num(-hh)}" width="${num(hw * 2)}" height="${num(hh * 2)}" fill="${color(o.fill, DEFAULT_STICKY)}"/>`
        : '';
      const width = Math.max(0, hw * 2 - inset * 2);
      const lines = wrapText(o.text, width, (s) => s.length * o.fontSize * CHAR_WIDTH);
      const lineHeight = o.fontSize * 1.25;
      const text = lines
        .map(
          (line, i) =>
            `<tspan x="${num(-hw + inset)}" y="${num(-hh + inset + i * lineHeight)}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      const ink = sticky ? '#1e1e1e' : stroke;
      return `${body}<text font-family="${FONT}" font-size="${num(o.fontSize)}" dominant-baseline="hanging" fill="${ink}" xml:space="preserve">${text}</text>`;
    }
  }
}

/**
 * Builds a standalone SVG. Every value comes from an already validated object and is either a number
 * formatted by `num`, a hex colour matched against a strict pattern, or text passed through `escapeXml`.
 * No scripts, event attributes, links, external references or foreign content can be produced.
 */
export function exportSvg(objects: readonly BoardObject[]): string {
  const sorted = [...objects].sort((a, b) => a.z - b.z);
  const bounds = boundsOfAll(sorted) ?? { x: 0, y: 0, w: 100, h: 100 };
  const x = bounds.x - PADDING;
  const y = bounds.y - PADDING;
  const w = bounds.w + PADDING * 2;
  const h = bounds.h + PADDING * 2;
  const items = sorted
    .map((o) => {
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      const deg = (o.rotation * 180) / Math.PI;
      return `<g transform="translate(${num(cx)} ${num(cy)}) rotate(${num(deg)})">${shape(o)}</g>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${num(w)}" height="${num(h)}" viewBox="${num(x)} ${num(y)} ${num(w)} ${num(h)}">\n<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="#ffffff"/>\n${items}\n</svg>\n`;
}
