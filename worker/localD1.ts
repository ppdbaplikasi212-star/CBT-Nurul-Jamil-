import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type { D1LikeDatabase, D1LikeResult, D1LikeStatement } from './types';

function sanitizeParams(values: unknown[]): SqlValue[] {
  return values.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number' || typeof v === 'string' || v instanceof Uint8Array) return v;
    return String(v);
  });
}

export async function createLocalD1Database(
  schemaFilePath: string,
  dbFilePath: string
): Promise<D1LikeDatabase> {
  const SQL = await initSqlJs();
  const exists = fs.existsSync(dbFilePath);
  const db: Database = exists
    ? new SQL.Database(new Uint8Array(fs.readFileSync(dbFilePath)))
    : new SQL.Database();

  const persist = () => {
    try {
      const data = db.export();
      fs.writeFileSync(dbFilePath, Buffer.from(data));
    } catch (err) {
      console.error('Gagal menyimpan snapshot SQLite lokal:', err);
    }
  };

  // Always run schema.sql (uses CREATE TABLE IF NOT EXISTS & CREATE INDEX IF NOT EXISTS)
  const resolvedSchema = path.resolve(schemaFilePath);
  if (fs.existsSync(resolvedSchema)) {
    const sqlText = fs.readFileSync(resolvedSchema, 'utf-8');
    db.exec(sqlText);
    persist();
  }

  class LocalStatement implements D1LikeStatement {
    private params: SqlValue[] = [];
    constructor(private readonly query: string) {}

    bind(...values: unknown[]): D1LikeStatement {
      this.params = sanitizeParams(values);
      return this;
    }

    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const stmt = db.prepare(this.query);
      try {
        stmt.bind(this.params);
        if (stmt.step()) {
          const row = stmt.getAsObject() as Record<string, unknown>;
          return (colName ? row[colName] : row) as T;
        }
        return null;
      } finally {
        stmt.free();
      }
    }

    async all<T = Record<string, unknown>>(): Promise<D1LikeResult<T>> {
      const stmt = db.prepare(this.query);
      const results: T[] = [];
      try {
        stmt.bind(this.params);
        while (stmt.step()) {
          results.push(stmt.getAsObject() as T);
        }
        return { results, success: true };
      } finally {
        stmt.free();
      }
    }

    async run(): Promise<D1LikeResult> {
      const stmt = db.prepare(this.query);
      try {
        stmt.bind(this.params);
        stmt.step();
      } finally {
        stmt.free();
      }
      persist();
      return { results: [], success: true };
    }
  }

  return {
    prepare(query: string): D1LikeStatement {
      return new LocalStatement(query);
    },
    async batch<T = Record<string, unknown>>(statements: D1LikeStatement[]): Promise<D1LikeResult<T>[]> {
      const out: D1LikeResult<T>[] = [];
      db.exec('BEGIN TRANSACTION');
      try {
        for (const s of statements) {
          out.push((await s.run()) as D1LikeResult<T>);
        }
        db.exec('COMMIT');
        persist();
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return out;
    },
    async exec(query: string) {
      db.exec(query);
      persist();
    },
  };
}
