'use strict';
const zlib = require('zlib');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CSP);
  next();
}

function createRateLimiter({ windowMs = 60_000, max = 120 } = {}) {
  const hits = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.max(windowMs, 30_000));
  if (typeof cleanup.unref === 'function') cleanup.unref();

  return function rateLimit(req, res, next) {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ error: 'Quá nhiều yêu cầu, vui lòng thử lại sau.' });
    }
    next();
  };
}

const COMPRESSIBLE_RE = /^(text\/|application\/(javascript|json|xml)|image\/svg\+xml)/i;

// Lightweight gzip compression for JSON/HTML/CSS/JS/SVG responses (Express 5 compatible).
function gzipMiddleware(req, res, next) {
  const accept = req.headers['accept-encoding'] || '';
  if (req.method === 'HEAD' || !/\bgzip\b/i.test(accept)) return next();

  const origWriteHead = res.writeHead.bind(res);
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let gzip = null;
  let decided = false;

  function shouldCompress() {
    if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) return false;
    if (res.getHeader('Content-Encoding')) return false;
    const type = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_RE.test(type)) return false;
    const len = Number(res.getHeader('Content-Length'));
    if (Number.isFinite(len) && len < 1024) return false;
    return true;
  }

  function decide() {
    if (decided) return;
    decided = true;
    res.setHeader('Vary', 'Accept-Encoding');
    if (shouldCompress()) {
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', 'gzip');
      gzip = zlib.createGzip({ level: 6 });
      let waitingSocketDrain = false;
      const onSocketDrain = () => {
        if (waitingSocketDrain) {
          waitingSocketDrain = false;
          gzip.resume();
        }
      };
      res.on('drain', onSocketDrain);
      gzip.on('data', chunk => {
        if (origWrite(chunk) === false) {
          waitingSocketDrain = true;
          gzip.pause();
        }
      });
      gzip.on('drain', () => {
        if (!waitingSocketDrain) res.emit('drain');
      });
      gzip.on('end', () => {
        res.off('drain', onSocketDrain);
        origEnd();
      });
      gzip.on('error', () => {
        res.off('drain', onSocketDrain);
        origEnd();
      });
      res.on('close', () => {
        if (!gzip.destroyed) gzip.destroy();
      });
    }
  }

  res.writeHead = (statusCode, reason, headers) => {
    if (headers && typeof headers === 'object') {
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    } else if (reason && typeof reason === 'object') {
      for (const [k, v] of Object.entries(reason)) res.setHeader(k, v);
      reason = undefined;
    }
    decide();
    return reason ? origWriteHead(statusCode, reason) : origWriteHead(statusCode);
  };

  res.write = (chunk, encoding, cb) => {
    decide();
    return gzip ? gzip.write(chunk, encoding, cb) : origWrite(chunk, encoding, cb);
  };

  res.end = (chunk, encoding, cb) => {
    decide();
    if (!gzip) return origEnd(chunk, encoding, cb);
    if (typeof chunk === 'function') {
      cb = chunk;
      chunk = undefined;
    } else if (typeof encoding === 'function') {
      cb = encoding;
      encoding = undefined;
    }
    if (cb) gzip.once('end', cb);
    return chunk !== undefined ? gzip.end(chunk, encoding) : gzip.end();
  };

  next();
}

module.exports = { securityHeaders, createRateLimiter, gzipMiddleware };
