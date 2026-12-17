import { DEFAULT_STICKY, type BoardObject } from '@lienzo/shared';
import type { Peer } from '@lienzo/shared';
import type { EditorController } from './controller.js';
import {
  drawPolyline,
  handlePositions,
  HANDLE_NAMES,
  screenToWorld,
  worldToScreen,
  type Frame,
  type Rect,
} from './geometry.js';
import { wrapText } from './text-wrap.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const GRID = 24;

export interface RenderStats {
  drawn: number;
  total: number;
  ms: number;
}

/** Draws the scene, then the selection overlay in screen space so handles stay crisp at any zoom. */
export class Renderer {
  private readonly wrapCache = new WeakMap<BoardObject, { width: number; lines: string[] }>();
  lastStats: RenderStats = { drawn: 0, total: 0, ms: 0 };

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  render(
    controller: EditorController,
    cssWidth: number,
    cssHeight: number,
    dpr: number,
    peers: readonly Peer[] = [],
  ): void {
    const t0 = performance.now();
    const { ctx } = this;
    const cam = controller.camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, cssWidth * dpr, cssHeight * dpr);

    this.drawGrid(cssWidth, cssHeight, dpr, controller);

    const topLeft = screenToWorld(cam, { x: 0, y: 0 });
    const view: Rect = {
      x: topLeft.x,
      y: topLeft.y,
      w: cssWidth / cam.zoom,
      h: cssHeight / cam.zoom,
    };
    ctx.setTransform(dpr * cam.zoom, 0, 0, dpr * cam.zoom, dpr * cam.x, dpr * cam.y);
    let drawn = 0;
    for (const o of controller.scene.query(view)) {
      // Anything under a pixel on screen is not worth drawing.
      if (Math.max(Math.abs(o.w), Math.abs(o.h)) * cam.zoom < 1) continue;
      this.drawObject(o);
      drawn += 1;
    }
    if (controller.draft.length > 1) this.drawDraft(controller);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawOverlay(controller);
    this.drawPeers(controller, peers, cssWidth, cssHeight);
    this.lastStats = { drawn, total: controller.scene.size, ms: performance.now() - t0 };
  }

  /** Draws objects in the current transform, for exports. */
  drawObjects(objects: readonly BoardObject[]): void {
    for (const o of objects) this.drawObject(o);
  }

  private drawGrid(w: number, h: number, dpr: number, controller: EditorController): void {
    const { ctx } = this;
    const { zoom, x, y } = controller.camera;
    const step = GRID * zoom;
    if (step < 8) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#d0d0d0';
    const startX = ((x % step) + step) % step;
    const startY = ((y % step) + step) % step;
    for (let px = startX; px < w; px += step) {
      for (let py = startY; py < h; py += step) ctx.fillRect(px, py, 1.5, 1.5);
    }
  }

  private drawObject(o: BoardObject): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
    ctx.rotate(o.rotation);
    ctx.lineWidth = o.strokeWidth;
    ctx.strokeStyle = o.stroke;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const hw = Math.abs(o.w) / 2;
    const hh = Math.abs(o.h) / 2;
    switch (o.type) {
      case 'rect':
        if (o.fill) {
          ctx.fillStyle = o.fill;
          ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
        }
        ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
        break;
      case 'ellipse':
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(hw, 0.5), Math.max(hh, 0.5), 0, 0, Math.PI * 2);
        if (o.fill) {
          ctx.fillStyle = o.fill;
          ctx.fill();
        }
        ctx.stroke();
        break;
      case 'line':
      case 'arrow':
        this.drawSegment(o);
        break;
      case 'draw':
        this.drawStroke(o);
        break;
      case 'sticky':
        ctx.fillStyle = o.fill ?? DEFAULT_STICKY;
        ctx.shadowColor = 'rgba(0,0,0,0.18)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
        ctx.shadowColor = 'transparent';
        this.drawText(o, -hw + 10, -hh + 10, hw * 2 - 20, hh * 2 - 20);
        break;
      case 'text':
        this.drawText(o, -hw, -hh, hw * 2, hh * 2);
        break;
    }
    ctx.restore();
  }

  private drawSegment(o: BoardObject): void {
    const { ctx } = this;
    const ax = -o.w / 2;
    const ay = -o.h / 2;
    const bx = o.w / 2;
    const by = o.h / 2;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    if (o.type === 'arrow' && (bx !== ax || by !== ay)) {
      const angle = Math.atan2(by - ay, bx - ax);
      const head = Math.min(14 + o.strokeWidth * 2, Math.hypot(bx - ax, by - ay));
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(bx, by);
        ctx.lineTo(
          bx - head * Math.cos(angle + side * 0.45),
          by - head * Math.sin(angle + side * 0.45),
        );
      }
      ctx.stroke();
    }
  }

  private drawStroke(o: BoardObject): void {
    const pts = drawPolyline(o);
    const first = pts[0];
    if (!first) return;
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < pts.length; i += 1) {
      const p = pts[i];
      if (p) ctx.lineTo(p.x, p.y);
    }
    if (pts.length === 1) ctx.lineTo(first.x + 0.01, first.y);
    ctx.stroke();
  }

  /** User text is only ever painted with fillText: it can never become markup. */
  private drawText(o: BoardObject, x: number, y: number, width: number, height: number): void {
    if (o.text === '' || width <= 0) return;
    const { ctx } = this;
    ctx.font = `${String(o.fontSize)}px ${FONT}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = o.type === 'sticky' ? '#1e1e1e' : o.stroke;
    let cached = this.wrapCache.get(o);
    if (cached?.width !== width) {
      cached = { width, lines: wrapText(o.text, width, (s) => ctx.measureText(s).width) };
      this.wrapCache.set(o, cached);
    }
    const lineHeight = o.fontSize * 1.25;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, Math.max(height, lineHeight));
    ctx.clip();
    cached.lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineHeight));
    ctx.restore();
  }

  private drawDraft(controller: EditorController): void {
    const { ctx } = this;
    const pts = controller.draft;
    ctx.strokeStyle = controller.style.stroke;
    ctx.lineWidth = controller.style.strokeWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  }

  private drawOverlay(controller: EditorController): void {
    const { ctx } = this;
    const cam = controller.camera;
    ctx.lineWidth = 1;
    if (controller.marquee) {
      const a = worldToScreen(cam, controller.marquee);
      ctx.fillStyle = 'rgba(25,113,194,0.08)';
      ctx.strokeStyle = '#1971c2';
      ctx.fillRect(a.x, a.y, controller.marquee.w * cam.zoom, controller.marquee.h * cam.zoom);
      ctx.strokeRect(a.x, a.y, controller.marquee.w * cam.zoom, controller.marquee.h * cam.zoom);
    }
    const frame = controller.frame();
    if (!frame) return;
    this.drawFrame(controller, frame);
  }

  /** Remote cursors with their names; names are text, drawn with fillText. */
  private drawPeers(
    controller: EditorController,
    peers: readonly Peer[],
    width: number,
    height: number,
  ): void {
    const { ctx } = this;
    ctx.font = `12px ${FONT}`;
    ctx.textBaseline = 'middle';
    for (const peer of peers) {
      if (!peer.cursor) continue;
      const s = worldToScreen(controller.camera, peer.cursor);
      if (s.x < -20 || s.y < -20 || s.x > width + 20 || s.y > height + 20) continue;
      ctx.fillStyle = peer.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + 4, s.y + 16);
      ctx.lineTo(s.x + 8.5, s.y + 11);
      ctx.lineTo(s.x + 15, s.y + 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const w = ctx.measureText(peer.name).width + 10;
      ctx.fillStyle = peer.color;
      ctx.fillRect(s.x + 12, s.y + 16, w, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(peer.name, s.x + 17, s.y + 25);
    }
  }

  private drawFrame(controller: EditorController, frame: Frame): void {
    const { ctx } = this;
    const cam = controller.camera;
    const positions = handlePositions(frame, cam.zoom);
    const corner = (lx: number, ly: number) => {
      const p = worldToScreen(cam, {
        x: frame.cx + lx * Math.cos(frame.rotation) - ly * Math.sin(frame.rotation),
        y: frame.cy + lx * Math.sin(frame.rotation) + ly * Math.cos(frame.rotation),
      });
      return p;
    };
    const pts = [
      corner(-frame.w / 2, -frame.h / 2),
      corner(frame.w / 2, -frame.h / 2),
      corner(frame.w / 2, frame.h / 2),
      corner(-frame.w / 2, frame.h / 2),
    ];
    ctx.strokeStyle = '#1971c2';
    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    for (const name of HANDLE_NAMES) {
      const s = worldToScreen(cam, positions[name]);
      ctx.fillRect(s.x - 4, s.y - 4, 8, 8);
      ctx.strokeRect(s.x - 4, s.y - 4, 8, 8);
    }
    const r = worldToScreen(cam, positions.rotate);
    ctx.beginPath();
    ctx.arc(r.x, r.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
