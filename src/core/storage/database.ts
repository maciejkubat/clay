import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  type StoreNames,
} from 'idb';

/** A finished round (US-6.3 high scores, US-6.2 statistics). */
export interface ScoreRecord {
  id?: number;
  /** Discipline / mode id, e.g. 'trap-dtl', 'skeet'. */
  discipline: string;
  venue: string;
  score: number;
  maxScore: number;
  /** ISO date-time. */
  date: string;
  /** Rounds played with assists don't count for leaderboards (T-11.3.2). */
  assisted: boolean;
}

/** A named statistic: a counter or a small aggregate (US-6.2). */
export interface StatRecord {
  key: string;
  value: number | Record<string, number>;
  updatedAt: string;
}

/** Recorded inputs plus seed, enough to replay a round deterministically (US-6.6). */
export interface ReplayRecord {
  id: string;
  createdAt: string;
  discipline: string;
  venue: string;
  seed: number;
  durationMs: number;
  inputs: Uint8Array;
}

interface ClayDB extends DBSchema {
  scores: {
    key: number;
    value: ScoreRecord;
    indexes: { 'by-mode': [string, string]; 'by-date': string };
  };
  stats: { key: string; value: StatRecord };
  replays: { key: string; value: ReplayRecord; indexes: { 'by-date': string } };
}

type UpgradeTx = IDBPTransaction<ClayDB, StoreNames<ClayDB>[], 'versionchange'>;

export const DB_NAME = 'clay';

/**
 * Schema upgrades (T-12.7.3): `DB_UPGRADES[n]` upgrades version n to n + 1, so index 0
 * creates the first version. Never edit a released step; append a new one instead.
 * DB_VERSION follows from the list.
 */
export const DB_UPGRADES: readonly DatabaseUpgrade[] = [
  // 0 -> 1: initial stores
  (db) => {
    const scores = db.createObjectStore('scores', { keyPath: 'id', autoIncrement: true });
    scores.createIndex('by-mode', ['discipline', 'venue']);
    scores.createIndex('by-date', 'date');
    db.createObjectStore('stats', { keyPath: 'key' });
    const replays = db.createObjectStore('replays', { keyPath: 'id' });
    replays.createIndex('by-date', 'createdAt');
  },
];

export const DB_VERSION = DB_UPGRADES.length;

export interface ReplayLimits {
  /** Keep at most this many replays (oldest are deleted first). Default 20. */
  maxCount?: number;
  /** Keep total input data under this many bytes. Default 25 MB. */
  maxBytes?: number;
}

/**
 * IndexedDB storage for scores, statistics and replays (T-12.7.2). Open it with
 * `openGameDatabase()`; it resolves to `undefined` where IndexedDB isn't available, and
 * callers should then carry on without saving.
 */
export class GameDatabase {
  readonly db: IDBPDatabase<ClayDB>;

  constructor(db: IDBPDatabase<ClayDB>) {
    this.db = db;
  }

  // --- Scores (US-6.3) ---

  async addScore(record: Omit<ScoreRecord, 'id'>): Promise<number> {
    return this.db.add('scores', record);
  }

  /** Best scores for a discipline and venue: highest first, earlier date wins ties. */
  async topScores(discipline: string, venue: string, limit = 10): Promise<ScoreRecord[]> {
    const all = await this.db.getAllFromIndex('scores', 'by-mode', [discipline, venue]);
    return all.sort((a, b) => b.score - a.score || a.date.localeCompare(b.date)).slice(0, limit);
  }

  // --- Statistics (US-6.2) ---

  async getStat(key: string): Promise<StatRecord['value'] | undefined> {
    return (await this.db.get('stats', key))?.value;
  }

  async putStat(key: string, value: StatRecord['value']): Promise<void> {
    await this.db.put('stats', { key, value, updatedAt: new Date().toISOString() });
  }

  /** Adds `amount` to a numeric counter, in one transaction. */
  async incrementStat(key: string, amount = 1): Promise<number> {
    const tx = this.db.transaction('stats', 'readwrite');
    const current = (await tx.store.get(key))?.value;
    const next = (typeof current === 'number' ? current : 0) + amount;
    await tx.store.put({ key, value: next, updatedAt: new Date().toISOString() });
    await tx.done;
    return next;
  }

  // --- Replays (US-6.6) ---

  /** Saves a replay, then deletes the oldest ones beyond the count/size limits. */
  async saveReplay(replay: ReplayRecord, limits: ReplayLimits = {}): Promise<void> {
    const maxCount = limits.maxCount ?? 20;
    const maxBytes = limits.maxBytes ?? 25 * 1024 * 1024;
    const tx = this.db.transaction('replays', 'readwrite');
    await tx.store.put(replay);

    const all = await tx.store.index('by-date').getAll(); // oldest first
    let count = all.length;
    let bytes = all.reduce((sum, r) => sum + r.inputs.byteLength, 0);
    for (const old of all) {
      if (count <= maxCount && bytes <= maxBytes) break;
      if (old.id === replay.id) continue; // never drop the one just saved
      await tx.store.delete(old.id);
      count--;
      bytes -= old.inputs.byteLength;
    }
    await tx.done;
  }

  /** All replays, newest first. */
  async listReplays(): Promise<ReplayRecord[]> {
    return (await this.db.getAllFromIndex('replays', 'by-date')).reverse();
  }

  async getReplay(id: string): Promise<ReplayRecord | undefined> {
    return this.db.get('replays', id);
  }

  async deleteReplay(id: string): Promise<void> {
    await this.db.delete('replays', id);
  }

  close(): void {
    this.db.close();
  }
}

export type DatabaseUpgrade = (db: IDBPDatabase<ClayDB>, tx: UpgradeTx) => void;

/**
 * Opens (and creates or upgrades) the game database. Resolves to `undefined` if IndexedDB
 * is unavailable or blocked, e.g. some private browsing modes.
 * `upgrades` defaults to DB_UPGRADES; the database version is its length.
 */
export async function openGameDatabase(
  options: { name?: string; upgrades?: readonly DatabaseUpgrade[] } = {},
): Promise<GameDatabase | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const upgrades = options.upgrades ?? DB_UPGRADES;
  try {
    const db = await openDB<ClayDB>(options.name ?? DB_NAME, upgrades.length, {
      upgrade(database, oldVersion, newVersion, tx) {
        for (let version = oldVersion; version < (newVersion ?? upgrades.length); version++) {
          upgrades[version]?.(database, tx);
        }
      },
      // Another tab wants to upgrade the schema: close so it isn't blocked
      blocking() {
        db.close();
      },
    });
    return new GameDatabase(db);
  } catch (error) {
    console.warn('[storage] IndexedDB unavailable; scores and replays will not be saved', error);
    return undefined;
  }
}
