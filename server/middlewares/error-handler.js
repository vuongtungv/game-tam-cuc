'use strict';

function notFoundHandler(req, res) {
  res.status(404).json({ error: 'Không tìm thấy endpoint yêu cầu.' });
}

function createErrorHandler(isProd) {
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, req, res, next) {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
    }
    res.status(status).json({
      error: status >= 500 && isProd ? 'Lỗi máy chủ nội bộ.' : (err.message || 'Yêu cầu không hợp lệ.'),
    });
  };
}

module.exports = { notFoundHandler, createErrorHandler };
