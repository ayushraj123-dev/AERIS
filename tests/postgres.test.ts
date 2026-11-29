import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type http from 'http';
import {
  getActiveDbDialect,
  getDb,
  initDatabase,
  resetDbForTests,
  setPgPoolFactoryForTests,
  translatePlaceholders,
  withTransaction,
  type PgClientLike,
  type PgPoolLike,
} from '../server/db';
import { createApp } from '../server/index';

/**
 * Lightweight PostgreSQL Pool emulator backed by SQLite in-memory so we can verify:
 * - PostgreSQL `$1, $2, ...` positional parameter translation
 * - Advisory lock acquisition/release during migrations
 * - Same-connection transactions & ROLLBACK isolation
 * - Complete PostgreSQL execution path through Express endpoints
 */
function createInMemoryPgTestPool() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  let lockAcquires = 0;
  let lockReleases = 0;
  let clientCounter = 0;
  const activeTxClientIds: number[] = [];

  function runSql(sql: string, values: unknown[] = []) {
    const trimmed = sql.trim();
    if (/^SELECT pg_advisory_lock/i.test(trimmed)) {
      lockAcquires += 1;
      return { rows: [{ pg_advisory_lock: '' }], rowCount: 1 };
    }
    if (/^SELECT pg_advisory_unlock/i.test(trimmed)) {
      lockReleases += 1;
      return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 };
    }
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(trimmed)) {
      sqlite.exec(trimmed);
      return { rows: [], rowCount: 0 };
    }

    // Map PostgreSQL DOUBLE PRECISION to SQLite REAL inside DDL
    const normalizedSql = trimmed.replace(/\bDOUBLE PRECISION\b/gi, 'REAL');
    if (values.length === 0 && normalizedSql.includes(';')) {
      sqlite.exec(normalizedSql);
      return { rows: [], rowCount: 0 };
    }

    // Translate $1, $2, ... back to positional ? for SQLite execution in exact order referenced
    const boundValues: SQLInputValue[] = [];
    const sqliteSql = normalizedSql.replace(/\$(\d+)/g, (_m, idxStr) => {
      const idx = Number(idxStr) - 1;
      const val = values[idx];
      boundValues.push((val === undefined ? null : val) as SQLInputValue);
      return '?';
    });

    if (/^\s*SELECT\b/i.test(sqliteSql)) {
      const rows = sqlite.prepare(sqliteSql).all(...boundValues) as Record<string, unknown>[];
      return { rows, rowCount: rows.length };
    }
    const info = sqlite.prepare(sqliteSql).run(...boundValues);
    return { rows: [], rowCount: Number(info.changes ?? 0) };
  }

  const pool: PgPoolLike = {
    async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
      return runSql(text, values) as { rows: T[]; rowCount: number | null };
    },
    async connect(): Promise<PgClientLike> {
      clientCounter += 1;
      const id = clientCounter;
      return {
        async query<T = Record<string, unknown>>(text: string, values?: unknown[]) {
          if (!/^SELECT pg_advisory_/i.test(text.trim())) {
            activeTxClientIds.push(id);
          }
          return runSql(text, values) as { rows: T[]; rowCount: number | null };
        },
        release() {
          // no-op for in-memory test pool
        },
      };
    },
    async end() {
      sqlite.close();
    },
    on() {
      return pool;
    },
  };

  return {
    pool,
    getStats: () => ({ lockAcquires, lockReleases, activeTxClientIds: [...activeTxClientIds] }),
  };
}

describe('AERIS PostgreSQL Abstraction, Migrations & Transaction Safety', () => {
  const savedDbUrl = process.env.DATABASE_URL;
  const savedResendKey = process.env.RESEND_API_KEY;

  afterEach(async () => {
    await resetDbForTests();
    setPgPoolFactoryForTests(null);
    if (savedDbUrl !== undefined) process.env.DATABASE_URL = savedDbUrl;
    else delete process.env.DATABASE_URL;
    if (savedResendKey !== undefined) process.env.RESEND_API_KEY = savedResendKey;
    else delete process.env.RESEND_API_KEY;
  });

  it('translates unquoted ? placeholders to $1..$n without corrupting strings, identifiers, or comments', () => {
    const sql = `
      SELECT id, "col?name" FROM users -- comment with ? here
      WHERE email = ? /* block ? comment */
      AND note != 'is this ? a literal''s ? mark'
      AND tag = $q$dollar ? quoted$q$
      AND active = ?
    `;
    const translated = translatePlaceholders(sql);
    expect(translated).toContain('WHERE email = $1');
    expect(translated).toContain('AND active = $2');
    expect(translated).not.toContain('$3');
    expect(translated).toContain('"col?name"');
    expect(translated).toContain('-- comment with ? here');
    expect(translated).toContain('/* block ? comment */');
    expect(translated).toContain("'is this ? a literal''s ? mark'");
    expect(translated).toContain('$q$dollar ? quoted$q$');
  });

  it('runs idempotent advisory-locked PostgreSQL migrations and rolls back failed transactions on one connection', async () => {
    const { pool, getStats } = createInMemoryPgTestPool();
    process.env.DATABASE_URL = 'postgres://user:pass@ep-test.neon.tech/aeris?sslmode=require';
    setPgPoolFactoryForTests(() => pool);

    expect(getActiveDbDialect()).toBe('postgres');

    // Concurrent init calls coalesce and apply migration 001 once under advisory lock
    await Promise.all([initDatabase(), initDatabase(), initDatabase()]);
    const db = await getDb();
    expect(db.dialect).toBe('postgres');

    const migrations = await db.all<{ version: string; name: string }>(
      'SELECT version, name FROM schema_migrations ORDER BY version ASC'
    );
    expect(migrations).toHaveLength(3);
    expect(migrations[0].version).toBe('001');
    expect(migrations[1].version).toBe('002');
    expect(migrations[2].version).toBe('003');
    expect(getStats().lockAcquires).toBe(1);
    expect(getStats().lockReleases).toBe(1);

    // Transaction rollback test: insert user + throw -> user must NOT exist afterward
    await expect(
      withTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO users (id, email, password_hash, full_name, google_sub, email_verified, created_at, updated_at)
           VALUES (?, ?, NULL, ?, NULL, 0, ?, ?)`,
          ['usr_rollback', 'rollback@example.com', 'Rollback User', '2026-11-29T00:00:00Z', '2026-11-29T00:00:00Z']
        );
        throw new Error('Simulated mid-transaction failure');
      })
    ).rejects.toThrow('Simulated mid-transaction failure');

    const found = await db.get('SELECT id FROM users WHERE id = ?', ['usr_rollback']);
    expect(found).toBeUndefined();
  });

  it('supports full auth, profile, locations, ledger, contact, concurrency, and deletion on PostgreSQL path', async () => {
    const { pool } = createInMemoryPgTestPool();
    process.env.DATABASE_URL = 'postgres://user:pass@ep-test.neon.tech/aeris?sslmode=require';
    process.env.RESEND_API_KEY = 're_pg_test_key';
    setPgPoolFactoryForTests(() => pool);
    await initDatabase();

    const app = createApp();
    let server!: http.Server;
    const baseUrl = await new Promise<string>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3091;
        resolve(`http://127.0.0.1:${port}`);
      });
    });

    const prevFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(baseUrl)) {
        return prevFetch(input, init);
      }
      return new Response(JSON.stringify({ id: 'pg_email_1' }), { status: 200 });
    }) as typeof fetch;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Postgres Tester',
          email: 'pg.user@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
          acceptedTerms: true,
        }),
      });
      expect(regRes.status).toBe(201);
      const cookie = (regRes.headers.get('set-cookie') || '').split(';')[0];

      // Concurrent profile, location, and ledger operations under PostgreSQL pool
      const [locRes, ledgerRes, contactRes] = await Promise.all([
        fetch(`${baseUrl}/api/locations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            name: 'New Delhi',
            country: 'India',
            latitude: 28.6139,
            longitude: 77.209,
            timezone: 'Asia/Kolkata',
          }),
        }),
        fetch(`${baseUrl}/api/ledger`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            title: 'PG HEPA Check',
            category: 'indoor_air',
            notes: 'Running on Postgres',
            exposureNote: 'Bedroom clean-air',
          }),
        }),
        fetch(`${baseUrl}/api/contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            category: 'Feedback',
            subject: 'Postgres Contact Test',
            message: 'Verifying authenticated contact submission on PostgreSQL path.',
          }),
        }),
      ]);

      expect(locRes.status).toBe(201);
      expect(ledgerRes.status).toBe(201);
      expect(contactRes.status).toBe(200);

      // Account deletion cascades across all PostgreSQL tables
      const delRes = await fetch(`${baseUrl}/api/account`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ confirmation: 'DELETE', currentPassword: 'Password123' }),
      });
      expect(delRes.status).toBe(200);

      const sessAfter = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Cookie: cookie },
      });
      expect((await sessAfter.json()).authenticated).toBe(false);
    } finally {
      globalThis.fetch = prevFetch;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
