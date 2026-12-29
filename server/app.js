'use strict';
const path = require('path');
const express = require('express');
const env = require('./config/env');
const { securityHeaders, createRateLimiter, gzipMiddleware } = require('./middlewares/security');
const { createAuthMiddleware } = require('./middlewares/auth');
const { notFoundHandler, createErrorHandler } = require('./middlewares/error-handler');
const { createHealthRouter } = require('./routes/health');
const { createApiRouter } = require('./routes/api');
const { RoomManager } = require('./services/room-manager');
const { createDataLayer } = require('./db');

function createApp(overrides = {}) {
  const app = express();
  const roomManager = overrides.roomManager || new RoomManager();
  const data = overrides.data || createDataLayer();
  const authMiddleware = createAuthMiddleware(data);

  const webDir = path.resolve(__dirname, '../web');
  const sharedDir = path.resolve(__dirname, '../shared');
  const engineFile = path.join(sharedDir, 'engine/tam-cuc.js');
  const constantsFile = path.join(sharedDir, 'constants.js');

  app.disable('x-powered-by');
  if (env.trustProxy) {
    app.set('trust proxy', env.trustProxy);
  }

  app.use(securityHeaders);
  app.use(gzipMiddleware);

  // Healthcheck for Docker / Nginx / PaaS / Uptime monitors.
  app.use('/health', createHealthRouter(data));

  // API v1 with body size limit and rate limiting.
  const apiLimiter = createRateLimiter({
    windowMs: overrides.rateLimitWindowMs ?? env.rateLimitWindowMs,
    max: overrides.rateLimitMax ?? env.rateLimitMax,
  });
  const authLimiter = createRateLimiter({
    windowMs: overrides.authRateLimitWindowMs ?? env.rateLimitWindowMs,
    max: overrides.authRateLimitMax ?? env.authRateLimitMax,
  });
  // Allow up to 200kb JSON only for custom avatar uploads (decoded image capped at 100kb).
  app.use('/api/v1/auth/avatar', express.json({ limit: '200kb' }));
  app.use(
    '/api/v1',
    apiLimiter,
    express.json({ limit: '16kb' }),
    createApiRouter({ roomManager, data, authMiddleware, authLimiter })
  );
  app.use('/api', notFoundHandler);

  // Single source of truth: serve shared engine & constants directly to the browser.
  app.get('/engine.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(engineFile);
  });
  app.get('/shared/constants.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(constantsFile);
  });

  // Long-term caching for static media & self-hosted fonts.
  app.use('/assets', express.static(path.join(webDir, 'assets'), {
    maxAge: env.isProd ? '7d' : 0,
    etag: true,
    fallthrough: false,
  }));

  // Frontend HTML/CSS/JS with ETag revalidation so deploys take effect immediately.
  app.use(express.static(webDir, {
    etag: true,
    setHeaders(res, filePath) {
      if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));

  // SPA client-side routes (e.g. /rooms) resolve to index.html cleanly.
  app.get('/rooms', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(webDir, 'index.html'));
  });

  app.use(createErrorHandler(env.isProd));

  return { app, roomManager, data };
}

module.exports = { createApp };
