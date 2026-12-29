'use strict';
const env = require('../config/env');
const { parseCookies } = require('../utils/cookies');
const { hashSessionToken } = require('../utils/password');

function createAuthMiddleware(data) {
  function requireDatabase(req, res, next) {
    if (!data || !data.db || !data.db.configured) {
      return res.status(503).json({
        error: 'Tính năng tài khoản và lưu điểm cần kết nối PostgreSQL (chưa cấu hình DATABASE_URL).',
      });
    }
    next();
  }

  async function attachUser(req, res, next) {
    req.user = null;
    req.sessionTokenHash = null;
    if (!data || !data.db || !data.db.configured) return next();

    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[env.sessionCookieName];
    if (!rawToken) return next();

    const tokenHash = hashSessionToken(rawToken);
    const user = await data.sessions.findActiveUserByTokenHash(tokenHash);
    if (user) {
      req.user = user;
      req.sessionTokenHash = tokenHash;
    }
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng tính năng này.' });
    }
    next();
  }

  return { requireDatabase, attachUser, requireAuth };
}

module.exports = { createAuthMiddleware };
