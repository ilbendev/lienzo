import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';

/** Top-level names inside the shared Yjs document. */
export const DOC_KEYS = { objects: 'objects' } as const;

export const WS_PATH = '/ws';
export const WS_TICKET_TTL_SECONDS = 30;

/** WebSocket close codes. 4xxx are application specific. */
export const WS_CLOSE = {
  unauthorized: 4401,
  forbidden: 4403,
  tooManyConnections: 4429,
  badMessage: 1007,
  policy: 1008,
  tooBig: 1009,
  overloaded: 1013,
} as const;

/** Frame layout: varuint message type, then a type-specific body. Only binary frames after login. */
export const MESSAGE = { sync: 0, awareness: 1 } as const;
const SYNC = { step1: 0, step2: 1, update: 2 } as const;

export type SyncKind = 'step1' | 'step2' | 'update';
export type DecodedMessage =
  | { kind: 'sync'; sync: SyncKind; payload: Uint8Array }
  | { kind: 'awareness'; payload: Uint8Array };

const SYNC_KINDS: readonly SyncKind[] = ['step1', 'step2', 'update'];

function encodeSync(sync: number, payload: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE.sync);
  encoding.writeVarUint(encoder, sync);
  encoding.writeVarUint8Array(encoder, payload);
  return encoding.toUint8Array(encoder);
}

export const encodeSyncStep1 = (stateVector: Uint8Array): Uint8Array =>
  encodeSync(SYNC.step1, stateVector);
export const encodeSyncStep2 = (update: Uint8Array): Uint8Array => encodeSync(SYNC.step2, update);
export const encodeUpdate = (update: Uint8Array): Uint8Array => encodeSync(SYNC.update, update);

/** Throws on anything malformed or unknown; callers close the connection with 1007. */
export function decodeMessage(data: Uint8Array): DecodedMessage {
  const decoder = decoding.createDecoder(data);
  const type = decoding.readVarUint(decoder);
  if (type === MESSAGE.sync) {
    const kind = SYNC_KINDS[decoding.readVarUint(decoder)];
    if (!kind) throw new Error('unknown sync message');
    const payload = decoding.readVarUint8Array(decoder);
    if (decoding.hasContent(decoder)) throw new Error('trailing bytes');
    return { kind: 'sync', sync: kind, payload };
  }
  if (type === MESSAGE.awareness) {
    return { kind: 'awareness', payload: decoding.readVarUint8Array(decoder) };
  }
  throw new Error('unknown message type');
}
