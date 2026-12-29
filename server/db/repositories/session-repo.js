'use strict';
const { mapUser } = require('./user-repo');

function createSessionRepo(db) {
  return {
    async createSession({ userId, tokenHash, expiresAt, userAgent = '', ipAddress = '' }) {
      await db.query(
        `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent, ip_address)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, tokenHash, expiresAt, String(userAgent).slice(0, 255), String(ipAddress).slice(0, 64)]
      );
    },

    async findActiveUserByTokenHash(tokenHash) {
      const res = await db.query(
        `SELECT u.id, u.username, u.display_name, u.avatar_index, u.avatar_updated_at, u.created_at, s.expires_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > NOW()
         LIMIT 1`,
        [tokenHash]
      );
      const row = res.rows[0];
      return row ? mapUser(row) : null;
    },

    async deleteByTokenHash(tokenHash) {
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },

    async deleteAllForUser(userId) {
      await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    },

    async pruneExpired() {
      const res = await db.query('DELETE FROM sessions WHERE expires_at <= NOW()');
      return res.rowCount || 0;
    },
  };
}

module.exports = { createSessionRepo };
