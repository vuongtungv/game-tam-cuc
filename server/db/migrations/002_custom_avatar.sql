-- Migration 002: Custom uploaded avatars stored safely in PostgreSQL

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS avatar_data BYTEA,
  ADD COLUMN IF NOT EXISTS avatar_mime VARCHAR(24),
  ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ;
