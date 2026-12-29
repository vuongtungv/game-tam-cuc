'use strict';
const express = require('express');
const env = require('../config/env');

function createHealthRouter(data) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const dbCheck = data?.db ? await data.db.ping() : { status: 'unconfigured' };
    const healthy = dbCheck.status !== 'disconnected';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      env: env.nodeEnv,
      database: dbCheck.status,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

module.exports = { createHealthRouter };
