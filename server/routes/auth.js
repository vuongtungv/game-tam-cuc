'use strict';
const express = require('express');
const env = require('../config/env');
const { hashPassword, verifyPassword, generateSessionToken, hashSessionToken } = require('../utils/password');
const { setSessionCookie, clearSessionCookie } = require('../utils/cookies');
const { validateRegister, validateLogin, validateProfileUpdate } = require('../utils/validate');
const { parseAvatarDataUrl } = require('../utils/avatar');

function createAuthRouter(data, authMiddleware, authLimiter, roomManager = null) {
  const router = express.Router();
  const ttlSec = env.sessionTtlDays * 24 * 60 * 60;

  async function issueSession(req, res, user) {
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + ttlSec * 1000);
    await data.sessions.createSession({
      userId: user.id,
      tokenHash,
      expiresAt,
      userAgent: req.headers['user-agent'] || '',
      ipAddress: req.ip || '',
    });
    setSessionCookie(res, token, { maxAgeSec: ttlSec });
  }

  router.get('/me', async (req, res) => {
    if (!data.db.configured || !req.user) {
      return res.json({ user: null, stats: null, dbReady: Boolean(data.db.configured) });
    }
    const profile = await data.users.getProfileWithStats(req.user.id);
    if (!profile) {
      clearSessionCookie(res);
      return res.json({ user: null, stats: null, dbReady: true });
    }
    res.json({ ...profile, dbReady: true });
  });

  router.post('/register', authLimiter, authMiddleware.requireDatabase, async (req, res) => {
    const { username, displayName, password, avatarIndex } = validateRegister(req.body);
    const passwordHash = await hashPassword(password);
    const user = await data.users.createUser({ username, displayName, passwordHash, avatarIndex });
    await issueSession(req, res, user);
    const profile = await data.users.getProfileWithStats(user.id);
    res.status(201).json(profile || { user, stats: null });
  });

  router.post('/login', authLimiter, authMiddleware.requireDatabase, async (req, res) => {
    const { username, password } = validateLogin(req.body);
    const found = await data.users.findByUsernameWithPassword(username);
    if (!found) {
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
    }
    const ok = await verifyPassword(password, found.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
    }
    await issueSession(req, res, found);
    const profile = await data.users.getProfileWithStats(found.id);
    res.json(profile || { user: found, stats: null });
  });

  router.post('/logout', async (req, res) => {
    const loggedOutUserId = req.user ? req.user.id : null;
    if (req.sessionTokenHash && data.db.configured) {
      await data.sessions.deleteByTokenHash(req.sessionTokenHash);
    }
    if (loggedOutUserId && roomManager) {
      if (typeof roomManager.onUserLogout === 'function') {
        roomManager.onUserLogout(loggedOutUserId);
      } else {
        const activeRoom = roomManager.findRoomByPlayerId(`u:${loggedOutUserId}`);
        if (activeRoom) roomManager.leaveRoom(activeRoom.id, `u:${loggedOutUserId}`);
      }
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.patch('/profile', authMiddleware.requireDatabase, authMiddleware.requireAuth, async (req, res) => {
    const updates = validateProfileUpdate(req.body);
    const user = await data.users.updateProfile(req.user.id, updates);
    const profile = await data.users.getProfileWithStats(user.id);
    res.json(profile || { user, stats: null });
  });

  router.post('/avatar', authMiddleware.requireDatabase, authMiddleware.requireAuth, async (req, res) => {
    const { data: imgBuffer, mime } = parseAvatarDataUrl(req.body?.image);
    const user = await data.users.setCustomAvatar(req.user.id, { data: imgBuffer, mime });
    const profile = await data.users.getProfileWithStats(user.id);
    res.json(profile || { user, stats: null });
  });

  router.delete('/avatar', authMiddleware.requireDatabase, authMiddleware.requireAuth, async (req, res) => {
    const user = await data.users.clearCustomAvatar(req.user.id);
    const profile = await data.users.getProfileWithStats(user.id);
    res.json(profile || { user, stats: null });
  });

  return router;
}

module.exports = { createAuthRouter };
