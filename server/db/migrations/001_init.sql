-- Migration 001: Users, Sessions, Matches, Match Players, and User Stats

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username VARCHAR(32) NOT NULL,
  display_name VARCHAR(32) NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_index SMALLINT NOT NULL DEFAULT 0 CHECK (avatar_index BETWEEN 0 AND 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS sessions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address VARCHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS matches (
  id BIGSERIAL PRIMARY KEY,
  mode VARCHAR(8) NOT NULL CHECK (mode IN ('pve', 'pvp')),
  table_size SMALLINT NOT NULL CHECK (table_size IN (2, 3, 4)),
  winner_seat SMALLINT,
  finish_type VARCHAR(64),
  finish_points SMALLINT NOT NULL DEFAULT 0,
  rounds SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_created_at ON matches (created_at DESC);

CREATE TABLE IF NOT EXISTS match_players (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  seat SMALLINT NOT NULL CHECK (seat BETWEEN 0 AND 3),
  player_name VARCHAR(32) NOT NULL,
  is_bot BOOLEAN NOT NULL DEFAULT FALSE,
  captured_count SMALLINT NOT NULL DEFAULT 0,
  score SMALLINT NOT NULL DEFAULT 0,
  result VARCHAR(8) NOT NULL CHECK (result IN ('win', 'loss', 'draw'))
);

CREATE INDEX IF NOT EXISTS idx_match_players_user_match ON match_players (user_id, match_id DESC);
CREATE INDEX IF NOT EXISTS idx_match_players_match_id ON match_players (match_id);

CREATE TABLE IF NOT EXISTS user_stats (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  games_played INT NOT NULL DEFAULT 0,
  wins INT NOT NULL DEFAULT 0,
  losses INT NOT NULL DEFAULT 0,
  draws INT NOT NULL DEFAULT 0,
  total_score INT NOT NULL DEFAULT 0,
  best_score INT NOT NULL DEFAULT 0,
  current_streak INT NOT NULL DEFAULT 0,
  best_streak INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_stats_leaderboard ON user_stats (total_score DESC, wins DESC, games_played ASC);
