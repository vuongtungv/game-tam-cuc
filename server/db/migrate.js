'use strict';
const fs = require('fs');
const path = require('path');
const { createDatabase } = require('./pool');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

async function runMigrations(db) {
  if (!db || !db.configured) return { applied: [], skipped: true };

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(128) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  const existingRes = await db.query('SELECT name FROM schema_migrations');
  const existing = new Set(existingRes.rows.map(r => r.name));
  const applied = [];

  for (const file of files) {
    if (existing.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.transaction(async client => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
    applied.push(file);
  }

  return { applied, skipped: false };
}

if (require.main === module) {
  const db = createDatabase();
  if (!db.configured) {
    console.error('[DB] Thiếu biến môi trường DATABASE_URL. Hãy cấu hình trong .env trước khi migrate.');
    process.exit(1);
  }
  runMigrations(db)
    .then(({ applied }) => {
      console.log(applied.length ? `[DB] Đã áp dụng migrations: ${applied.join(', ')}` : '[DB] Database đã ở phiên bản mới nhất.');
      return db.close();
    })
    .catch(err => {
      console.error('[DB] Lỗi migrate:', err);
      db.close().finally(() => process.exit(1));
    });
}

module.exports = { runMigrations };
