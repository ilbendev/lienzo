import { useEffect, useRef } from 'react';
import type { Actions } from '../editor/actions.js';
import type { EditorController } from '../editor/controller.js';

/** A plain textarea laid over the object. Its value is text; it is never interpreted as markup. */
export function TextEditor({
  controller,
  actions,
  id,
  onDone,
}: {
  controller: EditorController;
  actions: Actions;
  id: string;
  onDone: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const o = controller.scene.get(id);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  if (!o) return null;
  const cam = controller.camera;
  const left = Math.min(o.x, o.x + o.w) * cam.zoom + cam.x;
  const top = Math.min(o.y, o.y + o.h) * cam.zoom + cam.y;
  return (
    <textarea
      ref={ref}
      className="text-editor"
      aria-label="Texto del objeto"
      defaultValue={o.text}
      maxLength={2000}
      style={{
        left,
        top,
        width: Math.abs(o.w) * cam.zoom,
        minHeight: Math.abs(o.h) * cam.zoom,
        fontSize: o.fontSize * cam.zoom,
        transform: `rotate(${String(o.rotation)}rad)`,
      }}
      onBlur={(e) => {
        actions.setText(id, e.currentTarget.value);
        onDone();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))
          e.currentTarget.blur();
      }}
    />
  );
}
