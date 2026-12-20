'use strict';

/**
 * Shared PostgreSQL pool for server-side code only.
 * The pool is kept on globalThis so a dev reload does not open extra pools.
 */

const { Pool } = require('pg');

const POOL_KEY = '__product03PgPool';

function getPool() {
  if (!globalThis[POOL_KEY]) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is not set');
    }
    globalThis[POOL_KEY] = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  return globalThis[POOL_KEY];
}

async function closePool() {
  const pool = globalThis[POOL_KEY];
  if (!pool) return;
  delete globalThis[POOL_KEY];
  await pool.end();
}

module.exports = { getPool, closePool };
