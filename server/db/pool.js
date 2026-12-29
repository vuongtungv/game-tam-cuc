'use strict';
const { Pool } = require('pg');
const env = require('../config/env');

function createDatabase({ connectionString = env.databaseUrl, ssl = env.databaseSsl } = {}) {
  if (!connectionString) {
    return {
      configured: false,
      pool: null,
      async query() {
        throw Object.assign(Error('Cơ sở dữ liệu PostgreSQL chưa được cấu hình (DATABASE_URL).'), { status: 503 });
      },
      async transaction() {
        throw Object.assign(Error('Cơ sở dữ liệu PostgreSQL chưa được cấu hình (DATABASE_URL).'), { status: 503 });
      },
      async ping() {
        return { status: 'unconfigured' };
      },
      async close() {},
    };
  }

  const useSsl = ssl || /[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString);
  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  pool.on('error', err => {
    console.error('[DB] Lỗi kết nối PostgreSQL không mong đợi:', err.message);
  });

  async function query(text, params) {
    return pool.query(text, params);
  }

  async function transaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async function ping() {
    try {
      await pool.query('SELECT 1');
      return { status: 'connected' };
    } catch (err) {
      return { status: 'disconnected', error: err.message };
    }
  }

  async function close() {
    await pool.end();
  }

  return { configured: true, pool, query, transaction, ping, close };
}

module.exports = { createDatabase };
