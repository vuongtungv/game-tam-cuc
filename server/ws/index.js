'use strict';
const crypto = require('crypto');
const { URL } = require('url');
const { WebSocketServer, WebSocket } = require('ws');
const env = require('../config/env');
const { parseCookies } = require('../utils/cookies');
const { hashSessionToken } = require('../utils/password');

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sanitizeGuestId(raw) {
  const clean = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return clean.length >= 6 ? clean : crypto.randomBytes(8).toString('hex');
}

function sanitizeName(raw, fallback) {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  return clean || fallback;
}

function attachWebSocketServer({ server, roomManager, data }) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  const socketsByPlayer = new Map(); // playerId -> Set<ws>
  const metaBySocket = new WeakMap(); // ws -> { identity, roomId, isAlive }

  function registerSocket(playerId, ws) {
    let set = socketsByPlayer.get(playerId);
    if (!set) {
      set = new Set();
      socketsByPlayer.set(playerId, set);
    }
    set.add(ws);
  }

  function unregisterSocket(playerId, ws) {
    const set = socketsByPlayer.get(playerId);
    if (!set) return 0;
    set.delete(ws);
    if (set.size === 0) {
      socketsByPlayer.delete(playerId);
      return 0;
    }
    return set.size;
  }

  function pushRoomState(room, event = 'update') {
    for (const seat of room.seats) {
      if (!seat || seat.isBot || seat.forfeited) continue;
      const sockets = socketsByPlayer.get(seat.id);
      if (!sockets || !sockets.size) continue;
      const view = roomManager.getPlayerView(room.id, seat.id);
      for (const ws of sockets) {
        const meta = metaBySocket.get(ws);
        if (meta) meta.roomId = room.id;
        sendJson(ws, { type: 'room:state', event, ...view });
      }
    }
  }

  function broadcastLobby(rooms) {
    for (const ws of wss.clients) {
      const meta = metaBySocket.get(ws);
      if (meta) {
        sendJson(ws, { type: 'rooms:update', rooms });
      }
    }
  }

  roomManager.onRoomChange = (room, event) => {
    pushRoomState(room, event);
  };
  roomManager.onLobbyChange = rooms => {
    broadcastLobby(rooms);
  };
  roomManager.onMatchFinished = async (room, payload) => {
    if (!data?.db?.configured) return;
    await data.matches.recordMatch(payload);
  };
  roomManager.onUserLogout = userId => {
    const playerId = `u:${userId}`;
    const activeRoom = roomManager.findRoomByPlayerId(playerId);
    if (activeRoom) {
      roomManager.leaveRoom(activeRoom.id, playerId);
    }
    const sockets = socketsByPlayer.get(playerId);
    if (sockets) {
      for (const ws of Array.from(sockets)) {
        const meta = metaBySocket.get(ws);
        if (meta) meta.roomId = null;
        try { ws.close(4001, 'Logged out'); } catch {}
      }
    }
  };

  async function resolveIdentity(req) {
    const url = new URL(req.url || '/ws', 'http://localhost');
    if (data?.db?.configured) {
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[env.sessionCookieName];
      if (rawToken) {
        try {
          const user = await data.sessions.findActiveUserByTokenHash(hashSessionToken(rawToken));
          if (user) {
            return {
              id: `u:${user.id}`,
              userId: user.id,
              name: user.displayName,
              avatarIndex: user.avatarIndex,
              avatarUrl: user.avatarUrl || null,
              isGuest: false,
            };
          }
        } catch {}
      }
    }
    const guestId = sanitizeGuestId(url.searchParams.get('guestId'));
    const guestName = sanitizeName(url.searchParams.get('name'), `Khách ${guestId.slice(0, 4).toUpperCase()}`);
    const avRaw = Number(url.searchParams.get('avatar'));
    const avatarIndex = Number.isInteger(avRaw) && avRaw >= 0 && avRaw <= 3 ? avRaw : 0;
    return {
      id: `g:${guestId}`,
      userId: null,
      name: guestName,
      avatarIndex,
      isGuest: true,
    };
  }

  function handleMessage(ws, raw) {
    const meta = metaBySocket.get(ws);
    if (!meta) return;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return sendJson(ws, { type: 'error', message: 'Dữ liệu gửi lên không hợp lệ.' });
    }
    if (!msg || typeof msg.type !== 'string') return;

    const { identity } = meta;
    try {
      switch (msg.type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', now: Date.now() });
          break;
        }
        case 'rooms:list': {
          sendJson(ws, { type: 'rooms:update', rooms: roomManager.listPublicRooms() });
          break;
        }
        case 'player:rename': {
          if (identity.isGuest) {
            identity.name = sanitizeName(msg.name, identity.name);
            sendJson(ws, { type: 'identity:updated', identity });
          }
          break;
        }
        case 'room:create': {
          if (meta.roomId) {
            roomManager.leaveRoom(meta.roomId, identity.id);
            meta.roomId = null;
          }
          const size = Number(msg.size || 4);
          if (identity.isGuest && msg.playerName) {
            identity.name = sanitizeName(msg.playerName, identity.name);
          }
          const summary = roomManager.createRoom({
            size,
            mode: 'pvp',
            host: identity,
          });
          meta.roomId = summary.id;
          sendJson(ws, { type: 'room:state', event: 'created', ...roomManager.getPlayerView(summary.id, identity.id) });
          break;
        }
        case 'room:join': {
          const targetId = String(msg.roomId || '').trim().toUpperCase();
          if (!targetId) throw Error('Vui lòng nhập mã phòng.');
          if (meta.roomId && meta.roomId !== targetId) {
            roomManager.leaveRoom(meta.roomId, identity.id);
            meta.roomId = null;
          }
          if (identity.isGuest && msg.playerName) {
            identity.name = sanitizeName(msg.playerName, identity.name);
          }
          const joined = roomManager.joinRoom(targetId, identity);
          meta.roomId = joined.room.id;
          // Ensure joining socket receives state immediately even if roomChange ran before roomId was set.
          sendJson(ws, { type: 'room:state', event: 'joined', ...roomManager.getPlayerView(joined.room.id, identity.id) });
          break;
        }
        case 'room:leave': {
          if (meta.roomId) {
            const oldRoomId = meta.roomId;
            meta.roomId = null;
            roomManager.leaveRoom(oldRoomId, identity.id);
          }
          sendJson(ws, { type: 'room:left', rooms: roomManager.listPublicRooms() });
          break;
        }
        case 'room:start': {
          if (!meta.roomId) throw Error('Bạn chưa ở trong phòng nào.');
          roomManager.startMatch(meta.roomId, identity.id, { fillBots: Boolean(msg.fillBots) });
          break;
        }
        case 'room:restart': {
          if (!meta.roomId) throw Error('Bạn chưa ở trong phòng nào.');
          roomManager.restartMatch(meta.roomId, identity.id);
          break;
        }
        case 'game:declare': {
          if (!meta.roomId) throw Error('Bạn chưa ở trong phòng nào.');
          const cardIds = Array.isArray(msg.cardIds) ? msg.cardIds : [];
          roomManager.declare(meta.roomId, identity.id, cardIds);
          break;
        }
        case 'game:play': {
          if (!meta.roomId) throw Error('Bạn chưa ở trong phòng nào.');
          const cardIds = Array.isArray(msg.cardIds) ? msg.cardIds : [];
          roomManager.play(meta.roomId, identity.id, cardIds, Boolean(msg.hide));
          break;
        }
        case 'game:reveal': {
          if (!meta.roomId) throw Error('Bạn chưa ở trong phòng nào.');
          roomManager.reveal(meta.roomId, identity.id);
          break;
        }
        case 'game:next': {
          if (!meta.roomId) throw Error('Bạn chưa ở trong phòng nào.');
          roomManager.next(meta.roomId, identity.id);
          break;
        }
        default:
          sendJson(ws, { type: 'error', message: 'Lệnh không được hỗ trợ.' });
      }
    } catch (err) {
      sendJson(ws, { type: 'error', message: err.message || 'Thao tác không hợp lệ.' });
    }
  }

  wss.on('connection', (ws, req) => {
    const pendingMessages = [];
    let ready = false;
    let closed = false;

    ws.on('pong', () => {
      const meta = metaBySocket.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', raw => {
      if (!ready) {
        if (pendingMessages.length < 20) pendingMessages.push(raw);
        return;
      }
      handleMessage(ws, raw);
    });

    ws.on('close', () => {
      closed = true;
      const meta = metaBySocket.get(ws);
      if (!meta) return;
      const remaining = unregisterSocket(meta.identity.id, ws);
      if (remaining === 0 && meta.roomId) {
        roomManager.setPlayerConnected(meta.roomId, meta.identity.id, false);
      }
    });

    resolveIdentity(req)
      .then(identity => {
        if (closed) return;
        const activeRoom = roomManager.findRoomByPlayerId(identity.id);
        const meta = {
          identity,
          roomId: activeRoom ? activeRoom.id : null,
          isAlive: true,
        };
        metaBySocket.set(ws, meta);
        registerSocket(identity.id, ws);
        ready = true;

        sendJson(ws, {
          type: 'welcome',
          identity,
          rooms: roomManager.listPublicRooms(),
        });

        if (activeRoom) {
          roomManager.setPlayerConnected(activeRoom.id, identity.id, true);
          sendJson(ws, {
            type: 'room:state',
            event: 'reconnected',
            ...roomManager.getPlayerView(activeRoom.id, identity.id),
          });
        }

        while (pendingMessages.length && !closed) {
          handleMessage(ws, pendingMessages.shift());
        }
      })
      .catch(() => {
        if (!closed) ws.close(1011, 'Auth error');
      });
  });

  // Heartbeat keeps NAT/proxy WebSocket connections alive and detects dropped peers.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const meta = metaBySocket.get(ws);
      if (!meta) continue;
      if (!meta.isAlive) {
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      ws.ping();
    }
  }, 25_000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  return {
    wss,
    close() {
      clearInterval(heartbeat);
      for (const ws of wss.clients) {
        ws.close(1001, 'Server shutting down');
      }
      return new Promise(resolve => wss.close(() => resolve()));
    },
  };
}

module.exports = { attachWebSocketServer };
