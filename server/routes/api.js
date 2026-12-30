'use strict';
const express = require('express');
const { createAuthRouter } = require('./auth');
const { createMatchesRouter } = require('./matches');

function createApiRouter({ roomManager, data, authMiddleware, authLimiter }) {
  const router = express.Router();

  router.use(authMiddleware.attachUser);

  router.get('/status', (req, res) => {
    const dbReady = Boolean(data?.db?.configured);
    res.json({
      service: 'game-tam-cuc',
      version: '1.4.0',
      modes: ['pve', 'pvp'],
      openRooms: roomManager.listPublicRooms().length,
      activeRooms: roomManager.rooms.size,
      features: {
        auth: dbReady,
        database: dbReady,
        realtimeMultiplayer: true,
      },
    });
  });

  // Auth, Profile, Matches & Leaderboard (PostgreSQL-backed)
  router.use('/auth', createAuthRouter(data, authMiddleware, authLimiter, roomManager));
  router.use('/', createMatchesRouter(data, authMiddleware));

  // Public player profile (stats + recent matches, never exposes sensitive fields)
  router.get('/users/:id/profile', authMiddleware.requireDatabase, async (req, res) => {
    const userId = String(req.params.id || '').trim();
    if (!/^\d+$/.test(userId)) {
      return res.status(404).json({ error: 'Không tìm thấy người chơi này.' });
    }
    const profile = await data.users.getProfileWithStats(userId);
    if (!profile) {
      return res.status(404).json({ error: 'Không tìm thấy người chơi này.' });
    }
    const recentMatches = await data.matches.getUserMatches(userId, 10);
    res.json({
      user: profile.user,
      stats: profile.stats,
      recentMatches,
    });
  });

  // Public cached custom avatar endpoint (binary image from PostgreSQL)
  router.get('/users/:id/avatar', authMiddleware.requireDatabase, async (req, res) => {
    const userId = String(req.params.id || '').trim();
    if (!/^\d+$/.test(userId)) {
      return res.status(404).end();
    }
    const avatar = await data.users.getAvatarByUserId(userId);
    if (!avatar || !avatar.data) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', avatar.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('Content-Length', String(avatar.data.length));
    res.send(avatar.data);
  });

  // Lobby & server-authoritative room scaffolding (ready for WebSocket)
  router.get('/rooms', (req, res) => {
    res.json({ rooms: roomManager.listPublicRooms() });
  });

  router.post('/rooms', (req, res) => {
    const { size, mode, playerName, playerId } = req.body || {};
    const host = req.user
      ? { id: req.user.id, name: req.user.displayName }
      : { id: playerId || `guest-${Date.now()}`, name: playerName || 'Chủ phòng' };

    const room = roomManager.createRoom({
      size: size === undefined ? 4 : Number(size),
      mode: mode || 'pvp',
      host,
    });
    res.status(201).json({ room });
  });

  return router;
}

module.exports = { createApiRouter };
