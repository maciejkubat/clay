import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DB_UPGRADES,
  DB_VERSION,
  openGameDatabase,
  type DatabaseUpgrade,
  type GameDatabase,
  type ReplayRecord,
} from './database';

let counter = 0;
const opened: GameDatabase[] = [];

/** A fresh database per test (fake-indexeddb keeps state for the whole file). */
async function open(upgrades?: readonly DatabaseUpgrade[], name = `clay-test-${counter++}`) {
  const db = await openGameDatabase({ name, ...(upgrades && { upgrades }) });
  if (!db) throw new Error('database did not open');
  opened.push(db);
  return db;
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function replay(id: string, createdAt: string, bytes: number): ReplayRecord {
  return {
    id,
    createdAt,
    discipline: 'trap-dtl',
    venue: 'countryside',
    seed: 1,
    durationMs: 1000,
    inputs: new Uint8Array(bytes),
  };
}

describe('GameDatabase', () => {
  it('creates the current schema version', async () => {
    const db = await open();
    expect(DB_VERSION).toBe(DB_UPGRADES.length);
    expect(db.db.version).toBe(DB_VERSION);
    expect([...db.db.objectStoreNames].sort()).toEqual(['replays', 'scores', 'stats']);
  });

  it('stores scores and returns the top scores per discipline and venue', async () => {
    const db = await open();
    const base = { discipline: 'trap-dtl', venue: 'countryside', maxScore: 25, assisted: false };
    await db.addScore({ ...base, score: 21, date: '2026-12-01T10:00:00Z' });
    await db.addScore({ ...base, score: 24, date: '2026-12-02T10:00:00Z' });
    await db.addScore({ ...base, score: 24, date: '2026-12-01T09:00:00Z' }); // earlier tie wins
    await db.addScore({ ...base, venue: 'alpine', score: 25, date: '2026-12-03T10:00:00Z' });

    const top = await db.topScores('trap-dtl', 'countryside', 2);
    expect(top.map((s) => [s.score, s.date.slice(0, 10)])).toEqual([
      [24, '2026-12-01'],
      [24, '2026-12-02'],
    ]);
    expect(top[0]!.id).toBeTypeOf('number');
  });

  it('stores and increments statistics', async () => {
    const db = await open();
    expect(await db.getStat('targets.hit')).toBeUndefined();
    expect(await db.incrementStat('targets.hit')).toBe(1);
    expect(await db.incrementStat('targets.hit', 4)).toBe(5);
    await db.putStat('hits.byStation', { s1: 4, s2: 5 });
    expect(await db.getStat('hits.byStation')).toEqual({ s1: 4, s2: 5 });
  });

  it('saves replays newest first and prunes the oldest beyond the limits', async () => {
    const db = await open();
    await db.saveReplay(replay('a', '2026-12-01T00:00:00Z', 100), { maxCount: 2 });
    await db.saveReplay(replay('b', '2026-12-02T00:00:00Z', 100), { maxCount: 2 });
    await db.saveReplay(replay('c', '2026-12-03T00:00:00Z', 100), { maxCount: 2 });
    expect((await db.listReplays()).map((r) => r.id)).toEqual(['c', 'b']);

    // Size limit: a big new replay pushes out older ones, but is itself kept
    await db.saveReplay(replay('d', '2026-12-04T00:00:00Z', 500), { maxCount: 10, maxBytes: 550 });
    expect((await db.listReplays()).map((r) => r.id)).toEqual(['d']);

    const loaded = await db.getReplay('d');
    expect(loaded?.inputs.byteLength).toBe(500);
    await db.deleteReplay('d');
    expect(await db.listReplays()).toEqual([]);
  });

  it('upgrades an existing database without losing data (T-12.7.3)', async () => {
    const name = `clay-upgrade-${counter++}`;
    const v1 = await open(DB_UPGRADES.slice(0, 1), name);
    await v1.incrementStat('rounds', 3);
    v1.close();

    // A hypothetical v2 adds an index to scores and a new store
    const v2Upgrades: DatabaseUpgrade[] = [
      ...DB_UPGRADES.slice(0, 1),
      (db, tx) => {
        tx.objectStore('scores').createIndex('by-score' as never, 'score');
        db.createObjectStore('achievements' as never, { keyPath: 'id' });
      },
    ];
    const v2 = await open(v2Upgrades, name);
    expect(v2.db.version).toBe(2);
    expect(v2.db.objectStoreNames.contains('achievements' as never)).toBe(true);
    expect(await v2.getStat('rounds')).toBe(3);
  });
});
