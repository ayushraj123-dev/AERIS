import fs from 'fs';
import path from 'path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { Pool, type PoolConfig } from 'pg';
import { PROJECT_ROOT } from './env.js';

export type DbDialect = 'postgres' | 'sqlite';
export type DbParam = string | number | boolean | null | undefined;

export interface DbClient {
  readonly dialect: DbDialect;
  get<T = Record<string, unknown>>(sql: string, params?: DbParam[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params?: DbParam[]): Promise<T[]>;
  run(sql: string, params?: DbParam[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

export interface PgPoolLike {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
  on?(event: string, listener: (err: Error) => void): unknown;
}

export interface PgClientLike {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
  release(): void;
}

interface MigrationDefinition {
  version: string;
  name: string;
  sqliteSql: string;
  postgresSql: string;
}

const PG_MIGRATION_LOCK_ID = 748291034;

const MIGRATIONS: MigrationDefinition[] = [
  {
    version: '001',
    name: 'initial_aeris_auth_and_user_data',
    sqliteSql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        full_name TEXT NOT NULL,
        google_sub TEXT UNIQUE,
        email_verified INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        remember_me INTEGER NOT NULL DEFAULT 1,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS auth_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK(purpose IN ('email_verify', 'password_reset')),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, purpose);

      CREATE TABLE IF NOT EXISTS profiles (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        avatar_data_url TEXT,
        preferred_location_json TEXT,
        aqi_scale TEXT NOT NULL DEFAULT 'us_aqi',
        temperature_unit TEXT NOT NULL DEFAULT 'celsius',
        wind_unit TEXT NOT NULL DEFAULT 'kmh',
        theme_preference TEXT NOT NULL DEFAULT 'kinetic_light',
        notifications_json TEXT NOT NULL,
        privacy_json TEXT NOT NULL,
        onboarding_completed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_locations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        region TEXT,
        country TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        timezone TEXT NOT NULL,
        location_source TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_saved_locations_user ON saved_locations(user_id);

      CREATE TABLE IF NOT EXISTS family_contexts (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS impact_ledger_entries (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        timestamp TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        notes TEXT NOT NULL,
        transport_comparison_json TEXT,
        exposure_note TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_user_time ON impact_ledger_entries(user_id, timestamp DESC);

      CREATE TABLE IF NOT EXISTS user_module_preferences (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        planner_prefs_json TEXT NOT NULL,
        simulator_prefs_json TEXT NOT NULL,
        indoor_prefs_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
    postgresSql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        full_name TEXT NOT NULL,
        google_sub TEXT UNIQUE,
        email_verified INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        remember_me INTEGER NOT NULL DEFAULT 1,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS auth_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK(purpose IN ('email_verify', 'password_reset')),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, purpose);

      CREATE TABLE IF NOT EXISTS profiles (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        avatar_data_url TEXT,
        preferred_location_json TEXT,
        aqi_scale TEXT NOT NULL DEFAULT 'us_aqi',
        temperature_unit TEXT NOT NULL DEFAULT 'celsius',
        wind_unit TEXT NOT NULL DEFAULT 'kmh',
        theme_preference TEXT NOT NULL DEFAULT 'kinetic_light',
        notifications_json TEXT NOT NULL,
        privacy_json TEXT NOT NULL,
        onboarding_completed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS saved_locations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        region TEXT,
        country TEXT NOT NULL,
        latitude DOUBLE PRECISION NOT NULL,
        longitude DOUBLE PRECISION NOT NULL,
        timezone TEXT NOT NULL,
        location_source TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_saved_locations_user ON saved_locations(user_id);

      CREATE TABLE IF NOT EXISTS family_contexts (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS impact_ledger_entries (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        timestamp TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        notes TEXT NOT NULL,
        transport_comparison_json TEXT,
        exposure_note TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ledger_user_time ON impact_ledger_entries(user_id, timestamp DESC);

      CREATE TABLE IF NOT EXISTS user_module_preferences (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        planner_prefs_json TEXT NOT NULL,
        simulator_prefs_json TEXT NOT NULL,
        indoor_prefs_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: '002',
    name: 'provider_cache_tables',
    sqliteSql: `
      CREATE TABLE IF NOT EXISTS provider_response_cache (
        cache_key TEXT PRIMARY KEY,
        provider TEXT NOT NULL CHECK(provider IN ('open_meteo_aq', 'open_meteo_weather', 'openaq', 'xkdr', 'geocode', 'radar')),
        data_type TEXT NOT NULL,
        coord_key TEXT,
        payload_json TEXT NOT NULL,
        observed_at TEXT,
        fetched_at TEXT NOT NULL,
        fresh_until TEXT NOT NULL,
        stale_until TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_provider_cache_stale ON provider_response_cache(stale_until);
      CREATE INDEX IF NOT EXISTS idx_provider_cache_provider ON provider_response_cache(provider, coord_key);
    `,
    postgresSql: `
      CREATE TABLE IF NOT EXISTS provider_response_cache (
        cache_key TEXT PRIMARY KEY,
        provider TEXT NOT NULL CHECK(provider IN ('open_meteo_aq', 'open_meteo_weather', 'openaq', 'xkdr', 'geocode', 'radar')),
        data_type TEXT NOT NULL,
        coord_key TEXT,
        payload_json TEXT NOT NULL,
        observed_at TEXT,
        fetched_at TEXT NOT NULL,
        fresh_until TEXT NOT NULL,
        stale_until TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_provider_cache_stale ON provider_response_cache(stale_until);
      CREATE INDEX IF NOT EXISTS idx_provider_cache_provider ON provider_response_cache(provider, coord_key);
    `,
  },
  {
    version: '003',
    name: 'met_no_weather_and_circuit_state',
    sqliteSql: `
      CREATE TABLE IF NOT EXISTS provider_response_cache_v3 (
        cache_key TEXT PRIMARY KEY,
        provider TEXT NOT NULL CHECK(provider IN ('open_meteo_aq', 'open_meteo_weather', 'met_no_weather', 'openaq', 'xkdr', 'geocode', 'radar')),
        data_type TEXT NOT NULL,
        coord_key TEXT,
        payload_json TEXT NOT NULL,
        observed_at TEXT,
        fetched_at TEXT NOT NULL,
        fresh_until TEXT NOT NULL,
        stale_until TEXT NOT NULL
      );
      INSERT OR IGNORE INTO provider_response_cache_v3 (cache_key, provider, data_type, coord_key, payload_json, observed_at, fetched_at, fresh_until, stale_until)
      SELECT cache_key, provider, data_type, coord_key, payload_json, observed_at, fetched_at, fresh_until, stale_until FROM provider_response_cache;
      DROP TABLE provider_response_cache;
      ALTER TABLE provider_response_cache_v3 RENAME TO provider_response_cache;
      CREATE INDEX IF NOT EXISTS idx_provider_cache_stale ON provider_response_cache(stale_until);
      CREATE INDEX IF NOT EXISTS idx_provider_cache_provider ON provider_response_cache(provider, coord_key);

      CREATE TABLE IF NOT EXISTS provider_circuit_state (
        provider TEXT PRIMARY KEY,
        cooldown_until TEXT,
        last_error_category TEXT,
        last_error_message TEXT,
        updated_at TEXT NOT NULL
      );
    `,
    postgresSql: `
      CREATE TABLE IF NOT EXISTS provider_response_cache_v3 (
        cache_key TEXT PRIMARY KEY,
        provider TEXT NOT NULL CHECK(provider IN ('open_meteo_aq', 'open_meteo_weather', 'met_no_weather', 'openaq', 'xkdr', 'geocode', 'radar')),
        data_type TEXT NOT NULL,
        coord_key TEXT,
        payload_json TEXT NOT NULL,
        observed_at TEXT,
        fetched_at TEXT NOT NULL,
        fresh_until TEXT NOT NULL,
        stale_until TEXT NOT NULL
      );
      INSERT INTO provider_response_cache_v3 (cache_key, provider, data_type, coord_key, payload_json, observed_at, fetched_at, fresh_until, stale_until)
      SELECT cache_key, provider, data_type, coord_key, payload_json, observed_at, fetched_at, fresh_until, stale_until FROM provider_response_cache;
      DROP TABLE provider_response_cache;
      ALTER TABLE provider_response_cache_v3 RENAME TO provider_response_cache;
      CREATE INDEX IF NOT EXISTS idx_provider_cache_stale ON provider_response_cache(stale_until);
      CREATE INDEX IF NOT EXISTS idx_provider_cache_provider ON provider_response_cache(provider, coord_key);

      CREATE TABLE IF NOT EXISTS provider_circuit_state (
        provider TEXT PRIMARY KEY,
        cooldown_until TEXT,
        last_error_category TEXT,
        last_error_message TEXT,
        updated_at TEXT NOT NULL
      );
    `,
  },
];

/**
 * Translates unquoted `?` placeholders to PostgreSQL `$1, $2, ...` positional parameters,
 * preserving `?` inside single-quoted literals, double-quoted identifiers, dollar quotes, and comments.
 */
export function translatePlaceholders(sql: string): string {
  let out = '';
  let paramIndex = 1;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-quoted string literal (with '' escape)
    if (ch === "'") {
      out += ch;
      i += 1;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += sql[i + 1];
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Double-quoted identifier (with "" escape)
    if (ch === '"') {
      out += ch;
      i += 1;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === '"' && sql[i + 1] === '"') {
          out += sql[i + 1];
          i += 2;
          continue;
        }
        if (sql[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Line comment --
    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') {
        out += sql[i];
        i += 1;
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      out += '/*';
      i += 2;
      while (i < sql.length) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          out += '*/';
          i += 2;
          break;
        }
        out += sql[i];
        i += 1;
      }
      continue;
    }

    // Dollar-quoted literal $tag$...$tag$
    if (ch === '$') {
      const match = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (match) {
        const tag = match[0];
        const endIdx = sql.indexOf(tag, i + tag.length);
        if (endIdx !== -1) {
          out += sql.slice(i, endIdx + tag.length);
          i = endIdx + tag.length;
          continue;
        }
      }
    }

    if (ch === '?') {
      out += `$${paramIndex}`;
      paramIndex += 1;
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function normalizeParams(params: DbParam[] = []): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

function wrapSqlite(db: DatabaseSync): DbClient {
  return {
    dialect: 'sqlite',
    async get<T>(sql: string, params: DbParam[] = []): Promise<T | undefined> {
      return db.prepare(sql).get(...normalizeParams(params)) as T | undefined;
    },
    async all<T>(sql: string, params: DbParam[] = []): Promise<T[]> {
      return db.prepare(sql).all(...normalizeParams(params)) as T[];
    },
    async run(sql: string, params: DbParam[] = []): Promise<{ changes: number }> {
      const info = db.prepare(sql).run(...normalizeParams(params));
      return { changes: Number(info.changes ?? 0) };
    },
    async exec(sql: string): Promise<void> {
      db.exec(sql);
    },
  };
}

function wrapPostgresQueryable(queryable: {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}): DbClient {
  return {
    dialect: 'postgres',
    async get<T>(sql: string, params: DbParam[] = []): Promise<T | undefined> {
      const res = await queryable.query<T>(translatePlaceholders(sql), normalizeParams(params));
      return res.rows[0];
    },
    async all<T>(sql: string, params: DbParam[] = []): Promise<T[]> {
      const res = await queryable.query<T>(translatePlaceholders(sql), normalizeParams(params));
      return res.rows;
    },
    async run(sql: string, params: DbParam[] = []): Promise<{ changes: number }> {
      const res = await queryable.query(translatePlaceholders(sql), normalizeParams(params));
      return { changes: Number(res.rowCount ?? 0) };
    },
    async exec(sql: string): Promise<void> {
      await queryable.query(sql);
    },
  };
}

let sqliteInstance: DatabaseSync | null = null;
let activeSqlitePath: string | null = null;
let pgPool: PgPoolLike | null = null;
let activePgUrl: string | null = null;
let initPromise: Promise<void> | null = null;
let customPgPoolFactory: ((connectionString: string) => PgPoolLike) | null = null;

export function setPgPoolFactoryForTests(
  factory: ((connectionString: string) => PgPoolLike) | null
): void {
  customPgPoolFactory = factory;
}

export function getActiveDbDialect(): DbDialect {
  return process.env.DATABASE_URL?.trim() ? 'postgres' : 'sqlite';
}

function resolveSqlitePath(): string {
  const configured = process.env.AERIS_DB_PATH?.trim();
  if (configured) {
    if (configured === ':memory:') return ':memory:';
    return path.isAbsolute(configured) ? configured : path.resolve(PROJECT_ROOT, configured);
  }
  return path.join(PROJECT_ROOT, 'data', 'aeris.db');
}

function buildPgPoolConfig(connectionString: string): PoolConfig {
  let ssl: PoolConfig['ssl'] = { rejectUnauthorized: true };
  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (sslMode === 'disable' || (isLocalHost && sslMode !== 'require')) {
      ssl = false;
    }
  } catch {
    // Keep strict TLS default if URL parsing fails
  }

  return {
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl,
  };
}

function getOrCreatePgPool(): PgPoolLike {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (pgPool && activePgUrl === url) {
    return pgPool;
  }
  if (pgPool) {
    void pgPool.end().catch(() => undefined);
  }
  const pool: PgPoolLike = customPgPoolFactory
    ? customPgPoolFactory(url)
    : new Pool(buildPgPoolConfig(url));

  pool.on?.('error', () => {
    console.warn('[AERIS DB] Idle PostgreSQL client error.');
  });

  pgPool = pool;
  activePgUrl = url;
  return pool;
}

function getOrCreateSqlite(): DatabaseSync {
  const targetPath = resolveSqlitePath();
  if (sqliteInstance && activeSqlitePath === targetPath) {
    return sqliteInstance;
  }
  if (sqliteInstance) {
    try {
      sqliteInstance.close();
    } catch {
      // ignore close error
    }
  }
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  sqliteInstance = db;
  activeSqlitePath = targetPath;
  return db;
}

async function runMigrationsPostgres(pool: PgPoolLike): Promise<void> {
  const client = await pool.connect();
  const wrapped = wrapPostgresQueryable(client);
  let locked = false;
  try {
    await client.query('SELECT pg_advisory_lock($1)', [PG_MIGRATION_LOCK_ID]);
    locked = true;

    await wrapped.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = await wrapped.all<{ version: string }>(
      'SELECT version FROM schema_migrations'
    );
    const applied = new Set(appliedRows.map((r) => r.version));

    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      await client.query('BEGIN');
      try {
        await wrapped.exec(migration.postgresSql);
        await wrapped.run(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
          [migration.version, migration.name, new Date().toISOString()]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      }
    }
  } finally {
    if (locked) {
      await client.query('SELECT pg_advisory_unlock($1)', [PG_MIGRATION_LOCK_ID]).catch(() => undefined);
    }
    client.release();
  }
}

async function runMigrationsSqlite(db: DatabaseSync): Promise<void> {
  const wrapped = wrapSqlite(db);
  await wrapped.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = await wrapped.all<{ version: string }>(
    'SELECT version FROM schema_migrations'
  );
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sqliteSql);
      await wrapped.run(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()]
      );
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw err;
    }
  }
}

/**
 * Initializes the configured database (PostgreSQL when DATABASE_URL is set, else SQLite)
 * and runs idempotent schema migrations. Throws on failure so the server does not run half-migrated.
 */
export async function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (getActiveDbDialect() === 'postgres') {
      const pool = getOrCreatePgPool();
      await runMigrationsPostgres(pool);
    } else {
      const sqlite = getOrCreateSqlite();
      await runMigrationsSqlite(sqlite);
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

/**
 * Returns an initialized async DbClient for the active database dialect.
 */
export async function getDb(): Promise<DbClient> {
  await initDatabase();
  if (getActiveDbDialect() === 'postgres') {
    return wrapPostgresQueryable(getOrCreatePgPool());
  }
  return wrapSqlite(getOrCreateSqlite());
}

/**
 * Executes a callback inside an atomic transaction bound to a single connection.
 */
export async function withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
  await initDatabase();

  if (getActiveDbDialect() === 'postgres') {
    const pool = getOrCreatePgPool();
    const client: PgClientLike = await pool.connect();
    const tx = wrapPostgresQueryable(client);
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  const sqlite = getOrCreateSqlite();
  const tx = wrapSqlite(sqlite);
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn(tx);
    sqlite.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      sqlite.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

/**
 * Closes and resets active database connections (intended for test suites).
 */
export async function resetDbForTests(): Promise<void> {
  initPromise = null;
  if (sqliteInstance) {
    try {
      sqliteInstance.close();
    } catch {
      // ignore
    }
    sqliteInstance = null;
    activeSqlitePath = null;
  }
  if (pgPool) {
    try {
      await pgPool.end();
    } catch {
      // ignore
    }
    pgPool = null;
    activePgUrl = null;
  }
}
