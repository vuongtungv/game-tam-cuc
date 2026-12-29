'use strict';

function buildAvatarUrl(userId, updatedAt) {
  if (!updatedAt) return null;
  const ts = new Date(updatedAt).getTime();
  return `/api/v1/users/${userId}/avatar?v=${Number.isFinite(ts) ? ts : 1}`;
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    username: row.username,
    displayName: row.display_name,
    avatarIndex: Number(row.avatar_index),
    avatarUrl: buildAvatarUrl(row.id, row.avatar_updated_at),
    createdAt: row.created_at,
  };
}

function mapStats(row) {
  if (!row) {
    return {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      totalScore: 0,
      bestScore: 0,
      currentStreak: 0,
      bestStreak: 0,
    };
  }
  return {
    gamesPlayed: Number(row.games_played || 0),
    wins: Number(row.wins || 0),
    losses: Number(row.losses || 0),
    draws: Number(row.draws || 0),
    totalScore: Number(row.total_score || 0),
    bestScore: Number(row.best_score || 0),
    currentStreak: Number(row.current_streak || 0),
    bestStreak: Number(row.best_streak || 0),
  };
}

function createUserRepo(db) {
  return {
    async createUser({ username, displayName, passwordHash, avatarIndex = 0 }) {
      try {
        return await db.transaction(async client => {
          const userRes = await client.query(
            `INSERT INTO users (username, display_name, password_hash, avatar_index)
             VALUES ($1, $2, $3, $4)
             RETURNING id, username, display_name, avatar_index, avatar_updated_at, created_at`,
            [username, displayName, passwordHash, avatarIndex]
          );
          const user = userRes.rows[0];
          await client.query(
            `INSERT INTO user_stats (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
            [user.id]
          );
          return mapUser(user);
        });
      } catch (err) {
        if (err && err.code === '23505') {
          throw Object.assign(Error('Tên đăng nhập đã tồn tại, hãy chọn tên khác.'), { status: 409 });
        }
        throw err;
      }
    },

    async findByUsernameWithPassword(username) {
      const res = await db.query(
        `SELECT id, username, display_name, password_hash, avatar_index, avatar_updated_at, created_at
         FROM users
         WHERE LOWER(username) = LOWER($1)
         LIMIT 1`,
        [username]
      );
      const row = res.rows[0];
      if (!row) return null;
      return { ...mapUser(row), passwordHash: row.password_hash };
    },

    async getProfileWithStats(userId) {
      const res = await db.query(
        `SELECT u.id, u.username, u.display_name, u.avatar_index, u.avatar_updated_at, u.created_at,
                s.games_played, s.wins, s.losses, s.draws,
                s.total_score, s.best_score, s.current_streak, s.best_streak
         FROM users u
         LEFT JOIN user_stats s ON s.user_id = u.id
         WHERE u.id = $1
         LIMIT 1`,
        [userId]
      );
      const row = res.rows[0];
      if (!row) return null;
      return { user: mapUser(row), stats: mapStats(row) };
    },

    async updateProfile(userId, { displayName, avatarIndex, clearAvatar = false }) {
      const res = await db.query(
        `UPDATE users
         SET display_name = COALESCE($2, display_name),
             avatar_index = COALESCE($3, avatar_index),
             avatar_data = CASE WHEN $4::boolean THEN NULL ELSE avatar_data END,
             avatar_mime = CASE WHEN $4::boolean THEN NULL ELSE avatar_mime END,
             avatar_updated_at = CASE WHEN $4::boolean THEN NULL ELSE avatar_updated_at END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, username, display_name, avatar_index, avatar_updated_at, created_at`,
        [userId, displayName ?? null, avatarIndex ?? null, Boolean(clearAvatar)]
      );
      return mapUser(res.rows[0]);
    },

    async setCustomAvatar(userId, { data, mime }) {
      const res = await db.query(
        `UPDATE users
         SET avatar_data = $2,
             avatar_mime = $3,
             avatar_updated_at = NOW(),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, username, display_name, avatar_index, avatar_updated_at, created_at`,
        [userId, data, mime]
      );
      return mapUser(res.rows[0]);
    },

    async clearCustomAvatar(userId) {
      const res = await db.query(
        `UPDATE users
         SET avatar_data = NULL,
             avatar_mime = NULL,
             avatar_updated_at = NULL,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, username, display_name, avatar_index, avatar_updated_at, created_at`,
        [userId]
      );
      return mapUser(res.rows[0]);
    },

    async getAvatarByUserId(userId) {
      const res = await db.query(
        `SELECT avatar_data, avatar_mime, avatar_updated_at
         FROM users
         WHERE id = $1 AND avatar_data IS NOT NULL
         LIMIT 1`,
        [userId]
      );
      const row = res.rows[0];
      if (!row || !row.avatar_data) return null;
      return {
        data: row.avatar_data,
        mime: row.avatar_mime || 'image/webp',
        updatedAt: row.avatar_updated_at,
      };
    },
  };
}

module.exports = { createUserRepo, mapUser, mapStats, buildAvatarUrl };
