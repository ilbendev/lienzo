import { z } from 'zod';

export const OBJECT_TYPES = ['rect', 'ellipse', 'arrow', 'line', 'text', 'sticky', 'draw'] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

/** Hard caps shared by the client (to avoid creating them) and the server (to refuse them). */
export const DOC_LIMITS = {
  maxObjects: 5_000,
  maxTextLength: 2_000,
  maxDrawPoints: 2_000,
  maxCoordinate: 1_000_000,
} as const;

export const PALETTE = [
  '#1e1e1e',
  '#e03131',
  '#f08c00',
  '#2f9e44',
  '#1971c2',
  '#9c36b5',
  '#ffffff',
  '#ffd43b',
] as const;
export const DEFAULT_STROKE = '#1e1e1e';
export const DEFAULT_STICKY = '#ffd43b';

const coordinate = z.number().min(-DOC_LIMITS.maxCoordinate).max(DOC_LIMITS.maxCoordinate);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * One drawable object. Objects live in the shared document as small Y.Maps so concurrent edits to
 * different properties (moving versus recolouring) merge instead of overwriting each other.
 * Everything read back from the document is parsed with this schema: remote data is untrusted.
 *
 * Geometry: (x, y) with (w, h) describe the box before rotation. For line and arrow the sizes are
 * signed: the segment runs from (x, y) to (x + w, y + h). Rotation is in radians about the centre.
 * Freehand points are stored as flat [x0, y0, x1, y1, ...] normalised to the box (0..1).
 */
export const boardObjectSchema = z.object({
  id: z.uuid(),
  type: z.enum(OBJECT_TYPES),
  x: coordinate,
  y: coordinate,
  w: coordinate,
  h: coordinate,
  rotation: z.number().min(-1000).max(1000).default(0),
  z: z.number().min(-1e9).max(1e9).default(0),
  stroke: color.default(DEFAULT_STROKE),
  fill: color.nullable().default(null),
  strokeWidth: z.number().min(1).max(32).default(2),
  text: z.string().max(DOC_LIMITS.maxTextLength).default(''),
  fontSize: z.number().min(8).max(200).default(20),
  group: z.uuid().nullable().default(null),
  points: z
    .array(z.number().min(0).max(1))
    .max(DOC_LIMITS.maxDrawPoints * 2)
    .default([]),
});
export type BoardObject = z.infer<typeof boardObjectSchema>;

/** Returns the object, or null when the data is not a valid object (never throws). */
export function parseObject(raw: unknown): BoardObject | null {
  const result = boardObjectSchema.safeParse(raw);
  return result.success ? result.data : null;
}
