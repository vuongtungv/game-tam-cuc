'use strict';
const assert = require('assert').strict;
const http = require('http');
const zlib = require('zlib');
const { TC } = require('../shared');
const { RoomManager } = require('../server/services/room-manager');
const { createApp } = require('../server/app');
const { createDataLayer } = require('../server/db');
const { attachWebSocketServer } = require('../server/ws');
const { WebSocket } = require('ws');
const { hashPassword, verifyPassword } = require('../server/utils/password');
const { parseCookies } = require('../server/utils/cookies');
const { validateRegister, validatePveMatch } = require('../server/utils/validate');
const { parseAvatarDataUrl } = require('../server/utils/avatar');

const card = (rank, red = false) => ({ rank, red });
const set = (ranks, red = false) => ranks.map(r => card(r, red));

assert(TC.combo(set([4, 6, 5])) > TC.combo(set([1, 3, 2], true)));
assert.equal(TC.combo(set([3, 4, 5])), -1);
assert.equal(TC.combo([card(1), card(1, true)]), -1);
assert.equal(TC.combo(set([0, 0, 0])), -1);
assert.equal(TC.combo(set([0, 0, 0, 0, 0], true)), 1);

function fixture(hands, round = 2) {
  const g = TC.newGame(hands.length);
  return Object.assign(g, {
    hands, round, phase: 'play', count: 0, leader: 0, winner: -1,
    captured: hands.map(() => []), won: hands.map(() => 0), plays: hands.map(() => null),
    declaration: null, options: [], declareOptions: hands.map(() => []), declareDecisions: hands.map(() => null),
  });
}

let g = fixture([set([4, 3], true), set([2, 1])], 1);
assert(TC.check(g, [g.hands[0][0]]));
assert(!TC.check(g, [g.hands[0][1]]));
assert(!TC.check(g, [g.hands[0][0]], true));
assert(TC.check(g, Array(2).fill(g.hands[0][0]), true));

g = fixture([set([0]), set([0])]);
TC.play(g, g.hands[0]);
TC.reveal(g);
assert.equal(g.winner, 0);

for (const n of [2, 3, 4]) {
  for (const [ranks, points] of [[[3, 3], 12], [[1, 2, 3], 18], [[0, 0], 24], [[0, 0, 0, 0], 24], [[0, 0, 0, 0, 0], 24], [[4, 4], 0], [[4, 5, 6], 0]]) {
    g = fixture([set(ranks), ...Array.from({ length: n - 1 }, () => set(ranks.map((_, i) => i % 2)))]);
    TC.play(g, g.hands[0]);
    TC.reveal(g);
    TC.next(g);
    assert.equal(g.phase, 'end');
    assert.equal(g.finish ? g.finish.points : 0, points / (n - 1));
    if (points) assert.equal(g.scores[0], points);
  }
  for (const size of [2, 4, 5]) {
    const zeros = Array(size).fill(0);
    g = fixture([set(zeros), set(zeros, true), ...Array.from({ length: n - 2 }, () => set(zeros.map((_, i) => i % 2)))]);
    TC.play(g, g.hands[0]);
    TC.reveal(g);
    TC.next(g);
    assert.equal(g.scores[0], -48 / (n - 1));
    assert.equal(g.scores[1], 48 / (n - 1));
  }
  let count = 0;
  for (let j = 0; j < 1000; j++) {
    g = TC.newGame(n);
    const cards = g.hands.flat();
    assert.equal(cards.length, n === 3 ? 27 : 32);
    assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
    if (n === 3) {
      assert(!cards.some(c => c.rank === 6));
      assert.equal(cards.filter(c => c.rank === 5).length, 2);
      assert.equal(cards.filter(c => !c.rank && !c.red).length, 4);
    }
    while (g.phase !== 'end') {
      assert(g.round <= 16);
      assert(g.hands.every(h => h.length === g.hands[0].length));
      if (g.phase === 'declare') TC.declare(g, j % 2 ? g.options[0] : []);
      else if (g.phase === 'play') {
        const waiting = g.plays.slice();
        assert.equal(waiting[0], null);
        for (let i = 1; i < n; i++) {
          if (g.leader && g.hands[i].length) {
            assert.equal(waiting[i].cards.length, g.count);
            assert(waiting[i].cards.every(c => g.hands[i].includes(c)));
          } else assert.equal(waiting[i], null);
        }
        const choice = TC.hint(g);
        TC.play(g, choice, !!TC.check(g, choice) || j % 7 === 0);
        waiting.forEach((move, i) => { if (move) assert.equal(g.plays[i], move); });
      } else if (g.phase === 'covered') {
        assert.equal(g.winner, -1);
        assert.equal(g.finish, null);
        assert(g.plays.every(Boolean));
        if (g.declaration) count++;
        assert(g.plays.every(p => !p || p.cards.length === g.count));
        const previous = g.captured.map(a => a.slice());
        TC.reveal(g);
        if (g.winner >= 0) {
          assert(!g.plays[g.winner].hidden);
          previous[g.winner].push(...g.plays[g.winner].cards);
        }
        assert.deepEqual(g.captured, previous);
      } else {
        assert.equal(g.phase, 'result');
        assert(g.plays.every(p => !p || p.cards.length === g.count));
        const final = TC.isLast(g);
        TC.next(g);
        assert.equal(final, g.phase === 'end');
      }
    }
    assert.deepEqual(g.captured.map(a => a.length), g.won);
    const ids = g.captured.flat().map(c => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert(g.hands.every(h => h.length === 0));
    assert(g.scores.every(Number.isInteger));
  }
  console.log(n + ' người (PvE): 1000 ván hoàn tất, ' + count + ' lần trình làng.');
}

// Every participant hides a card above the opening limit.
g = fixture([set([6, 5]), set([6, 5], true)], 1);
TC.play(g, [g.hands[0][0]], true);
TC.reveal(g);
assert.equal(g.winner, -1);
assert.deepEqual(g.won, [0, 0]);
TC.next(g);
assert.equal(g.leader, 0);
assert.equal(g.round, 2);

// Only completed, face-down tricks can be opened, and only once.
for (const ranks of [[1], [1, 1], [1, 2, 3]]) {
  const hand = set(ranks, true);
  g = fixture([hand, set(ranks), set(ranks.map(() => 0))]);
  g.leader = 1;
  g.count = ranks.length;
  g.plays[1] = { cards: g.hands[1].slice(), hidden: false };
  assert.throws(() => TC.reveal(g));
  TC.play(g, hand);
  assert.equal(g.phase, 'covered');
  assert(g.plays.every(p => p.cards.length === ranks.length));
  assert(g.hands.every(h => h.length === 0));
  assert.deepEqual(g.won, [0, 0, 0]);
  assert.equal(g.winner, -1);
  assert.throws(() => TC.next(g));
  assert.throws(() => TC.play(g, hand));
  TC.reveal(g);
  assert.equal(g.winner, 0);
  assert.throws(() => TC.reveal(g));
  assert.deepEqual(g.won, [ranks.length, 0, 0]);
}

// A declaration takes the same number of cards from every player.
for (const n of [2, 3, 4]) for (const size of [4, 5]) {
  const pawns = red => set(Array(size).fill(0), red);
  const others = () => set([6, 5, 4, 3, 2, 1, 1, 2]);
  const rest = () => Array.from({ length: n - 2 }, others);
  const make = hands => Object.assign(fixture(hands, 1), { phase: 'declare' });
  let black = pawns(false), red = pawns(true);
  g = make([[...black, ...others().slice(size)], [...red, ...others().slice(size)], ...rest()]);
  g.options = [black];
  TC.declare(g, black);
  assert.equal(g.phase, 'covered');
  assert(g.won.every(x => x === 0));
  assert(g.plays.every(m => m.cards.length === size));
  assert(g.plays.slice(2).every(m => m.hidden));
  assert(g.hands.every(h => h.length === 8 - size));
  TC.reveal(g);
  assert.equal(g.winner, 1);
  assert.equal(g.won[0], 0);
  assert.deepEqual(g.captured[1], red);
  assert.equal(g.finish, null);
  TC.next(g);
  assert.equal(g.leader, 1);
  assert.equal(g.round, 2);
  assert.equal(g.declaration, null);

  for (const hide of [false, true]) {
    g = make([[...red, ...others().slice(size)], [...black, ...others().slice(size)], ...rest()]);
    TC.declare(g, []);
    assert.equal(g.phase, 'play');
    assert.equal(g.count, size);
    assert.equal(g.leader, 1);
    assert(TC.check(g, red.slice(1), true));
    TC.play(g, red, hide);
    TC.reveal(g);
    assert.equal(g.winner, hide ? 1 : 0);
    assert.equal(g.won[g.winner], size);
  }

  g = make([others(), ...rest(), [...red, ...others().slice(size)]]);
  TC.declare(g, []);
  assert.equal(g.leader, n - 1);
  assert(g.won.every(x => x === 0));
  const discard = g.hands[0].slice(0, size);
  assert(TC.check(g, discard));
  assert(!TC.check(g, discard, true));
  TC.play(g, discard, true);
  TC.reveal(g);
  assert.equal(g.winner, n - 1);
  assert(g.hands.every(h => h.length === 8 - size));
  TC.next(g);
  assert.equal(g.leader, n - 1);
  assert(g.plays[n - 1]);
}
console.log('Trình làng, đè Tốt, chui và giành cái đều đúng.');

// Multiplayer (all-human PvP) simulation & anti-cheat sanitization checks.
for (const n of [2, 3, 4]) {
  for (let j = 0; j < 200; j++) {
    const pvp = TC.newGame(n, { bots: Array(n).fill(false) });
    while (pvp.phase !== 'end') {
      if (pvp.phase === 'declare') {
        for (let i = 0; i < n; i++) {
          if (pvp.phase !== 'declare') break;
          if (pvp.declareOptions[i].length) {
            const pick = j % 2 ? pvp.declareOptions[i][0].map(c => c.id) : [];
            TC.declareFor(pvp, i, pick);
          }
        }
      } else if (pvp.phase === 'play') {
        // Non-leader cannot lead when count === 0.
        if (pvp.count === 0) {
          const other = (pvp.leader + 1) % n;
          assert(TC.checkFor(pvp, other, [pvp.hands[other][0].id]));
        }
        // Leader calls first (if not already placed by declaration), then everyone follows using card IDs.
        for (let k = 0; k < n; k++) {
          const seat = (pvp.leader + k) % n;
          if (pvp.plays[seat]) continue;
          const choice = TC.hint(pvp, seat);
          const ids = choice.map(c => c.id);
          const mustHide = Boolean(TC.checkFor(pvp, seat, ids));
          TC.playFor(pvp, seat, ids, mustHide || (k === n - 1 && j % 5 === 0));
          // Double play must be rejected while still in play phase.
          if (pvp.phase === 'play') {
            assert(TC.checkFor(pvp, seat, ids, true));
          }
        }
        assert.equal(pvp.phase, 'covered');
      } else if (pvp.phase === 'covered') {
        // Anti-cheat check before reveal: players must NOT see opponents' cards or hidden flag.
        const view0 = TC.sanitizeForPlayer(pvp, 0);
        assert.equal(view0.mySeat, 0);
        assert.deepEqual(view0.myHand, pvp.hands[0]);
        assert.equal(view0.plays[1].cards, undefined);
        assert.equal(view0.plays[1].hidden, undefined);
        if (pvp.declaration && pvp.declaration.cards.length === 4) {
          assert.equal(view0.declaration.red, null);
        }
        TC.reveal(pvp);
        // After reveal: hidden (chui) cards remain null to opponents.
        const after0 = TC.sanitizeForPlayer(pvp, 0);
        for (let i = 1; i < n; i++) {
          if (pvp.plays[i].hidden) assert.equal(after0.plays[i].cards, null);
          else assert.equal(after0.plays[i].cards.length, pvp.plays[i].cards.length);
        }
      } else {
        TC.next(pvp);
      }
    }
    assert(pvp.scores.every(Number.isInteger));
  }
}
console.log('Chế độ nhiều người (PvP 2/3/4 người) và lọc chống gian lận đều đúng.');

// RoomManager test (PvP room creation, join, bot-fill, server-authoritative turns).
{
  const rm = new RoomManager();
  const created = rm.createRoom({ size: 3, mode: 'pvp', host: { id: 'u1', name: '<b>Alice</b>' } });
  assert.equal(created.status, 'waiting');
  assert.equal(created.isFull, false);
  assert.equal(created.missing, 2);
  assert.equal(rm.listPublicRooms().length, 1);

  const joined = rm.joinRoom(created.id, { id: 'u2', name: 'Bob' });
  assert.equal(joined.seat, 1);
  assert.equal(joined.room.missing, 1);
  // Start with 3rd seat auto-filled by a bot -> room stays in public list as playing (full).
  const started = rm.startMatch(created.id, 'u1', { fillBots: true });
  assert.equal(started.status, 'playing');
  assert.equal(started.isFull, true);
  assert.equal(started.occupied, 3);
  assert.equal(started.players[2].isBot, true);
  assert.equal(rm.listPublicRooms().length, 1);
  assert.equal(rm.listPublicRooms()[0].availability, 'playing');

  const v1 = rm.getPlayerView(created.id, 'u1');
  const v2 = rm.getPlayerView(created.id, 'u2');
  assert.equal(v1.state.mySeat, 0);
  assert.equal(v2.state.mySeat, 1);
  assert.equal(v1.state.myHand.length, 9);
  assert.notDeepEqual(v1.state.myHand, v2.state.myHand);
}
console.log('RoomManager (tạo phòng, ghép người + bot, phân quyền) hoạt động đúng.');

// HTTP server integration checks (health, static assets, security headers, gzip, API v1).
function request(port, reqPath, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  const { app } = createApp({ data: createDataLayer({ connectionString: '' }) });
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const health = await request(port, '/health');
    assert.equal(health.status, 200);
    assert.equal(JSON.parse(health.body.toString()).status, 'ok');
    assert.equal(health.headers['x-powered-by'], undefined);
    assert.equal(health.headers['x-content-type-options'], 'nosniff');
    assert(health.headers['content-security-policy']);

    const engineRes = await request(port, '/engine.js', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(engineRes.status, 200);
    assert.equal(engineRes.headers['content-encoding'], 'gzip');
    const engineJs = zlib.gunzipSync(engineRes.body).toString('utf8');
    assert(engineJs.includes('sanitizeForPlayer'));

    const constRes = await request(port, '/shared/constants.js');
    assert.equal(constRes.status, 200);
    assert(constRes.body.toString('utf8').includes('TCConstants'));

    const indexRes = await request(port, '/', { headers: { 'Accept-Encoding': 'gzip, deflate, br' } });
    assert.equal(indexRes.status, 200);
    assert.equal(indexRes.headers['content-encoding'], 'gzip');
    assert(zlib.gunzipSync(indexRes.body).toString('utf8').includes('Tam Cúc'));

    const roomsPageRes = await request(port, '/rooms');
    assert.equal(roomsPageRes.status, 200);
    assert(roomsPageRes.body.toString('utf8').includes('homeLogo'));

    // Verify large streamed static files (>16KB highWaterMark) complete cleanly under gzip + 304 ETag.
    for (const staticPath of ['/style.css', '/app.js', '/sound.js']) {
      const r = await request(port, staticPath, { headers: { 'Accept-Encoding': 'gzip, deflate, br' } });
      assert.equal(r.status, 200, `${staticPath} must return 200`);
      assert.equal(r.headers['content-encoding'], 'gzip', `${staticPath} should be gzipped`);
      const text = zlib.gunzipSync(r.body).toString('utf8');
      assert(text.length > 1000, `${staticPath} decompressed body should be non-empty`);

      if (r.headers.etag) {
        const cached = await request(port, staticPath, {
          headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': r.headers.etag },
        });
        assert.equal(cached.status, 304);
        assert.equal(cached.headers['content-encoding'], undefined);
      }
    }

    for (const asset of ['/assets/tam-cuc.png', '/assets/drum.png', '/assets/avatars.png']) {
      const r = await request(port, asset);
      assert.equal(r.status, 200, `Asset ${asset} must return 200`);
    }

    const statusRes = await request(port, '/api/v1/status');
    assert.equal(statusRes.status, 200);
    assert.deepEqual(JSON.parse(statusRes.body.toString()).modes, ['pve', 'pvp']);

    const roomRes = await request(port, '/api/v1/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ size: 4, mode: 'pvp', playerId: 'p1', playerName: 'Tùng' }),
    });
    assert.equal(roomRes.status, 201);
    const createdRoom = JSON.parse(roomRes.body.toString()).room;
    assert.equal(createdRoom.size, 4);
    assert.equal(createdRoom.mode, 'pvp');

    const missingApi = await request(port, '/api/v1/does-not-exist');
    assert.equal(missingApi.status, 404);
    assert(JSON.parse(missingApi.body.toString()).error);

    console.log('HTTP server, security headers, gzip, assets và API v1 đều hoạt động đúng.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }

  // Unit tests for password hashing, cookie parsing, and payload validation.
  const h1 = await hashPassword('secret123');
  const h2 = await hashPassword('secret123');
  assert.notEqual(h1, h2);
  assert.equal(await verifyPassword('secret123', h1), true);
  assert.equal(await verifyPassword('wrongpass', h1), false);
  assert.equal(await verifyPassword('secret123', 'bad-format'), false);
  assert.deepEqual(parseCookies('a=1; tc_sid=abc%20123'), { a: '1', tc_sid: 'abc 123' });
  assert.throws(() => validateRegister({ username: 'a', displayName: 'Ab', password: 'TamCuc2026' }));
  assert.throws(() => validateRegister({ username: 'admin', displayName: 'Quản trị', password: 'TamCuc2026' }));
  assert.throws(() => validateRegister({ username: '_tung', displayName: 'Tùng', password: 'TamCuc2026' }));
  assert.throws(() => validateRegister({ username: 'a__b', displayName: 'Tùng', password: 'TamCuc2026' }));
  assert.throws(() => validateRegister({ username: 'tung_ok', displayName: '\u200B\u200B\u200B', password: 'TamCuc2026' }));
  assert.throws(() => validateRegister({ username: 'tung_ok', displayName: 'Anh Tùng', password: 'password123' }));
  assert.throws(() => validateRegister({ username: 'tung_ok', displayName: 'Anh Tùng', password: 'abcdef' }));
  assert.throws(() => validateRegister({ username: 'tung_ok', displayName: 'Anh Tùng', password: '      ' }));
  assert.throws(() => validateRegister({ username: 'tung99', displayName: 'Anh Tùng', password: 'tung99' }));
  assert.throws(() => validateRegister({ username: 'tung_ok', displayName: 'Anh Tùng', password: 'TamCuc2026', confirmPassword: 'TamCuc2025' }));
  assert.equal(validateRegister({ username: 'Tung_Pro', displayName: '  Anh   Tùng  ', password: 'TamCuc2026', confirmPassword: 'TamCuc2026' }).displayName, 'Anh Tùng');
  assert.throws(() => validatePveMatch({ tableSize: 4, rounds: 4, scores: [10, 0, 0, 0], won: [8, 0, 0, 0] }, { id: '1', displayName: 'A' }));

  // Avatar binary magic-byte validation tests
  const samplePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const samplePngUrl = 'data:image/png;base64,' + samplePng.toString('base64');
  assert.equal(parseAvatarDataUrl(samplePngUrl).mime, 'image/png');
  assert.throws(() => parseAvatarDataUrl('data:image/svg+xml;base64,' + Buffer.from('<svg></svg>').toString('base64')));
  assert.throws(() => parseAvatarDataUrl('data:image/jpeg;base64,' + samplePng.toString('base64')));
  assert.throws(() => parseAvatarDataUrl('data:image/png;base64,' + Buffer.concat([samplePng, Buffer.alloc(110 * 1024)]).toString('base64')));

  // In-memory repository implementation matching the PostgreSQL repo contract for full Auth/Matches/Leaderboard API tests.
  function createMockDataLayer() {
    let nextUserId = 1, nextMatchId = 1;
    const users = new Map();
    const stats = new Map();
    const sessions = new Map();
    const matches = [];
    const defaultStats = () => ({ gamesPlayed: 0, wins: 0, losses: 0, draws: 0, totalScore: 0, bestScore: 0, currentStreak: 0, bestStreak: 0 });
    const pubUser = u => ({
      id: u.id, username: u.username, displayName: u.displayName, avatarIndex: u.avatarIndex,
      avatarUrl: u.avatarUpdatedAt ? `/api/v1/users/${u.id}/avatar?v=${u.avatarUpdatedAt}` : null,
      createdAt: u.createdAt,
    });
    return {
      db: { configured: true, async ping() { return { status: 'connected' }; }, async close() {} },
      users: {
        async createUser({ username, displayName, passwordHash, avatarIndex = 0 }) {
          for (const u of users.values()) {
            if (u.username.toLowerCase() === username.toLowerCase()) {
              throw Object.assign(Error('Tên đăng nhập đã tồn tại'), { status: 409 });
            }
          }
          const user = { id: String(nextUserId++), username, displayName, passwordHash, avatarIndex, avatarData: null, avatarMime: null, avatarUpdatedAt: null, createdAt: new Date().toISOString() };
          users.set(user.id, user);
          stats.set(user.id, defaultStats());
          return pubUser(user);
        },
        async findByUsernameWithPassword(username) {
          for (const u of users.values()) {
            if (u.username.toLowerCase() === username.toLowerCase()) return { ...pubUser(u), passwordHash: u.passwordHash };
          }
          return null;
        },
        async getProfileWithStats(userId) {
          const u = users.get(String(userId));
          if (!u) return null;
          return { user: pubUser(u), stats: { ...(stats.get(u.id) || defaultStats()) } };
        },
        async updateProfile(userId, { displayName, avatarIndex, clearAvatar }) {
          const u = users.get(String(userId));
          if (!u) return null;
          if (displayName !== undefined) u.displayName = displayName;
          if (avatarIndex !== undefined) u.avatarIndex = avatarIndex;
          if (clearAvatar) { u.avatarData = null; u.avatarMime = null; u.avatarUpdatedAt = null; }
          return pubUser(u);
        },
        async setCustomAvatar(userId, { data, mime }) {
          const u = users.get(String(userId));
          if (!u) return null;
          u.avatarData = data;
          u.avatarMime = mime;
          u.avatarUpdatedAt = Date.now();
          return pubUser(u);
        },
        async clearCustomAvatar(userId) {
          const u = users.get(String(userId));
          if (!u) return null;
          u.avatarData = null;
          u.avatarMime = null;
          u.avatarUpdatedAt = null;
          return pubUser(u);
        },
        async getAvatarByUserId(userId) {
          const u = users.get(String(userId));
          if (!u || !u.avatarData) return null;
          return { data: u.avatarData, mime: u.avatarMime, updatedAt: new Date(u.avatarUpdatedAt) };
        },
      },
      sessions: {
        async createSession({ userId, tokenHash, expiresAt }) {
          sessions.set(tokenHash, { userId: String(userId), expiresAt });
        },
        async findActiveUserByTokenHash(tokenHash) {
          const s = sessions.get(tokenHash);
          if (!s || s.expiresAt <= new Date()) return null;
          const u = users.get(s.userId);
          return u ? pubUser(u) : null;
        },
        async deleteByTokenHash(tokenHash) { sessions.delete(tokenHash); },
        async pruneExpired() { return 0; },
      },
      matches: {
        async recordMatch({ mode, tableSize, winnerSeat, finishType, finishPoints, rounds, players }) {
          const match = { id: String(nextMatchId++), mode, tableSize, winnerSeat, finishType, finishPoints, rounds, createdAt: new Date().toISOString() };
          const statsByUser = new Map();
          for (const p of players) {
            matches.push({ match, player: p });
            if (p.userId) {
              const st = stats.get(String(p.userId)) || defaultStats();
              st.gamesPlayed++;
              if (p.result === 'win') { st.wins++; st.currentStreak++; st.bestStreak = Math.max(st.bestStreak, st.currentStreak); }
              else { if (p.result === 'loss') st.losses++; else st.draws++; st.currentStreak = 0; }
              st.totalScore += p.score;
              st.bestScore = Math.max(st.bestScore, p.score);
              stats.set(String(p.userId), st);
              statsByUser.set(String(p.userId), { ...st });
            }
          }
          return { match, statsByUser };
        },
        async getUserMatches(userId, limit = 20) {
          return matches
            .filter(m => String(m.player.userId) === String(userId))
            .reverse()
            .slice(0, limit)
            .map(({ match, player }) => ({
              id: match.id, mode: match.mode, tableSize: match.tableSize, finishType: match.finishType,
              finishPoints: match.finishPoints, rounds: match.rounds, capturedCount: player.capturedCount,
              score: player.score, result: player.result, createdAt: match.createdAt,
            }));
        },
        async getLeaderboard(limit = 20) {
          return Array.from(users.values())
            .map(u => ({ u, st: stats.get(u.id) || defaultStats() }))
            .filter(x => x.st.gamesPlayed > 0)
            .sort((a, b) => b.st.totalScore - a.st.totalScore || b.st.wins - a.st.wins)
            .slice(0, limit)
            .map(({ u, st }, idx) => ({
              rank: idx + 1, userId: u.id, username: u.username, displayName: u.displayName, avatarIndex: u.avatarIndex,
              avatarUrl: u.avatarUpdatedAt ? `/api/v1/users/${u.id}/avatar?v=${u.avatarUpdatedAt}` : null,
              ...st,
            }));
        },
      },
    };
  }

  // Auto-evict disconnected player from waiting room after grace period.
  const rmGrace = new RoomManager({ waitingDisconnectMs: 60 });
  const wRoom = rmGrace.createRoom({ size: 2, mode: 'pvp', host: { id: 'h1', name: 'Host' } });
  rmGrace.joinRoom(wRoom.id, { id: 'g2', name: 'Guest' });
  rmGrace.setPlayerConnected(wRoom.id, 'g2', false);
  await new Promise(r => setTimeout(r, 120));
  const afterEvict = rmGrace.getRoomSummary(rmGrace.getRoom(wRoom.id));
  assert.equal(afterEvict.occupied, 1);
  assert.equal(afterEvict.players[1], null);
  // Host disconnects and doesn't return -> empty waiting room gets removed completely.
  rmGrace.setPlayerConnected(wRoom.id, 'h1', false);
  await new Promise(r => setTimeout(r, 120));
  assert.equal(rmGrace.listPublicRooms().length, 0);
  rmGrace.destroyAll();

  const mockData = createMockDataLayer();
  const { app: mockApp, roomManager: mockRm } = createApp({ data: mockData });
  const authServer = http.createServer(mockApp);
  const wsServer = attachWebSocketServer({ server: authServer, roomManager: mockRm, data: mockData });
  await new Promise(resolve => authServer.listen(0, '127.0.0.1', resolve));
  const authPort = authServer.address().port;

  try {
    const h = await request(authPort, '/health');
    assert.equal(JSON.parse(h.body.toString()).database, 'connected');

    // Register user 1
    const reg = await request(authPort, '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Tung_Pro', displayName: 'Anh Tùng', password: 'TamCuc2026', confirmPassword: 'TamCuc2026', avatarIndex: 2 }),
    });
    assert.equal(reg.status, 201);
    const setCookie = reg.headers['set-cookie']?.[0] || '';
    assert(setCookie.includes('HttpOnly'));
    assert(setCookie.includes('SameSite=Lax'));
    const cookieHeader = setCookie.split(';')[0];

    // Duplicate case-insensitive username rejected
    const dup = await request(authPort, '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tung_pro', displayName: 'Khác', password: 'TamCuc2026', confirmPassword: 'TamCuc2026' }),
    });
    assert.equal(dup.status, 409);

    // /me with session cookie
    const me = await request(authPort, '/api/v1/auth/me', { headers: { Cookie: cookieHeader } });
    assert.equal(me.status, 200);
    assert.equal(JSON.parse(me.body.toString()).user.displayName, 'Anh Tùng');

    // Profile update + custom avatar upload & serving
    const upd = await request(authPort, '/api/v1/auth/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ displayName: 'Tùng Tam Cúc', avatarIndex: 3 }),
    });
    assert.equal(upd.status, 200);
    assert.equal(JSON.parse(upd.body.toString()).user.avatarIndex, 3);

    const upAv = await request(authPort, '/api/v1/auth/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ image: samplePngUrl }),
    });
    assert.equal(upAv.status, 200);
    const avUser = JSON.parse(upAv.body.toString()).user;
    assert(avUser.avatarUrl && avUser.avatarUrl.startsWith('/api/v1/users/1/avatar?v='));

    const avBin = await request(authPort, avUser.avatarUrl);
    assert.equal(avBin.status, 200);
    assert.equal(avBin.headers['content-type'], 'image/png');
    assert.deepEqual(avBin.body, samplePng);

    // Unauthenticated match save blocked
    const unauthSave = await request(authPort, '/api/v1/matches/pve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tableSize: 4, rounds: 5, scores: [12, -4, -4, -4], won: [4, 2, 1, 1], winner: 0 }),
    });
    assert.equal(unauthSave.status, 401);

    // Authenticated match saves (2 wins in a row -> streak = 2)
    for (const scores of [[12, -4, -4, -4], [6, -2, -2, -2]]) {
      const saved = await request(authPort, '/api/v1/matches/pve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({ tableSize: 4, rounds: 6, scores, won: [4, 2, 1, 1], winner: 0, finish: { type: 'Kết đôi', points: 4 } }),
      });
      assert.equal(saved.status, 201);
    }

    const hist = await request(authPort, '/api/v1/matches/me', { headers: { Cookie: cookieHeader } });
    assert.equal(hist.status, 200);
    assert.equal(JSON.parse(hist.body.toString()).matches.length, 2);

    const lb = await request(authPort, '/api/v1/leaderboard');
    assert.equal(lb.status, 200);
    const board = JSON.parse(lb.body.toString()).leaderboard;
    assert.equal(board.length, 1);
    assert.equal(board[0].totalScore, 18);
    assert.equal(board[0].bestStreak, 2);

    // Public player profile endpoint (no auth required, never exposes passwordHash)
    const pubProfile = await request(authPort, '/api/v1/users/1/profile');
    assert.equal(pubProfile.status, 200);
    const pubData = JSON.parse(pubProfile.body.toString());
    assert.equal(pubData.user.displayName, 'Tùng Tam Cúc');
    assert.equal(pubData.user.passwordHash, undefined);
    assert.equal(pubData.stats.totalScore, 18);
    assert.equal(pubData.recentMatches.length, 2);

    const missingProfile = await request(authPort, '/api/v1/users/9999/profile');
    assert.equal(missingProfile.status, 404);

    // Logout revokes session
    const out = await request(authPort, '/api/v1/auth/logout', { method: 'POST', headers: { Cookie: cookieHeader } });
    assert.equal(out.status, 200);
    const meAfter = await request(authPort, '/api/v1/auth/me', { headers: { Cookie: cookieHeader } });
    assert.equal(JSON.parse(meAfter.body.toString()).user, null);

    // Login wrong password -> 401, right password -> 200
    const badLogin = await request(authPort, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tung_pro', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await request(authPort, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tung_pro', password: 'TamCuc2026' }),
    });
    assert.equal(okLogin.status, 200);
    assert.equal(JSON.parse(okLogin.body.toString()).stats.totalScore, 18);
    const freshCookie = okLogin.headers['set-cookie'][0].split(';')[0];

    console.log('Tài khoản (scrypt + HttpOnly session), hồ sơ, lưu lịch sử đấu và bảng xếp hạng đều đúng.');

    // Real-time WebSocket PvP integration test (authenticated host + guest player, full match, auto-save, reconnect, mid-match leave).
    function connectWs(url, headers = {}) {
      return new Promise((resolve, reject) => {
        const client = new WebSocket(url, { headers });
        const queue = [];
        const waiters = [];
        client.on('message', raw => {
          const msg = JSON.parse(raw.toString());
          if (waiters.length) waiters.shift()(msg);
          else queue.push(msg);
        });
        client.nextMsg = (predicate = () => true, timeoutMs = 4000) => new Promise((res, rej) => {
          const idx = queue.findIndex(predicate);
          if (idx >= 0) return res(queue.splice(idx, 1)[0]);
          const t = setTimeout(() => rej(new Error('WS timeout waiting for message')), timeoutMs);
          function check(m) {
            if (predicate(m)) { clearTimeout(t); res(m); }
            else waiters.push(check);
          }
          waiters.push(check);
        });
        client.once('open', () => resolve(client));
        client.once('error', reject);
      });
    }

    let ws1 = await connectWs(`ws://127.0.0.1:${authPort}/ws`, { Cookie: freshCookie });
    const w1 = await ws1.nextMsg(m => m.type === 'welcome');
    assert.equal(w1.identity.isGuest, false);
    assert.equal(w1.identity.name, 'Tùng Tam Cúc');
    assert(w1.identity.avatarUrl && w1.identity.avatarUrl.startsWith('/api/v1/users/1/avatar?v='));

    const ws2 = await connectWs(`ws://127.0.0.1:${authPort}/ws?guestId=guest_bob_01&name=Bob`);
    const w2 = await ws2.nextMsg(m => m.type === 'welcome');
    assert.equal(w2.identity.isGuest, true);
    assert.equal(w2.identity.name, 'Bob');

    // Create 2-player PvP room & join
    ws1.send(JSON.stringify({ type: 'room:create', size: 2 }));
    const createdState = await ws1.nextMsg(m => m.type === 'room:state' && m.event === 'created');
    const roomId = createdState.room.id;
    assert.equal(createdState.room.status, 'waiting');
    assert.equal(createdState.room.players[0].userId, '1');

    ws2.send(JSON.stringify({ type: 'room:join', roomId }));
    const joined2 = await ws2.nextMsg(m => m.type === 'room:state' && m.room.occupied === 2);
    assert.equal(joined2.room.id, roomId);

    // Start match and play all rounds to completion over WebSocket
    ws1.send(JSON.stringify({ type: 'room:start', fillBots: false }));
    let s1 = (await ws1.nextMsg(m => m.type === 'room:state' && m.state)).state;
    let s2 = (await ws2.nextMsg(m => m.type === 'room:state' && m.state)).state;
    assert.equal(s1.mySeat, 0);
    assert.equal(s2.mySeat, 1);
    assert.equal(s1.myHand.length, 16);
    assert.equal(s2.myHand.length, 16);
    assert.notDeepEqual(s1.myHand, s2.myHand);

    const clients = [
      { ws: ws1, getState: () => s1, setState: st => { s1 = st; } },
      { ws: ws2, getState: () => s2, setState: st => { s2 = st; } },
    ];
    async function syncBoth(pred) {
      const [m1, m2] = await Promise.all([
        ws1.nextMsg(m => m.type === 'room:state' && m.state && pred(m.state)),
        ws2.nextMsg(m => m.type === 'room:state' && m.state && pred(m.state)),
      ]);
      s1 = m1.state;
      s2 = m2.state;
    }

    let guard = 0;
    while (s1.phase !== 'end') {
      assert(++guard < 120, 'PvP WebSocket match exceeded step guard');
      if (s1.phase === 'declare') {
        for (const c of clients) {
          const st = c.getState();
          if (st.myDeclareOptions.length && !st.myDeclareDecided) {
            c.ws.send(JSON.stringify({ type: 'game:declare', cardIds: [] }));
          }
        }
        await syncBoth(st => st.phase !== 'declare');
      } else if (s1.phase === 'play') {
        const order = [s1.leader, (s1.leader + 1) % 2];
        for (const seatIdx of order) {
          const st = clients[seatIdx].getState();
          if (st.plays[seatIdx]) continue;
          const pseudo = { hands: st.handCounts.map((n, idx) => idx === seatIdx ? st.myHand : Array(n).fill(null)), count: st.count, round: st.round };
          const pick = TC.hint(pseudo, seatIdx);
          const bad = TC.combo(pick) < 0 || (st.round === 1 && pick.some(c => c.rank > 3));
          clients[seatIdx].ws.send(JSON.stringify({ type: 'game:play', cardIds: pick.map(c => c.id), hide: bad }));
          await syncBoth(nextSt => Boolean(nextSt.plays[seatIdx]) || nextSt.phase === 'covered');
        }
      } else if (s1.phase === 'covered') {
        clients[s1.leader].ws.send(JSON.stringify({ type: 'game:reveal' }));
        await syncBoth(st => st.phase === 'result');
      } else if (s1.phase === 'result') {
        const nextCaller = s1.winner < 0 ? s1.leader : s1.winner;
        clients[nextCaller].ws.send(JSON.stringify({ type: 'game:next' }));
        await syncBoth(st => st.phase !== 'result');
      }
    }

    // Verify PostgreSQL/repo recorded the finished PvP match for the logged-in host!
    await new Promise(r => setTimeout(r, 40));
    const histAfterPvp = await request(authPort, '/api/v1/matches/me', { headers: { Cookie: freshCookie } });
    const listAfterPvp = JSON.parse(histAfterPvp.body.toString()).matches;
    assert.equal(listAfterPvp.length, 3);
    assert.equal(listAfterPvp[0].mode, 'pvp');

    // Rematch + disconnect/re-login reconnect (logged-in player) + guest reconnect + mid-match forfeit
    ws1.send(JSON.stringify({ type: 'room:restart' }));
    await syncBoth(st => st.round === 1 && st.phase !== 'end');

    // Logged-in player loses connection & logs in again on a new session -> automatically rejoins active table!
    ws1.close();
    await ws2.nextMsg(m => m.type === 'room:state' && m.event === 'disconnect');
    const reloginDuringMatch = await request(authPort, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tung_pro', password: 'TamCuc2026' }),
    });
    assert.equal(reloginDuringMatch.status, 200);
    const newSessionCookie = reloginDuringMatch.headers['set-cookie'][0].split(';')[0];
    const ws1Re = await connectWs(`ws://127.0.0.1:${authPort}/ws`, { Cookie: newSessionCookie });
    const reState1 = await ws1Re.nextMsg(m => m.type === 'room:state' && m.event === 'reconnected');
    assert.equal(reState1.room.id, roomId);
    assert.equal(reState1.state.mySeat, 0);
    ws1 = ws1Re;

    ws2.close();
    await ws1.nextMsg(m => m.type === 'room:state' && m.event === 'disconnect');

    const ws2Re = await connectWs(`ws://127.0.0.1:${authPort}/ws?guestId=guest_bob_01&name=Bob`);
    const reState = await ws2Re.nextMsg(m => m.type === 'room:state' && m.event === 'reconnected');
    assert.equal(reState.room.id, roomId);
    assert.equal(reState.state.mySeat, 1);

    ws2Re.send(JSON.stringify({ type: 'room:leave' }));
    const afterLeave = await ws1.nextMsg(m => m.type === 'room:state' && m.event === 'forfeit');
    assert.equal(afterLeave.room.players[1].isBot, false);
    assert.equal(afterLeave.room.players[1].forfeited, true);
    assert.equal(afterLeave.state.won[1], 0);

    // If seat 0 plays, forfeited seat 1 automatically puts cards face-down (úp bỏ / hidden: true)
    let stNow = afterLeave.state;
    if (stNow.phase === 'declare') {
      ws1.send(JSON.stringify({ type: 'game:declare', cardIds: [] }));
      stNow = (await ws1.nextMsg(m => m.type === 'room:state' && m.state && m.state.phase !== 'declare')).state;
    }
    if (stNow.phase === 'play' && !stNow.plays[0]) {
      const pick = TC.hint({ hands: [stNow.myHand, Array(stNow.handCounts[1]).fill(null)], count: stNow.count, round: stNow.round }, 0);
      const mustHide = TC.combo(pick) < 0 || (stNow.round === 1 && pick.some(c => c.rank > 3));
      ws1.send(JSON.stringify({ type: 'game:play', cardIds: pick.map(c => c.id), hide: mustHide }));
      stNow = (await ws1.nextMsg(m => m.type === 'room:state' && m.state && m.state.phase === 'covered')).state;
    }
    assert.equal(stNow.phase, 'covered');
    ws1.send(JSON.stringify({ type: 'game:reveal' }));
    const revAfterForfeit = (await ws1.nextMsg(m => m.type === 'room:state' && m.state && m.state.phase === 'result')).state;
    assert.equal(revAfterForfeit.plays[1].hidden, true);
    assert.equal(revAfterForfeit.won[1], 0);

    // Now seat 0 logs out mid-match -> forfeit loss (0 cây, score -8) is persisted & room deleted!
    const logoutMidMatch = await request(authPort, '/api/v1/auth/logout', {
      method: 'POST',
      headers: { Cookie: newSessionCookie },
    });
    assert.equal(logoutMidMatch.status, 200);
    assert.equal(mockRm.listPublicRooms().some(r => r.id === roomId), false);
    ws1.close();
    ws2Re.close();

    // Re-login & verify the mid-match logout loss was saved with 0 captured cards and negative score
    const reLogin1 = await request(authPort, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tung_pro', password: 'TamCuc2026' }),
    });
    const cookie2 = reLogin1.headers['set-cookie'][0].split(';')[0];
    await new Promise(r => setTimeout(r, 40));
    const histAfterForfeit = JSON.parse((await request(authPort, '/api/v1/matches/me', { headers: { Cookie: cookie2 } })).body.toString()).matches;
    assert.equal(histAfterForfeit[0].capturedCount, 0);
    assert.equal(histAfterForfeit[0].result, 'loss');
    assert(histAfterForfeit[0].score < 0);

    // Logout while sitting as host in a waiting room -> immediately evicts from room & deletes empty room
    const wsHostLogout = await connectWs(`ws://127.0.0.1:${authPort}/ws`, { Cookie: cookie2 });
    await wsHostLogout.nextMsg(m => m.type === 'welcome');
    wsHostLogout.send(JSON.stringify({ type: 'room:create', size: 3 }));
    const createdForLogout = await wsHostLogout.nextMsg(m => m.type === 'room:state' && m.event === 'created');
    assert.equal(mockRm.listPublicRooms().some(r => r.id === createdForLogout.room.id), true);

    const logoutWhileWaiting = await request(authPort, '/api/v1/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookie2 },
    });
    assert.equal(logoutWhileWaiting.status, 200);
    assert.equal(mockRm.listPublicRooms().some(r => r.id === createdForLogout.room.id), false);

    // Re-login to verify delete avatar test below
    const reLogin = await request(authPort, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tung_pro', password: 'TamCuc2026' }),
    });
    const reCookie = reLogin.headers['set-cookie'][0].split(';')[0];

    // Delete custom avatar -> reverts to preset portrait & returns 404 on avatar endpoint
    const delAv = await request(authPort, '/api/v1/auth/avatar', {
      method: 'DELETE',
      headers: { Cookie: reCookie },
    });
    assert.equal(delAv.status, 200);
    assert.equal(JSON.parse(delAv.body.toString()).user.avatarUrl, null);
    const avMissing = await request(authPort, '/api/v1/users/1/avatar');
    assert.equal(avMissing.status, 404);

    console.log('Chơi online nhiều người (WebSocket PvP, avatar tùy chỉnh, lưu DB, úp bỏ/thua trắng khi thoát) hoạt động đúng.');
  } finally {
    mockRm.destroyAll();
    await wsServer.close();
    await new Promise(resolve => authServer.close(resolve));
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
