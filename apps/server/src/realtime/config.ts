import { DOC_LIMITS } from '@lienzo/shared';

export interface RealtimeLimits {
  /** Minimum gap between automatic snapshots of one board, in seconds. */
  autoVersionGapSeconds: number;
  /** Largest single WebSocket frame, in bytes. Larger frames close the connection (1009). */
  maxMessageBytes: number;
  /** Largest total document (persisted state plus updates since), in bytes. */
  maxDocBytes: number;
  maxObjects: number;
  /** Sustained messages per second per connection, and the burst allowed on top. */
  messagesPerSecond: number;
  messageBurst: number;
  connectionsPerUser: number;
  connectionsPerIp: number;
  connectionsPerBoard: number;
  /** Time a new socket has to present its ticket. */
  authTimeoutMs: number;
  heartbeatMs: number;
  idleTimeoutMs: number;
  /** How often membership is re-checked against the database for open connections. */
  revalidateMs: number;
  flushMs: number;
  compactEveryUpdates: number;
  compactIntervalMs: number;
  /** A client that lets this much data pile up unread is disconnected. */
  maxBufferedBytes: number;
  /** Rejected writes from a read-only connection tolerated before it is dropped. */
  maxViolations: number;
  maxLiveTicketsPerUser: number;
}

export const DEFAULT_LIMITS: RealtimeLimits = {
  autoVersionGapSeconds: 600,
  maxMessageBytes: 1024 * 1024,
  maxDocBytes: 16 * 1024 * 1024,
  maxObjects: DOC_LIMITS.maxObjects,
  messagesPerSecond: 60,
  messageBurst: 120,
  connectionsPerUser: 10,
  connectionsPerIp: 30,
  connectionsPerBoard: 100,
  authTimeoutMs: 5_000,
  heartbeatMs: 15_000,
  idleTimeoutMs: 10 * 60_000,
  revalidateMs: 5_000,
  flushMs: 200,
  compactEveryUpdates: 500,
  compactIntervalMs: 5 * 60_000,
  maxBufferedBytes: 8 * 1024 * 1024,
  maxViolations: 20,
  maxLiveTicketsPerUser: 20,
};
