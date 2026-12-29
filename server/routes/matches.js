'use strict';
const express = require('express');
const { validatePveMatch } = require('../utils/validate');

function createMatchesRouter(data, authMiddleware) {
  const router = express.Router();

  router.post('/matches/pve', authMiddleware.requireDatabase, authMiddleware.requireAuth, async (req, res) => {
    const payload = validatePveMatch(req.body, req.user);
    const { match, statsByUser } = await data.matches.recordMatch(payload);
    res.status(201).json({
      match,
      stats: statsByUser.get(String(req.user.id)) || null,
    });
  });

  router.get('/matches/me', authMiddleware.requireDatabase, authMiddleware.requireAuth, async (req, res) => {
    const limit = Number(req.query.limit) || 20;
    const matches = await data.matches.getUserMatches(req.user.id, limit);
    res.json({ matches });
  });

  router.get('/leaderboard', authMiddleware.requireDatabase, async (req, res) => {
    const limit = Number(req.query.limit) || 20;
    const leaderboard = await data.matches.getLeaderboard(limit);
    res.json({ leaderboard });
  });

  return router;
}

module.exports = { createMatchesRouter };
