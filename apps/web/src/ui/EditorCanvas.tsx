import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { EditorController, PointerInput } from '../editor/controller.js';
import type { PeerStore } from '../sync/peers.js';
import { Renderer } from '../editor/renderer.js';

const isEditable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.tagName === 'INPUT' ||
    t.tagName === 'TEXTAREA' ||
    t.tagName === 'SELECT' ||
    t.isContentEditable);

export function EditorCanvas({
  controller,
  peers,
  onFrame,
}: {
  controller: EditorController;
  peers: PeerStore;
  /** Called after each repaint, with the time spent drawing. */
  onFrame?: (ms: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const dirty = useRef(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const renderer = new Renderer(ctx);
    let raf = 0;
    const request = () => {
      dirty.current = true;
    };
    controller.onChange = request;
    const unsubscribe = peers.subscribe(request);
    controller.scene.onChange = () => {
      controller.pruneSelection();
      request();
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: rect.width, h: rect.height, dpr };
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      request();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const loop = () => {
      if (dirty.current) {
        dirty.current = false;
        const { w, h, dpr } = size.current;
        renderer.render(controller, w, h, dpr, peers.all());
        onFrame?.(renderer.lastStats.ms);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      controller.wheel(e.deltaY, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) return;
      const handled = controller.keyDown(
        { key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey },
        { w: size.current.w, h: size.current.h },
      );
      if (handled) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      controller.keyUp(e.key);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controller.onChange = null;
      unsubscribe();
      controller.scene.onChange = null;
    };
  }, [controller, peers, onFrame]);

  const toInput = (e: ReactPointerEvent<HTMLCanvasElement>): PointerInput => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      shift: e.shiftKey,
      button: e.button,
    };
  };

  return (
    <canvas
      ref={canvasRef}
      className="canvas"
      data-testid="canvas"
      role="application"
      aria-label="Lienzo de dibujo. Usa las herramientas de la barra o los atajos de teclado."
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus();
        controller.pointerDown(toInput(e));
      }}
      onPointerMove={(e) => {
        controller.pointerMove(toInput(e));
      }}
      onPointerUp={() => {
        controller.pointerUp();
      }}
      onPointerLeave={() => {
        controller.pointerLeave();
      }}
      onPointerCancel={() => {
        controller.pointerUp();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
      }}
    />
  );
}
