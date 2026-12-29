'use strict';
const http = require('http');
const env = require('./config/env');
const { createApp } = require('./app');
const { attachWebSocketServer } = require('./ws');

async function main() {
  const { app, roomManager, data } = createApp();

  if (data.db.configured) {
    if (env.autoMigrate) {
      try {
        const { applied } = await data.migrate();
        if (applied.length) {
          console.log(`[DB] Đã tự động chạy migration: ${applied.join(', ')}`);
        }
      } catch (err) {
        console.error('[DB] Không thể kết nối/migrate PostgreSQL lúc khởi động:', err.message);
      }
    }
  } else {
    console.log('[DB] Chưa cấu hình DATABASE_URL — chế độ chơi với máy & PvP khách vẫn hoạt động bình thường.');
  }

  const server = http.createServer(app);
  const wsServer = attachWebSocketServer({ server, roomManager, data });

  // Periodically clean up abandoned rooms and expired sessions.
  const pruneTimer = setInterval(() => {
    roomManager.pruneInactive();
    if (data.db.configured) {
      data.sessions.pruneExpired().catch(() => {});
    }
  }, 5 * 60_000);
  if (typeof pruneTimer.unref === 'function') pruneTimer.unref();

  server.listen(env.port, env.host, () => {
    console.log(`[Tam Cúc] Server (${env.nodeEnv}) đang chạy tại: http://${env.host === '0.0.0.0' ? 'localhost' : env.host}:${env.port} (WebSocket: /ws)`);
  });

  function shutdown(signal) {
    console.log(`[Tam Cúc] Nhận tín hiệu ${signal}, đang dừng server...`);
    clearInterval(pruneTimer);
    roomManager.destroyAll();
    wsServer.close().catch(() => {});
    server.close(async err => {
      try {
        await data.db.close();
      } catch {}
      if (err) {
        console.error('[Tam Cúc] Lỗi khi đóng server:', err);
        process.exit(1);
      }
      process.exit(0);
    });
    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch(err => {
  console.error('[Tam Cúc] Lỗi khởi động server:', err);
  process.exit(1);
});
