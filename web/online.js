'use strict';
// Frontend WebSocket client for real-time online PvP Tam Cúc rooms.
function setupOnlineClient({ onStatus, onRooms, onRoomState, onRoomLeft, onError }) {
  let ws = null;
  let reconnectTimer = null;
  let shouldStayConnected = false;
  let backoffMs = 800;

  const state = {
    connected: false,
    identity: null,
    rooms: [],
    room: null,
    gameState: null,
    clockOffsetMs: 0,
  };

  function getGuestId() {
    try {
      let id = sessionStorage.getItem('tamcuc.guestId');
      if (!id) {
        const bytes = new Uint8Array(8);
        if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
        else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
        id = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        sessionStorage.setItem('tamcuc.guestId', id);
      }
      return id;
    } catch {
      return 'guest' + Math.random().toString(36).slice(2, 10);
    }
  }

  function getGuestName() {
    try {
      return sessionStorage.getItem('tamcuc.guestName') || '';
    } catch {
      return '';
    }
  }

  function setGuestName(name) {
    const clean = String(name || '').trim().slice(0, 24);
    try { sessionStorage.setItem('tamcuc.guestName', clean); } catch {}
    if (state.connected && state.identity?.isGuest && clean) {
      send({ type: 'player:rename', name: clean });
    }
    return clean;
  }

  function buildUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({ guestId: getGuestId() });
    const savedName = getGuestName();
    if (savedName) params.set('name', savedName);
    return `${proto}//${location.host}/ws?${params.toString()}`;
  }

  function send(payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      if (typeof onError === 'function') onError('Chưa kết nối tới máy chủ online, đang thử nối lại…');
      connect();
      return false;
    }
    ws.send(JSON.stringify(payload));
    return true;
  }

  function connect() {
    shouldStayConnected = true;
    clearTimeout(reconnectTimer);
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      ws = new WebSocket(buildUrl());
    } catch {
      return;
    }

    ws.onopen = () => {
      backoffMs = 800;
      state.connected = true;
      if (typeof onStatus === 'function') onStatus(true);
    };

    ws.onmessage = e => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      switch (msg.type) {
        case 'welcome':
          state.identity = msg.identity || null;
          state.rooms = Array.isArray(msg.rooms) ? msg.rooms : [];
          if (typeof onRooms === 'function') onRooms(state.rooms, state.identity);
          break;
        case 'identity:updated':
          state.identity = msg.identity || state.identity;
          break;
        case 'rooms:update':
          state.rooms = Array.isArray(msg.rooms) ? msg.rooms : [];
          if (typeof onRooms === 'function') onRooms(state.rooms, state.identity);
          break;
        case 'room:state':
          state.room = msg.room || null;
          state.gameState = msg.state || null;
          if (msg.state && typeof msg.state.serverNow === 'number') {
            state.clockOffsetMs = msg.state.serverNow - Date.now();
          }
          if (typeof onRoomState === 'function') {
            onRoomState(state.room, state.gameState, msg.event || 'update');
          }
          break;
        case 'room:left':
          state.room = null;
          state.gameState = null;
          if (Array.isArray(msg.rooms)) state.rooms = msg.rooms;
          if (typeof onRoomLeft === 'function') onRoomLeft(state.rooms);
          break;
        case 'error':
          if (typeof onError === 'function') onError(msg.message || 'Thao tác không hợp lệ.');
          break;
      }
    };

    ws.onclose = () => {
      state.connected = false;
      ws = null;
      if (typeof onStatus === 'function') onStatus(false);
      if (shouldStayConnected) {
        reconnectTimer = setTimeout(connect, backoffMs);
        backoffMs = Math.min(5000, Math.round(backoffMs * 1.5));
      }
    };
  }

  function reconnect() {
    clearTimeout(reconnectTimer);
    shouldStayConnected = true;
    if (ws) {
      const old = ws;
      ws = null;
      old.onclose = null;
      try { old.close(); } catch {}
    }
    state.connected = false;
    backoffMs = 800;
    connect();
  }

  function ensureAlive() {
    if (!shouldStayConnected) return;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      backoffMs = 800;
      connect();
    } else if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ type: 'ping' })); } catch { reconnect(); }
    }
  }

  window.addEventListener('online', ensureAlive);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ensureAlive();
  });

  return {
    state,
    connect,
    reconnect,
    getGuestName,
    setGuestName,
    listRooms: () => send({ type: 'rooms:list' }),
    createRoom: (size, playerName) => send({ type: 'room:create', size, playerName }),
    joinRoom: (roomId, playerName) => send({ type: 'room:join', roomId, playerName }),
    leaveRoom: () => send({ type: 'room:leave' }),
    startMatch: (fillBots = false) => send({ type: 'room:start', fillBots }),
    restartMatch: () => send({ type: 'room:restart' }),
    declare: cardIds => send({ type: 'game:declare', cardIds }),
    play: (cardIds, hide = false) => send({ type: 'game:play', cardIds, hide }),
    reveal: () => send({ type: 'game:reveal' }),
    next: () => send({ type: 'game:next' }),
    remainingMs(deadline) {
      if (!deadline) return 0;
      return Math.max(0, deadline - (Date.now() + state.clockOffsetMs));
    },
  };
}
