import { randomBytes, randomUUID } from 'node:crypto';
import { parseObject, type BoardObject } from '@lienzo/shared';
import * as Y from 'yjs';
import { createVersion } from '../boards/versions.js';
import { hashPassword } from '../security/passwords.js';
import { createDb } from './client.js';

// Demo data for trying the app: three people, one board that already has content, one saved version.
// It refuses to run unless asked explicitly, and never touches anything but its own demo accounts.
if (process.env['NODE_ENV'] === 'production' && process.env['DEMO_SEED'] !== 'yes') {
  console.error('Refusing to seed in production. Set DEMO_SEED=yes to do it on purpose.');
  process.exit(1);
}
const url = process.env['DATABASE_URL'];
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const DEMO = [
  { key: 'ana', email: 'ana@demo.example', name: 'Ana (demo)', role: 'owner' },
  { key: 'beto', email: 'beto@demo.example', name: 'Beto (demo)', role: 'editor' },
  { key: 'carla', email: 'carla@demo.example', name: 'Carla (demo)', role: 'viewer' },
] as const;

const db = createDb(url, 2);
try {
  const existing = await db
    .selectFrom('users')
    .select(['id'])
    .where(
      'email',
      'in',
      DEMO.map((d) => d.email),
    )
    .execute();
  if (existing.length > 0) {
    if (!process.argv.includes('--reset')) {
      console.error('Demo accounts already exist. Run with --reset to replace them.');
      process.exit(1);
    }
    const ids = existing.map((u) => u.id);
    const boards = await db
      .selectFrom('board_members')
      .select('board_id')
      .where('user_id', 'in', ids)
      .where('role', '=', 'owner')
      .execute();
    if (boards.length > 0) {
      await db
        .deleteFrom('boards')
        .where(
          'id',
          'in',
          boards.map((b) => b.board_id),
        )
        .execute();
    }
    await db.deleteFrom('users').where('id', 'in', ids).execute();
  }

  // One throwaway password for all demo accounts, shown once. These are not real secrets.
  const password = `demo-${randomBytes(9).toString('base64url')}`;
  const hash = await hashPassword(password);
  const users = new Map<string, string>();
  for (const d of DEMO) {
    const row = await db
      .insertInto('users')
      .values({ email: d.email, display_name: d.name, password_hash: hash })
      .returning('id')
      .executeTakeFirstOrThrow();
    users.set(d.key, row.id);
  }

  const board = await db
    .insertInto('boards')
    .values({ name: 'Taller de producto (demo)' })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('board_members')
    .values(
      DEMO.map((d) => ({ board_id: board.id, user_id: users.get(d.key) ?? '', role: d.role })),
    )
    .execute();

  // The board content: a small flow with notes, a group and a hand-drawn underline.
  let z = 0;
  const make = (props: Record<string, unknown>): BoardObject => {
    z += 1;
    const parsed = parseObject({ id: randomUUID(), z, ...props });
    if (!parsed) throw new Error(`invalid demo object: ${JSON.stringify(props)}`);
    return parsed;
  };
  const group = randomUUID();
  const objects: BoardObject[] = [
    make({
      type: 'text',
      x: 80,
      y: 40,
      w: 520,
      h: 50,
      text: 'Lanzamiento de la versión 2',
      fontSize: 32,
    }),
    make({
      type: 'draw',
      x: 80,
      y: 92,
      w: 360,
      h: 10,
      strokeWidth: 3,
      stroke: '#e03131',
      points: [0, 0.6, 0.2, 0.2, 0.45, 0.8, 0.7, 0.3, 1, 0.5],
    }),
    make({
      type: 'rect',
      x: 80,
      y: 160,
      w: 200,
      h: 90,
      fill: '#d0ebff',
      stroke: '#1971c2',
      group,
    }),
    make({
      type: 'rect',
      x: 380,
      y: 160,
      w: 200,
      h: 90,
      fill: '#d3f9d8',
      stroke: '#2f9e44',
      group,
    }),
    make({
      type: 'rect',
      x: 680,
      y: 160,
      w: 200,
      h: 90,
      fill: '#ffec99',
      stroke: '#f08c00',
    }),
    make({ type: 'text', x: 150, y: 190, w: 100, h: 30, text: 'Idea', fontSize: 22 }),
    make({ type: 'text', x: 430, y: 190, w: 120, h: 30, text: 'Prototipo', fontSize: 22 }),
    make({ type: 'text', x: 740, y: 190, w: 100, h: 30, text: 'Pruebas', fontSize: 22 }),
    make({ type: 'arrow', x: 280, y: 205, w: 100, h: 0, strokeWidth: 3 }),
    make({ type: 'arrow', x: 580, y: 205, w: 100, h: 0, strokeWidth: 3 }),
    make({
      type: 'sticky',
      x: 80,
      y: 340,
      w: 220,
      h: 170,
      fill: '#ffd43b',
      text: 'Preguntar a Beto por el calendario de pruebas',
    }),
    make({
      type: 'sticky',
      x: 340,
      y: 340,
      w: 220,
      h: 170,
      fill: '#ffa8a8',
      text: 'Riesgo: la exportación a SVG en tableros grandes',
    }),
    make({
      type: 'sticky',
      x: 600,
      y: 340,
      w: 220,
      h: 170,
      fill: '#b2f2bb',
      text: 'Hecho: colaboración en tiempo real y modo sin conexión',
    }),
    make({
      type: 'ellipse',
      x: 900,
      y: 150,
      w: 150,
      h: 110,
      stroke: '#9c36b5',
      strokeWidth: 3,
      text: '',
    }),
    make({
      type: 'text',
      x: 905,
      y: 190,
      w: 140,
      h: 40,
      text: 'Meta',
      fontSize: 24,
      stroke: '#9c36b5',
    }),
  ];

  const doc = new Y.Doc();
  doc.transact(() => {
    const map = doc.getMap('objects');
    for (const o of objects) map.set(o.id, new Y.Map(Object.entries(o)));
  });
  await db
    .insertInto('ydoc_state')
    .values({ board_id: board.id, state: Buffer.from(Y.encodeStateAsUpdate(doc)) })
    .execute();
  await createVersion(db, {
    boardId: board.id,
    userId: users.get('ana') ?? null,
    label: 'Estado inicial de la demo',
    auto: false,
    data: Object.fromEntries(objects.map((o) => [o.id, o])),
  });

  console.log('Demo ready. Sign in with any of:');
  for (const d of DEMO) console.log(`  ${d.email}  (${d.role})`);
  console.log(`Password for all three: ${password}`);
} finally {
  await db.destroy();
}
