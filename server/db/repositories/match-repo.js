'use strict';
const { mapStats, buildAvatarUrl } = require('./user-repo');

function createMatchRepo(db) {
  return {
    // Atomically saves match metadata, all seated players, and updates stats/streaks for every human user.
    async recordMatch({ mode, tableSize, winnerSeat, finishType = null, finishPoints = 0, rounds = 1, players }) {
      return db.transaction(async client => {
        const matchRes = await client.query(
          `INSERT INTO matches (mode, table_size, winner_seat, finish_type, finish_points, rounds)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, mode, table_size, winner_seat, finish_type, finish_points, rounds, created_at`,
          [mode, tableSize, winnerSeat, finishType, finishPoints, rounds]
        );
        const match = matchRes.rows[0];
        const updatedStats = new Map();

        for (const p of players) {
          await client.query(
            `INSERT INTO match_players (match_id, user_id, seat, player_name, is_bot, captured_count, score, result)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [match.id, p.userId || null, p.seat, p.playerName, Boolean(p.isBot), p.capturedCount, p.score, p.result]
          );

          if (p.userId) {
            const winInc = p.result === 'win' ? 1 : 0;
            const lossInc = p.result === 'loss' ? 1 : 0;
            const drawInc = p.result === 'draw' ? 1 : 0;
            const statsRes = await client.query(
              `INSERT INTO user_stats (
                 user_id, games_played, wins, losses, draws, total_score, best_score, current_streak, best_streak, updated_at
               )
               VALUES ($1, 1, $2, $3, $4, $5, GREATEST(0, $5), $2, $2, NOW())
               ON CONFLICT (user_id) DO UPDATE SET
                 games_played   = user_stats.games_played + 1,
                 wins           = user_stats.wins + $2,
                 losses         = user_stats.losses + $3,
                 draws          = user_stats.draws + $4,
                 total_score    = user_stats.total_score + $5,
                 best_score     = GREATEST(user_stats.best_score, $5),
                 current_streak = CASE WHEN $2 = 1 THEN user_stats.current_streak + 1 ELSE 0 END,
                 best_streak    = GREATEST(user_stats.best_streak, CASE WHEN $2 = 1 THEN user_stats.current_streak + 1 ELSE 0 END),
                 updated_at     = NOW()
               RETURNING games_played, wins, losses, draws, total_score, best_score, current_streak, best_streak`,
              [p.userId, winInc, lossInc, drawInc, p.score]
            );
            updatedStats.set(String(p.userId), mapStats(statsRes.rows[0]));
          }
        }

        return {
          match: {
            id: String(match.id),
            mode: match.mode,
            tableSize: Number(match.table_size),
            winnerSeat: match.winner_seat === null ? null : Number(match.winner_seat),
            finishType: match.finish_type,
            finishPoints: Number(match.finish_points),
            rounds: Number(match.rounds),
            createdAt: match.created_at,
          },
          statsByUser: updatedStats,
        };
      });
    },

    async getUserMatches(userId, limit = 20) {
      const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
      const res = await db.query(
        `SELECT m.id, m.mode, m.table_size, m.finish_type, m.finish_points, m.rounds, m.created_at,
                mp.captured_count, mp.score, mp.result
         FROM match_players mp
         INNER JOIN matches m ON m.id = mp.match_id
         WHERE mp.user_id = $1
         ORDER BY m.id DESC
         LIMIT $2`,
        [userId, safeLimit]
      );
      return res.rows.map(r => ({
        id: String(r.id),
        mode: r.mode,
        tableSize: Number(r.table_size),
        finishType: r.finish_type,
        finishPoints: Number(r.finish_points),
        rounds: Number(r.rounds),
        capturedCount: Number(r.captured_count),
        score: Number(r.score),
        result: r.result,
        createdAt: r.created_at,
      }));
    },

    async getLeaderboard(limit = 20) {
      const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
      const res = await db.query(
        `SELECT u.id, u.username, u.display_name, u.avatar_index, u.avatar_updated_at,
                s.games_played, s.wins, s.losses, s.draws, s.total_score, s.best_score, s.best_streak
         FROM user_stats s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.games_played > 0
         ORDER BY s.total_score DESC, s.wins DESC, s.games_played ASC, u.id ASC
         LIMIT $1`,
        [safeLimit]
      );
      return res.rows.map((r, index) => ({
        rank: index + 1,
        userId: String(r.id),
        username: r.username,
        displayName: r.display_name,
        avatarIndex: Number(r.avatar_index),
        avatarUrl: buildAvatarUrl(r.id, r.avatar_updated_at),
        gamesPlayed: Number(r.games_played),
        wins: Number(r.wins),
        losses: Number(r.losses),
        draws: Number(r.draws),
        totalScore: Number(r.total_score),
        bestScore: Number(r.best_score),
        bestStreak: Number(r.best_streak),
      }));
    },
  };
}

module.exports = { createMatchRepo };
