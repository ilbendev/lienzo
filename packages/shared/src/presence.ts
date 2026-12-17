import * as encoding from 'lib0/encoding';
import { z } from 'zod';
import { DOC_LIMITS, PALETTE } from './objects.js';
import { MESSAGE } from './realtime.js';

/** Presence frames are tiny; anything bigger is hostile or broken. */
export const MAX_PRESENCE_BYTES = 512;
export const MAX_NAME_LENGTH = 40;

const coordinate = z.number().min(-DOC_LIMITS.maxCoordinate).max(DOC_LIMITS.maxCoordinate);
const colorSchema = z.enum(PALETTE as unknown as [string, ...string[]]);
const cursorSchema = z.strictObject({ x: coordinate, y: coordinate }).nullable();

/** What a client may say about itself. Identity is never part of it: the server stamps that. */
export const clientPresenceSchema = z.strictObject({ color: colorSchema, cursor: cursorSchema });
export type ClientPresence = z.infer<typeof clientPresenceSchema>;

const nameSchema = z
  .string()
  .min(1)
  .max(MAX_NAME_LENGTH)
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\u0000-\u001f\u007f]+$/);

const peerSchema = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  userId: z.uuid(),
  name: nameSchema,
  color: colorSchema,
  cursor: cursorSchema,
});
export type Peer = z.infer<typeof peerSchema>;

export const serverPresenceSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('snapshot'), peers: z.array(peerSchema).max(100) }),
  z.strictObject({ t: z.literal('state'), peer: peerSchema }),
  z.strictObject({ t: z.literal('leave'), id: peerSchema.shape.id }),
]);
export type ServerPresence = z.infer<typeof serverPresenceSchema>;

/** Names come from the database; trim and cap them so a long or odd one cannot break the schema. */
export function sanitizeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return (cleaned || 'Anónimo').slice(0, MAX_NAME_LENGTH);
}

export function encodePresence(value: ClientPresence | ServerPresence): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE.awareness);
  encoding.writeVarUint8Array(encoder, new TextEncoder().encode(JSON.stringify(value)));
  return encoding.toUint8Array(encoder);
}

function parsePayload<T>(payload: Uint8Array, schema: z.ZodType<T>): T | null {
  if (payload.byteLength > MAX_PRESENCE_BYTES) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
    const result = schema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Returns null for anything that is not exactly a valid client presence. */
export const parseClientPresence = (payload: Uint8Array): ClientPresence | null =>
  parsePayload(payload, clientPresenceSchema);

/** The server's messages can be large (a snapshot), so the cap is higher. */
export function parseServerPresence(payload: Uint8Array): ServerPresence | null {
  if (payload.byteLength > MAX_PRESENCE_BYTES * 101) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
    const result = serverPresenceSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
