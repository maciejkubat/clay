/** One step of a stored-data migration: converts version `from` into version `from + 1`. */
export interface Migration {
  from: number;
  /** Receives raw (untrusted) data of version `from`; returns data of version `from + 1`. */
  migrate(data: Record<string, unknown>): Record<string, unknown>;
}

export interface MigrationResult {
  data: Record<string, unknown>;
  /** Versions that were applied, e.g. [1, 2] for 1 -> 2 -> 3. */
  applied: number[];
  /** Stored data came from a newer version of the game (e.g. after a rollback). */
  fromNewerVersion: boolean;
}

/**
 * Runs the migration chain from `fromVersion` to `toVersion` (T-12.7.3).
 *
 * - Steps run in order; a missing step throws (a bug: every version bump needs a migration).
 * - Data from a newer version is returned unchanged with `fromNewerVersion`, so the caller
 *   can keep what it understands instead of wiping the player's settings.
 */
export function runMigrations(
  data: Record<string, unknown>,
  fromVersion: number,
  toVersion: number,
  migrations: readonly Migration[],
): MigrationResult {
  if (fromVersion > toVersion) return { data, applied: [], fromNewerVersion: true };

  const applied: number[] = [];
  let current = data;
  for (let version = fromVersion; version < toVersion; version++) {
    const step = migrations.find((m) => m.from === version);
    if (!step) throw new Error(`No migration from version ${version} to ${version + 1}`);
    current = step.migrate(current);
    applied.push(version);
  }
  return { data: current, applied, fromNewerVersion: false };
}

/** Checks at startup (and in tests) that the chain covers every version up to `toVersion`. */
export function validateMigrations(migrations: readonly Migration[], toVersion: number): void {
  for (let version = 1; version < toVersion; version++) {
    const steps = migrations.filter((m) => m.from === version);
    if (steps.length !== 1) {
      throw new Error(
        `Expected exactly one migration from version ${version}, found ${steps.length}`,
      );
    }
  }
  const extra = migrations.find((m) => m.from < 1 || m.from >= toVersion);
  if (extra) throw new Error(`Migration from version ${extra.from} is outside 1..${toVersion - 1}`);
}
