import { sql } from 'kysely';
import { WS_TICKET_TTL_SECONDS } from '@lienzo/shared';
import type { Db } from '../db/client.js';
import { hashToken, newOpaqueToken } from '../security/tokens.js';

/** Returns a one-time ticket, or null when the user already holds too many live ones. */
export async function issueTicket(
  db: Db,
  userId: string,
  boardId: string,
  maxLive: number,
): Promise<string | null> {
  await db
    .deleteFrom('ws_tickets')
    .where('expires_at', '<', sql<Date>`now() - interval '1 minute'`)
    .execute();
  const live = await db
    .selectFrom('ws_tickets')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('user_id', '=', userId)
    .where('expires_at', '>', sql<Date>`now()`)
    .executeTakeFirstOrThrow();
  if (Number(live.n) >= maxLive) return null;
  const ticket = newOpaqueToken();
  await db
    .insertInto('ws_tickets')
    .values({
      token_hash: hashToken(ticket),
      user_id: userId,
      board_id: boardId,
      expires_at: new Date(Date.now() + WS_TICKET_TTL_SECONDS * 1000),
    })
    .execute();
  return ticket;
}

/** Atomic and single use: the DELETE either returns the row to exactly one caller or nothing. */
export async function consumeTicket(
  db: Db,
  ticket: string,
): Promise<{ userId: string; boardId: string } | null> {
  const row = await db
    .deleteFrom('ws_tickets')
    .where('token_hash', '=', hashToken(ticket))
    .where('expires_at', '>', sql<Date>`now()`)
    .returning(['user_id', 'board_id'])
    .executeTakeFirst();
  return row ? { userId: row.user_id, boardId: row.board_id } : null;
}
