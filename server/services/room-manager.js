'use strict';
const crypto = require('crypto');
const { TC, TABLE_SIZES, MODES, BOT_NAMES, TIMERS } = require('../../shared');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DECLARE_MS = 20_000;
const AUTO_FLIP_MS = TIMERS.AUTO_FLIP_MS + 600;
const LAST_RESULT_MS = 2_800;
const WAITING_DISCONNECT_MS = 10_000;
const PLAYING_DISCONNECT_MS = 0; // Keep seat reconnectable throughout an active match (30s turn timeout prevents stalling)

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

function sanitizeName(name, fallback) {
  const cleaned = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned || fallback;
}

function pickAvatarIndex(seats, preferred) {
  const used = new Set(seats.filter(Boolean).map(s => s.avatarIndex));
  if (Number.isInteger(preferred) && preferred >= 0 && preferred <= 3 && !used.has(preferred)) {
    return preferred;
  }
  for (let i = 0; i < 4; i++) {
    if (!used.has(i)) return i;
  }
  return Number.isInteger(preferred) && preferred >= 0 && preferred <= 3 ? preferred : 0;
}

// Server-authoritative room manager supporting both PvE (vs bots) and online PvP.
// Manages phase timers, auto-play on timeout, reconnects, and PostgreSQL persistence.
class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.disconnectTimers = new Map();
    this.onRoomChange = typeof options.onRoomChange === 'function' ? options.onRoomChange : null;
    this.onLobbyChange = typeof options.onLobbyChange === 'function' ? options.onLobbyChange : null;
    this.onMatchFinished = typeof options.onMatchFinished === 'function' ? options.onMatchFinished : null;
    this.timers = {
      declareMs: options.declareMs ?? DECLARE_MS,
      turnMs: options.turnMs ?? TIMERS.TURN_MS,
      flipMs: options.flipMs ?? AUTO_FLIP_MS,
      nextMs: options.nextMs ?? TIMERS.NEXT_ROUND_MS,
      lastResultMs: options.lastResultMs ?? LAST_RESULT_MS,
      waitingDisconnectMs: options.waitingDisconnectMs ?? WAITING_DISCONNECT_MS,
      playingDisconnectMs: options.playingDisconnectMs ?? PLAYING_DISCONNECT_MS,
    };
  }

  clearDisconnectTimer(roomId, playerId) {
    const key = `${roomId}:${playerId}`;
    const timer = this.disconnectTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(key);
    }
  }

  clearRoomDisconnectTimers(roomId) {
    const prefix = `${roomId}:`;
    for (const [key, timer] of this.disconnectTimers) {
      if (key.startsWith(prefix)) {
        clearTimeout(timer);
        this.disconnectTimers.delete(key);
      }
    }
  }

  emitRoom(room, event = 'update') {
    if (this.onRoomChange) this.onRoomChange(room, event);
  }

  emitLobby() {
    if (this.onLobbyChange) this.onLobbyChange(this.listPublicRooms());
  }

  clearTimer(room) {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
    room.phaseDeadline = null;
  }

  schedulePhase(room) {
    this.clearTimer(room);
    const g = room.game;
    if (!g || room.status !== 'playing') return;

    const setRoomTimeout = (ms, fn) => {
      room.phaseDeadline = Date.now() + ms;
      room.timer = setTimeout(() => {
        room.timer = null;
        room.phaseDeadline = null;
        if (!this.rooms.has(room.id) || room.game !== g) return;
        fn();
      }, ms);
      if (typeof room.timer.unref === 'function') room.timer.unref();
    };

    if (g.phase === 'declare') {
      setRoomTimeout(this.timers.declareMs, () => {
        for (let i = 0; i < g.n; i++) {
          if (g.phase !== 'declare') break;
          if (!g.bots[i] && g.declareOptions[i]?.length && g.declareDecisions[i] === null) {
            TC.declareFor(g, i, []);
          }
        }
        room.updatedAt = Date.now();
        this.schedulePhase(room);
        this.emitRoom(room, 'timeout');
      });
    } else if (g.phase === 'play') {
      setRoomTimeout(this.timers.turnMs, () => {
        if (g.count === 0) {
          const leader = g.leader;
          if (!g.plays[leader]) {
            const choice = TC.hint(g, leader);
            const hide = Boolean(TC.checkFor(g, leader, choice));
            TC.playFor(g, leader, choice, hide);
          }
        } else {
          for (let i = 0; i < g.n; i++) {
            if (g.phase !== 'play') break;
            if (!g.plays[i] && g.hands[i].length) {
              const choice = TC.hint(g, i);
              const hide = Boolean(TC.checkFor(g, i, choice));
              TC.playFor(g, i, choice, hide);
            }
          }
        }
        room.updatedAt = Date.now();
        this.schedulePhase(room);
        this.emitRoom(room, 'timeout');
      });
    } else if (g.phase === 'covered') {
      setRoomTimeout(this.timers.flipMs, () => {
        if (g.phase !== 'covered') return;
        TC.reveal(g);
        room.updatedAt = Date.now();
        this.schedulePhase(room);
        this.emitRoom(room, 'reveal');
      });
    } else if (g.phase === 'result') {
      const delay = TC.isLast(g) ? this.timers.lastResultMs : this.timers.nextMs;
      setRoomTimeout(delay, () => {
        if (g.phase !== 'result') return;
        this.advanceAfterResult(room);
      });
    }
  }

  advanceAfterResult(room) {
    const g = room.game;
    TC.next(g);
    room.updatedAt = Date.now();
    if (g.phase === 'end') {
      this.clearTimer(room);
      room.status = 'finished';
      this.persistMatchIfNeeded(room);
      this.emitRoom(room, 'end');
      this.emitLobby();
    } else {
      this.schedulePhase(room);
      this.emitRoom(room, 'next');
    }
  }

  persistMatchIfNeeded(room) {
    if (room.matchSaved || !room.game || room.game.phase !== 'end') return;
    room.matchSaved = true;
    const g = room.game;
    const hasLoggedInUser = room.seats.some(s => s && s.userId);
    if (!hasLoggedInUser || !this.onMatchFinished) return;

    const payload = {
      mode: room.mode,
      tableSize: g.n,
      winnerSeat: g.winner >= 0 ? g.winner : null,
      finishType: g.finish ? g.finish.type : null,
      finishPoints: g.finish ? g.finish.points : 0,
      rounds: g.round,
      players: room.seats.map((s, seat) => {
        const forfeited = Boolean(s?.forfeited) || Boolean(g.forfeited?.[seat]);
        const capturedCount = forfeited ? 0 : g.won[seat];
        const score = g.scores[seat];
        return {
          userId: s?.userId || null,
          seat,
          playerName: s ? s.name : `Người chơi ${seat + 1}`,
          isBot: Boolean(s?.isBot),
          capturedCount,
          score,
          result: forfeited ? 'loss' : (score > 0 ? 'win' : score < 0 ? 'loss' : 'draw'),
        };
      }),
    };
    Promise.resolve(this.onMatchFinished(room, payload)).catch(err => {
      console.error('[RoomManager] Lỗi lưu kết quả ván online:', err.message);
    });
  }

  createRoom({ size = 4, mode = MODES.PVP, host } = {}) {
    if (!TABLE_SIZES.includes(size)) throw Object.assign(Error('Cỡ bàn phải là 2, 3 hoặc 4 người'), { status: 400 });
    if (![MODES.PVE, MODES.PVP].includes(mode)) throw Object.assign(Error('Chế độ chơi không hợp lệ'), { status: 400 });
    if (!host || !host.id) throw Object.assign(Error('Thiếu thông tin chủ phòng'), { status: 400 });

    let id = generateRoomCode();
    while (this.rooms.has(id)) id = generateRoomCode();

    const seats = Array(size).fill(null);
    seats[0] = {
      id: String(host.id),
      userId: host.userId ? String(host.userId) : null,
      name: sanitizeName(host.name, 'Người chơi 1'),
      avatarIndex: pickAvatarIndex(seats, host.avatarIndex),
      avatarUrl: host.avatarUrl || null,
      isBot: false,
      connected: true,
    };

    if (mode === MODES.PVE) {
      for (let i = 1; i < size; i++) {
        seats[i] = {
          id: `bot-${i}`,
          userId: null,
          name: BOT_NAMES[(i - 1) % BOT_NAMES.length],
          avatarIndex: pickAvatarIndex(seats),
          avatarUrl: null,
          isBot: true,
          connected: true,
        };
      }
    }

    const now = Date.now();
    const room = {
      id,
      size,
      mode,
      hostId: String(host.id),
      status: 'waiting', // 'waiting' | 'playing' | 'finished'
      seats,
      game: null,
      timer: null,
      phaseDeadline: null,
      matchSaved: false,
      createdAt: now,
      updatedAt: now,
    };
    this.rooms.set(id, room);

    if (mode === MODES.PVE) {
      this.startMatch(id, host.id);
    } else {
      this.emitLobby();
    }
    return this.getRoomSummary(room);
  }

  getRoom(roomId) {
    const room = this.rooms.get(String(roomId || '').trim().toUpperCase());
    if (!room) throw Object.assign(Error('Không tìm thấy phòng chơi'), { status: 404 });
    return room;
  }

  findRoomByPlayerId(playerId) {
    const pid = String(playerId || '');
    for (const room of this.rooms.values()) {
      if (room.seats.some(s => s && !s.isBot && !s.forfeited && s.id === pid)) {
        return room;
      }
    }
    return null;
  }

  joinRoom(roomId, player) {
    const room = this.getRoom(roomId);
    if (!player || !player.id) throw Object.assign(Error('Thiếu thông tin người chơi'), { status: 400 });
    const pid = String(player.id);

    const existingSeat = room.seats.findIndex(s => s && !s.isBot && !s.forfeited && s.id === pid);
    if (existingSeat >= 0) {
      this.clearDisconnectTimer(room.id, pid);
      room.seats[existingSeat].connected = true;
      if (player.name) room.seats[existingSeat].name = sanitizeName(player.name, room.seats[existingSeat].name);
      if (player.avatarUrl !== undefined) room.seats[existingSeat].avatarUrl = player.avatarUrl || null;
      if (Number.isInteger(player.avatarIndex)) room.seats[existingSeat].avatarIndex = player.avatarIndex;
      room.updatedAt = Date.now();
      this.emitRoom(room, 'reconnect');
      return { seat: existingSeat, room: this.getRoomSummary(room) };
    }
    if (room.status !== 'waiting') {
      throw Object.assign(Error('Phòng đã bắt đầu ván chơi'), { status: 409 });
    }
    const emptySeat = room.seats.findIndex(s => s === null);
    if (emptySeat < 0) {
      throw Object.assign(Error('Phòng đã đủ người'), { status: 409 });
    }
    room.seats[emptySeat] = {
      id: pid,
      userId: player.userId ? String(player.userId) : null,
      name: sanitizeName(player.name, `Người chơi ${emptySeat + 1}`),
      avatarIndex: pickAvatarIndex(room.seats, player.avatarIndex),
      avatarUrl: player.avatarUrl || null,
      isBot: false,
      connected: true,
    };
    room.updatedAt = Date.now();
    this.emitRoom(room, 'join');
    this.emitLobby();
    return { seat: emptySeat, room: this.getRoomSummary(room) };
  }

  setPlayerConnected(roomId, playerId, connected) {
    const room = this.rooms.get(String(roomId || '').toUpperCase());
    if (!room) return null;
    const pid = String(playerId);
    const seat = room.seats.find(s => s && !s.isBot && !s.forfeited && s.id === pid);
    if (!seat) return null;

    this.clearDisconnectTimer(room.id, pid);
    seat.connected = Boolean(connected);
    room.updatedAt = Date.now();
    this.emitRoom(room, connected ? 'reconnect' : 'disconnect');

    if (!connected) {
      const graceMs = room.status === 'playing'
        ? this.timers.playingDisconnectMs
        : this.timers.waitingDisconnectMs;
      if (graceMs > 0) {
        const key = `${room.id}:${pid}`;
        const timer = setTimeout(() => {
          this.disconnectTimers.delete(key);
          const currentRoom = this.rooms.get(room.id);
          if (!currentRoom) return;
          const currentSeat = currentRoom.seats.find(s => s && !s.isBot && !s.forfeited && s.id === pid);
          if (!currentSeat || currentSeat.connected) return;
          this.leaveRoom(currentRoom.id, pid);
        }, graceMs);
        if (typeof timer.unref === 'function') timer.unref();
        this.disconnectTimers.set(key, timer);
      }
    }
    return room;
  }

  leaveRoom(roomId, playerId) {
    const room = this.rooms.get(String(roomId || '').toUpperCase());
    if (!room) return { deleted: true };
    const pid = String(playerId);
    this.clearDisconnectTimer(room.id, pid);
    const idx = room.seats.findIndex(s => s && !s.isBot && !s.forfeited && s.id === pid);
    if (idx < 0) return { deleted: false, room: this.getRoomSummary(room) };

    if (room.status === 'waiting' || room.status === 'finished') {
      room.seats[idx] = null;
      // Clear any previously forfeited seats when leaving a finished room.
      if (room.status === 'finished') {
        room.seats = room.seats.map(s => (s && (s.isBot || s.forfeited) ? null : s));
      }
      const remainingHumans = room.seats.filter(s => s && !s.isBot && !s.forfeited);
      if (!remainingHumans.length) {
        this.clearTimer(room);
        this.clearRoomDisconnectTimers(room.id);
        this.rooms.delete(room.id);
        this.emitLobby();
        return { deleted: true };
      }
      if (room.hostId === pid) {
        room.hostId = remainingHumans[0].id;
      }
      if (room.status === 'finished') {
        room.status = 'waiting';
        room.game = null;
      }
      room.updatedAt = Date.now();
      this.emitRoom(room, 'leave');
      this.emitLobby();
      return { deleted: false, room: this.getRoomSummary(room) };
    }

    // Mid-match leave / logout: NO bot replacement!
    // Mark seat as forfeited (thua trắng 0 cây), automatically úp bài (chui) for remaining tricks.
    room.seats[idx].forfeited = true;
    room.seats[idx].connected = false;
    const g = room.game;
    if (g) {
      TC.forfeitFor(g, idx);
    }

    const remainingHumans = room.seats.filter(s => s && !s.isBot && !s.forfeited);
    if (!remainingHumans.length) {
      this.clearTimer(room);
      this.clearRoomDisconnectTimers(room.id);
      if (g) {
        TC.forceEnd(g);
        room.status = 'finished';
        this.persistMatchIfNeeded(room);
      }
      this.rooms.delete(room.id);
      this.emitLobby();
      return { deleted: true };
    }

    if (room.hostId === pid) {
      room.hostId = remainingHumans[0].id;
    }
    room.updatedAt = Date.now();
    this.schedulePhase(room);
    this.emitRoom(room, 'forfeit');
    this.emitLobby();
    return { deleted: false, room: this.getRoomSummary(room) };
  }

  startMatch(roomId, requesterId, { fillBots = false } = {}) {
    const room = this.getRoom(roomId);
    if (String(requesterId) !== room.hostId) {
      throw Object.assign(Error('Chỉ chủ phòng mới có quyền bắt đầu ván'), { status: 403 });
    }
    if (room.status === 'playing') {
      throw Object.assign(Error('Ván chơi đang diễn ra'), { status: 409 });
    }
    if (fillBots) {
      let botIdx = 0;
      for (let i = 0; i < room.seats.length; i++) {
        if (!room.seats[i]) {
          room.seats[i] = {
            id: `bot-${i}`,
            userId: null,
            name: BOT_NAMES[botIdx++ % BOT_NAMES.length],
            avatarIndex: pickAvatarIndex(room.seats),
            isBot: true,
            connected: true,
          };
        }
      }
    }
    if (room.seats.some(s => s === null)) {
      throw Object.assign(Error('Chưa đủ người chơi để bắt đầu (hoặc chọn thêm máy lấp ghế trống)'), { status: 400 });
    }
    const bots = room.seats.map(s => s.isBot);
    room.game = TC.newGame(room.size, { bots });
    room.status = 'playing';
    room.matchSaved = false;
    room.updatedAt = Date.now();
    this.schedulePhase(room);
    this.emitRoom(room, 'start');
    this.emitLobby();
    return this.getRoomSummary(room);
  }

  restartMatch(roomId, requesterId) {
    const room = this.getRoom(roomId);
    if (room.status !== 'finished') {
      throw Object.assign(Error('Chỉ có thể chia ván mới khi ván hiện tại đã kết thúc'), { status: 400 });
    }
    // Clear forfeited players before starting a fresh rematch.
    room.seats = room.seats.map(s => (s && s.forfeited ? null : s));
    return this.startMatch(roomId, requesterId, { fillBots: true });
  }

  findSeat(room, playerId) {
    const idx = room.seats.findIndex(s => s && !s.isBot && !s.forfeited && s.id === String(playerId));
    if (idx < 0) throw Object.assign(Error('Bạn không ngồi trong phòng này'), { status: 403 });
    return idx;
  }

  declare(roomId, playerId, cards) {
    const room = this.getRoom(roomId);
    if (!room.game) throw Object.assign(Error('Ván chơi chưa bắt đầu'), { status: 400 });
    const seat = this.findSeat(room, playerId);
    const prevPhase = room.game.phase;
    TC.declareFor(room.game, seat, cards);
    room.updatedAt = Date.now();
    if (room.game.phase !== prevPhase) this.schedulePhase(room);
    this.emitRoom(room, 'declare');
    return this.getPlayerView(roomId, playerId);
  }

  play(roomId, playerId, cards, hide = false) {
    const room = this.getRoom(roomId);
    if (!room.game) throw Object.assign(Error('Ván chơi chưa bắt đầu'), { status: 400 });
    const seat = this.findSeat(room, playerId);
    const prevCount = room.game.count;
    const prevPhase = room.game.phase;
    TC.playFor(room.game, seat, cards, hide);
    room.updatedAt = Date.now();
    // Reset 30s turn clock when leader establishes count (0 -> >0) or phase advances to covered.
    if (room.game.phase !== prevPhase || (prevCount === 0 && room.game.count > 0)) {
      this.schedulePhase(room);
    }
    this.emitRoom(room, 'play');
    return this.getPlayerView(roomId, playerId);
  }

  reveal(roomId, requesterId = null) {
    const room = this.getRoom(roomId);
    if (!room.game) throw Object.assign(Error('Ván chơi chưa bắt đầu'), { status: 400 });
    if (requesterId !== null) {
      const seat = this.findSeat(room, requesterId);
      if (seat !== room.game.leader) {
        throw Object.assign(Error('Chỉ người gọi bài mới được lật sớm'), { status: 403 });
      }
    }
    TC.reveal(room.game);
    room.updatedAt = Date.now();
    this.schedulePhase(room);
    this.emitRoom(room, 'reveal');
    return this.getRoomSummary(room);
  }

  next(roomId, requesterId = null) {
    const room = this.getRoom(roomId);
    if (!room.game) throw Object.assign(Error('Ván chơi chưa bắt đầu'), { status: 400 });
    const g = room.game;
    if (requesterId !== null && !TC.isLast(g)) {
      const seat = this.findSeat(room, requesterId);
      const nextCaller = g.winner < 0 ? g.leader : g.winner;
      if (seat !== nextCaller) {
        throw Object.assign(Error('Chỉ người giành cái mới được chuyển lượt sớm'), { status: 403 });
      }
    }
    this.advanceAfterResult(room);
    return this.getRoomSummary(room);
  }

  getPlayerView(roomId, playerId) {
    const room = this.getRoom(roomId);
    const seat = room.seats.findIndex(s => s && !s.isBot && !s.forfeited && s.id === String(playerId));
    const state = room.game ? TC.sanitizeForPlayer(room.game, seat) : null;
    if (state) {
      state.deadline = room.phaseDeadline;
      state.serverNow = Date.now();
    }
    return {
      room: this.getRoomSummary(room),
      state,
    };
  }

  getRoomSummary(room) {
    const occupied = room.seats.filter(Boolean).length;
    const humanCount = room.seats.filter(s => s && !s.isBot && !s.forfeited).length;
    const botCount = room.seats.filter(s => s && s.isBot).length;
    const missing = Math.max(0, room.size - occupied);
    const isFull = occupied >= room.size || room.status === 'playing';
    const availability = room.status === 'playing'
      ? 'playing'
      : room.status === 'finished'
        ? 'finished'
        : isFull
          ? 'full'
          : 'open';

    return {
      id: room.id,
      size: room.size,
      mode: room.mode,
      status: room.status,
      availability,
      isFull,
      missing,
      occupied,
      humanCount,
      botCount,
      hostId: room.hostId,
      players: room.seats.map((s, seat) => s ? {
        seat,
        id: s.id,
        userId: s.userId || null,
        name: s.name,
        avatarIndex: s.avatarIndex,
        avatarUrl: s.avatarUrl || null,
        isBot: s.isBot,
        forfeited: Boolean(s.forfeited),
        connected: s.connected,
      } : null),
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  }

  listPublicRooms() {
    const order = { open: 0, full: 1, playing: 2, finished: 3 };
    const list = [];
    for (const room of this.rooms.values()) {
      if (room.mode === MODES.PVP) {
        list.push(this.getRoomSummary(room));
      }
    }
    list.sort((a, b) => (order[a.availability] - order[b.availability]) || (b.createdAt - a.createdAt));
    return list;
  }

  pruneInactive(maxIdleMs = 30 * 60_000) {
    const cutoff = Date.now() - maxIdleMs;
    let removed = 0;
    for (const [id, room] of this.rooms) {
      if (room.updatedAt < cutoff) {
        this.clearTimer(room);
        this.clearRoomDisconnectTimers(id);
        this.rooms.delete(id);
        removed++;
      }
    }
    if (removed) this.emitLobby();
    return removed;
  }

  destroyAll() {
    for (const room of this.rooms.values()) {
      this.clearTimer(room);
    }
    for (const timer of this.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectTimers.clear();
    this.rooms.clear();
  }
}

module.exports = { RoomManager };
