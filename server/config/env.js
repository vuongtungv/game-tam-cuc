'use strict';
const fs = require('fs');
const path = require('path');

// Minimal zero-dependency .env loader (never overwrites existing process.env).
function loadDotEnv() {
  const envPath = path.resolve(__dirname, '../../.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolEnv(name, fallback = false) {
  const raw = String(process.env[name] || '').trim().toLowerCase();
  if (!raw) return fallback;
  return raw === '1' || raw === 'true' || raw === 'yes';
}

const nodeEnv = process.env.NODE_ENV || 'development';

module.exports = Object.freeze({
  nodeEnv,
  isProd: nodeEnv === 'production',
  host: process.env.HOST || '0.0.0.0',
  port: intEnv('PORT', 3000),
  trustProxy: intEnv('TRUST_PROXY', 0),
  rateLimitWindowMs: intEnv('RATE_LIMIT_WINDOW_MS', 60_000),
  rateLimitMax: intEnv('RATE_LIMIT_MAX', 120),
  authRateLimitMax: intEnv('AUTH_RATE_LIMIT_MAX', 25),
  corsOrigin: process.env.CORS_ORIGIN || '',
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: boolEnv('DATABASE_SSL', false),
  autoMigrate: boolEnv('AUTO_MIGRATE', true),
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'tc_sid',
  sessionTtlDays: intEnv('SESSION_TTL_DAYS', 14),
});
