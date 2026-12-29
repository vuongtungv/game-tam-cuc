'use strict';
const { createDatabase } = require('./pool');
const { runMigrations } = require('./migrate');
const { createUserRepo } = require('./repositories/user-repo');
const { createSessionRepo } = require('./repositories/session-repo');
const { createMatchRepo } = require('./repositories/match-repo');

function createDataLayer(options = {}) {
  const db = options.db || createDatabase(options);
  return {
    db,
    users: options.users || createUserRepo(db),
    sessions: options.sessions || createSessionRepo(db),
    matches: options.matches || createMatchRepo(db),
    migrate: () => runMigrations(db),
  };
}

module.exports = { createDataLayer, createDatabase, runMigrations };
