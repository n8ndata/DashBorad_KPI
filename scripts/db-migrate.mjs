#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getPool, closePool } = require('../lib/db.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS_DIR = path.join(ROOT, 'db', 'migrations');

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log('DATABASE_URL is not set; skipping migrations.');
    return;
  }
  const pool = getPool();
  try {
    await pool.query(`
      create table if not exists schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `);
    const files = fs.existsSync(MIGRATIONS_DIR)
      ? fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()
      : [];
    for (const file of files) {
      const done = await pool.query('select 1 from schema_migrations where name = $1', [file]);
      if (done.rowCount > 0) {
        console.log(`skip ${file}`);
        continue;
      }
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
      } catch (e) {
        await client.query('rollback');
        throw e;
      } finally {
        client.release();
      }
      console.log(`applied ${file}`);
    }
  } finally {
    await closePool();
  }
}

main().catch((e) => {
  console.error('Migration failed:', e.message);
  process.exitCode = 1;
});
