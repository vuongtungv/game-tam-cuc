'use strict';
// Rank 0..6 = Tốt, Mã, Pháo, Xe, Tượng, Sĩ, Tướng.
// Shared authoritative game engine: runs identically in Node.js (server) and Browser.
const TC = (() => {
  let nodeCrypto = null;
  if (typeof require === 'function') {
    try { nodeCrypto = require('crypto'); } catch {}
  }

  function defaultRandomInt(max) {
    if (max <= 1) return 0;
    if (nodeCrypto && typeof nodeCrypto.randomInt === 'function') {
      return nodeCrypto.randomInt(max);
    }
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const limit = Math.floor(0x100000000 / max) * max;
      const buf = new Uint32Array(1);
      let x;
      do {
        globalThis.crypto.getRandomValues(buf);
        x = buf[0];
      } while (x >= limit);
      return x % max;
    }
    return Math.floor(Math.random() * max);
  }

  function deck(n) {
    const cards = [];
    for (const red of [false, true]) {
      [5, 2, 2, 2, 2, 2, 1].forEach((copies, rank) => {
        if (n === 3 && (rank >= 5 || (!red && rank === 0))) copies--;
        for (let k = 0; k < copies; k++) cards.push({ id: cards.length, rank, red });
      });
    }
    return cards;
  }

  function combo(cards) {
    const a = cards[0], n = cards.length;
    if (!a || n > 5 || cards.some(c => c.red !== a.red)) return -1;
    if (n === 3) {
      const ranks = cards.map(c => c.rank).sort().join('');
      if (ranks === '456') return 12 + Number(a.red);
      if (ranks === '123') return 6 + Number(a.red);
      return -1;
    }
    if ((n >= 4 && a.rank !== 0) || cards.some(c => c.rank !== a.rank)) return -1;
    return 2 * a.rank + Number(a.red);
  }

  function isBot(g, player) {
    return Array.isArray(g.bots) ? Boolean(g.bots[player]) : player !== 0;
  }

  function isForfeited(g, player) {
    return Array.isArray(g.forfeited) && Boolean(g.forfeited[player]);
  }

  function nextActiveLeader(g, start) {
    for (let k = 0; k < g.n; k++) {
      const idx = (start + k) % g.n;
      if (!isForfeited(g, idx)) return idx;
    }
    return start;
  }

  function pawnSets(hand) {
    return [true, false]
      .map(red => hand.filter(c => c.rank === 0 && c.red === red))
      .filter(set => set.length >= 4)
      .sort((a, b) => b.length - a.length);
  }

  function botDeclaration(g) {
    let best = null;
    for (let k = 0; k < g.n; k++) {
      const player = (g.leader + k) % g.n;
      if (!isBot(g, player)) continue;
      const cards = pawnSets(g.hands[player])[0];
      if (cards && (!best || cards.length > best.cards.length)) best = { player, cards };
    }
    return best;
  }

  function resolveCards(hand, input) {
    if (!Array.isArray(input)) return null;
    const resolved = [];
    for (const item of input) {
      let card = null;
      if (hand.includes(item)) {
        card = item;
      } else if (typeof item === 'number') {
        card = hand.find(c => c.id === item) || null;
      } else if (item && typeof item.id === 'number') {
        card = hand.find(c => c.id === item.id) || null;
      }
      if (!card) return null;
      resolved.push(card);
    }
    if (new Set(resolved).size !== resolved.length) return null;
    return resolved;
  }

  function newGame(n = 4, config = {}) {
    if (![2, 3, 4].includes(n)) throw Error('Số người chơi không hợp lệ');
    const rand = typeof config.randomInt === 'function' ? config.randomInt : defaultRandomInt;
    const bots = Array.isArray(config.bots) && config.bots.length === n
      ? config.bots.map(Boolean)
      : Array.from({ length: n }, (_, i) => i !== 0);

    const pool = deck(n);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [pool[j], pool[i]] = [pool[i], pool[j]];
    }
    const hands = Array.from({ length: n }, () =>
      pool.splice(0, n === 3 ? 9 : 32 / n).sort((a, b) => combo([b]) - combo([a]))
    );

    const g = {
      n,
      bots,
      forfeited: Array(n).fill(false),
      hands,
      captured: hands.map(() => []),
      won: Array(n).fill(0),
      leader: typeof config.leader === 'number' ? config.leader % n : rand(n),
      round: 1,
      phase: 'declare',
      count: 0,
      plays: Array(n).fill(null),
      winner: -1,
      finish: null,
      scores: Array(n).fill(0),
      declaration: null,
      options: [],
      declareOptions: Array.from({ length: n }, () => []),
      declareDecisions: Array(n).fill(null),
    };

    const bot = botDeclaration(g);
    const minLen = bot ? bot.cards.length : 0;
    for (let i = 0; i < n; i++) {
      if (isBot(g, i)) continue;
      g.declareOptions[i] = pawnSets(hands[i]).filter(set => set.length >= minLen);
    }
    g.options = g.declareOptions[0] || [];

    if (!g.declareOptions.some(opts => opts.length > 0)) {
      resolveDeclarations(g);
    }
    return g;
  }

  // One won "cây" corresponds to one face from the winning hand.
  // Opponents' discarded cards (including chui) never enter the recap.
  function capture(g, player, cards) {
    g.captured[player].push(...cards);
    g.won[player] = g.captured[player].length;
  }

  function getDeclareOptions(g, player) {
    if (Array.isArray(g.declareOptions) && g.declareOptions[player] && g.declareOptions[player].length) {
      return g.declareOptions[player];
    }
    if (player === 0 && Array.isArray(g.options)) return g.options;
    return [];
  }

  function resolveDeclarations(g) {
    let opening = botDeclaration(g);
    for (let k = 0; k < g.n; k++) {
      const player = (g.leader + k) % g.n;
      const picked = Array.isArray(g.declareDecisions) ? g.declareDecisions[player] : null;
      if (!picked || !picked.length) continue;
      if (!opening || picked.length > opening.cards.length) {
        opening = { player, cards: picked };
      } else if (picked.length === opening.cards.length) {
        const openingOrder = (opening.player - g.leader + g.n) % g.n;
        if (k < openingOrder || isBot(g, opening.player)) {
          opening = { player, cards: picked };
        }
      }
    }

    g.options = [];
    if (Array.isArray(g.declareOptions)) g.declareOptions = Array.from({ length: g.n }, () => []);
    if (Array.isArray(g.declareDecisions)) g.declareDecisions = Array(g.n).fill(null);

    if (!opening) return begin(g);

    // Trình làng is a shared opening trick. Commit the caller's set,
    // then follow the same placement, reveal and scoring path as any call.
    g.declaration = opening;
    g.leader = opening.player;
    g.count = opening.cards.length;
    g.plays[g.leader] = { cards: opening.cards.slice(), hidden: false };
    g.phase = 'play';
    prepareBots(g);
    prepareForfeited(g);
    if (allPlaced(g)) commitTrick(g);
  }

  function declareFor(g, player, cards) {
    if (g.phase !== 'declare') throw Error('Đã qua lượt trình làng');
    if (player < 0 || player >= g.n) throw Error('Vị trí người chơi không hợp lệ');
    const opts = getDeclareOptions(g, player);
    if (!Array.isArray(g.declareDecisions)) g.declareDecisions = Array(g.n).fill(null);

    if (cards && cards.length) {
      const resolved = resolveCards(g.hands[player], cards);
      const set = resolved && opts.find(s => s.length === resolved.length && s.every(c => resolved.includes(c)));
      if (!set) throw Error('Không thể trình làng bộ này');
      g.declareDecisions[player] = set;
    } else {
      g.declareDecisions[player] = [];
    }

    const pendingHumans = [];
    for (let i = 0; i < g.n; i++) {
      if (isBot(g, i) || isForfeited(g, i)) continue;
      const seatOpts = getDeclareOptions(g, i);
      if (seatOpts.length > 0 && g.declareDecisions[i] === null) pendingHumans.push(i);
    }
    if (!pendingHumans.length) {
      resolveDeclarations(g);
    }
  }

  function declare(g, cards) {
    return declareFor(g, 0, cards);
  }

  function limit(g) {
    return Math.min(5, ...g.hands.map(h => h.length));
  }

  function allowed(g, cards) {
    return combo(cards) >= 0 && (g.round > 1 || cards.every(c => c.rank <= 3));
  }

  function checkFor(g, player, cards, hide = false) {
    if (g.phase !== 'play') return 'Chưa đến lượt đánh';
    if (player < 0 || player >= g.n) return 'Vị trí người chơi không hợp lệ';
    if (g.plays[player]) return 'Bạn đã đặt bài lượt này rồi';
    if (!g.count && player !== g.leader) return 'Đang chờ người có cái gọi bài';
    if (!cards || !cards.length) return 'Hãy chọn bài';
    const resolved = resolveCards(g.hands[player], cards);
    if (!resolved) return 'Lá bài không hợp lệ';
    if (g.count && resolved.length !== g.count) return 'Cần chọn đúng ' + g.count + ' cây';
    if (resolved.length > limit(g)) return 'Chỉ được gọi tối đa ' + limit(g) + ' cây';
    if (!hide && g.declaration && !allowed(g, resolved)) {
      return 'Cần ' + g.count + ' Tốt cùng màu để ngửa. Nếu không, hãy chui.';
    }
    if (!hide && !allowed(g, resolved)) {
      return g.round === 1 && resolved.some(c => c.rank > 3)
        ? 'Lượt đầu tối đa Xe hồng. Bạn có thể chui.'
        : 'Bộ không hợp lệ. Bạn có thể chui.';
    }
    return '';
  }

  function check(g, cards, hide = false) {
    return checkFor(g, 0, cards, hide);
  }

  // Enumerate one representative per distinct set, without seeing other hands.
  function choices(hand) {
    const sets = [];
    for (const red of [true, false]) {
      const byRank = Array.from({ length: 7 }, (_, r) => hand.filter(c => c.red === red && c.rank === r));
      for (const group of byRank) {
        for (const size of [1, 2, 4, 5]) if (group.length >= size) sets.push(group.slice(0, size));
      }
      for (const base of [1, 4]) {
        const triple = byRank.slice(base, base + 3).map(group => group[0]);
        if (triple.every(Boolean)) sets.push(triple);
      }
    }
    return sets;
  }

  function choose(g, i) {
    const hand = g.hands[i], max = limit(g);
    const sets = choices(hand).filter(s => s.length <= max && allowed(g, s));
    const valid = sets.filter(s => !g.count || s.length === g.count);
    if (!valid.length) {
      return hand.slice().sort((a, b) => combo([a]) - combo([b])).slice(0, g.count || 1);
    }
    function value(s) {
      const final = s.length === hand.length;
      const breaksSet = s.length === 1 && sets.some(t => t.length > 1 && t.includes(s[0]));
      return combo(s) + 4 * (s.length - 1) + (final ? 20 : 0) - (breaksSet ? 6 : 0);
    }
    return valid.sort((a, b) => value(b) - value(a))[0];
  }

  function begin(g) {
    g.declaration = null;
    g.phase = 'play';
    g.count = 0;
    g.plays = Array(g.n).fill(null);
    g.winner = -1;
    if (isForfeited(g, g.leader)) {
      g.leader = nextActiveLeader(g, (g.leader + 1) % g.n);
    }
    if (isBot(g, g.leader)) {
      prepareBots(g);
    }
    prepareForfeited(g);
    if (allPlaced(g)) commitTrick(g);
  }

  function allPlaced(g) {
    return g.plays.every((move, i) => Boolean(move) || !g.hands[i].length);
  }

  // Choose in seat order. Bots commit as soon as a call count is established
  // (or immediately when a bot is the leader).
  function prepareBots(g) {
    for (let k = 0; k < g.n; k++) {
      const i = (g.leader + k) % g.n;
      if (!isBot(g, i) || isForfeited(g, i) || !g.hands[i].length || g.plays[i]) continue;
      if (!g.count && i !== g.leader) continue;
      const cards = choose(g, i);
      if (i === g.leader) g.count = cards.length;
      g.plays[i] = { cards, hidden: !allowed(g, cards) };
    }
  }

  // Forfeited players never get replaced by a bot; their cards are always placed face-down (úp bài / chui).
  function prepareForfeited(g) {
    if (g.phase !== 'play') return;
    for (let k = 0; k < g.n; k++) {
      const i = (g.leader + k) % g.n;
      if (!isForfeited(g, i) || !g.hands[i].length || g.plays[i]) continue;
      if (!g.count && i !== g.leader) continue;
      const take = g.count || 1;
      const cards = g.hands[i].slice(0, Math.min(take, g.hands[i].length));
      if (i === g.leader && !g.count) g.count = cards.length;
      g.plays[i] = { cards, hidden: true };
    }
  }

  function commitTrick(g) {
    for (let i = 0; i < g.n; i++) {
      const move = g.plays[i];
      if (!move) continue;
      g.hands[i] = g.hands[i].filter(c => !move.cards.includes(c));
    }
    g.phase = 'covered';
  }

  function playFor(g, player, cards, hide = false) {
    const error = checkFor(g, player, cards, hide);
    if (error) throw Error(error);
    const resolved = resolveCards(g.hands[player], cards);
    if (!g.count) g.count = resolved.length;
    g.plays[player] = { cards: resolved.slice(), hidden: Boolean(hide) };
    prepareBots(g);
    prepareForfeited(g);
    if (allPlaced(g)) commitTrick(g);
  }

  function forfeitFor(g, player) {
    if (player < 0 || player >= g.n) throw Error('Vị trí người chơi không hợp lệ');
    if (!Array.isArray(g.forfeited)) g.forfeited = Array(g.n).fill(false);
    g.forfeited[player] = true;
    // Thua trắng: số cây coi như không ăn được cây nào.
    g.captured[player] = [];
    g.won[player] = 0;

    if (g.phase === 'end') {
      end(g);
      return;
    }

    if (g.phase === 'declare') {
      if (!Array.isArray(g.declareDecisions)) g.declareDecisions = Array(g.n).fill(null);
      g.declareDecisions[player] = [];
      const pendingHumans = [];
      for (let i = 0; i < g.n; i++) {
        if (isBot(g, i) || isForfeited(g, i)) continue;
        const seatOpts = getDeclareOptions(g, i);
        if (seatOpts.length > 0 && g.declareDecisions[i] === null) pendingHumans.push(i);
      }
      if (!pendingHumans.length) resolveDeclarations(g);
      return;
    }

    if (g.phase === 'play') {
      if (g.plays[player]) {
        g.plays[player].hidden = true;
      } else if (!g.count && g.leader === player) {
        const nextLead = nextActiveLeader(g, (player + 1) % g.n);
        if (nextLead !== player) {
          g.leader = nextLead;
          if (isBot(g, g.leader)) prepareBots(g);
        }
      }
      prepareForfeited(g);
      prepareBots(g);
      if (allPlaced(g)) commitTrick(g);
      return;
    }

    if (g.phase === 'covered') {
      if (g.plays[player]) g.plays[player].hidden = true;
      return;
    }

    if (g.phase === 'result') {
      if (g.plays[player]) g.plays[player].hidden = true;
      if (g.winner === player) {
        g.winner = -1;
        g.finish = null;
      }
      if (g.leader === player) {
        g.leader = nextActiveLeader(g, (player + 1) % g.n);
      }
    }
  }

  function play(g, cards, hide = false) {
    return playFor(g, 0, cards, hide);
  }

  function reveal(g) {
    if (g.phase !== 'covered') throw Error('Chưa đủ bài úp hoặc đã lật bài');
    let best = -1;
    for (let k = 0; k < g.n; k++) {
      const i = (g.leader + k) % g.n, move = g.plays[i];
      if (!move) continue;
      const strength = move.hidden ? -1 : combo(move.cards);
      if (strength > best) {
        best = strength;
        g.winner = i;
      }
    }
    g.phase = 'result';
    if (g.winner >= 0) {
      capture(g, g.winner, g.plays[g.winner].cards);
      if (!g.hands[g.leader].length) g.finish = closing(g);
    }
  }

  function closing(g) {
    const lead = g.plays[g.leader];
    if (lead.hidden || g.count < 2) return null;
    const power = combo(lead.cards), unit = 12 / (g.n - 1);
    if (g.winner !== g.leader) {
      if (power === 0 && combo(g.plays[g.winner].cards) === 1) {
        return { type: 'Tốt đỏ đè Tốt đen', points: 4 * unit, payer: g.leader };
      }
      return null;
    }
    if (power > 7) return null;
    let type = 'Kết đôi', points = unit;
    if (g.count === 3) { type = 'Kết ba'; points = unit * 1.5; }
    else if (g.count >= 4 || power === 0) {
      type = g.count === 5 ? 'Kết Ngũ tử' : g.count === 4 ? 'Kết Tứ tử' : 'Kết Tốt đen';
      points = unit * 2;
    }
    return { type, points, payer: null };
  }

  function end(g) {
    g.phase = 'end';
    if (Array.isArray(g.forfeited)) {
      for (let i = 0; i < g.n; i++) {
        if (g.forfeited[i]) {
          g.captured[i] = [];
          g.won[i] = 0;
        }
      }
    }
    if (!g.finish) {
      const target = { 2: 8, 3: 3, 4: 2 }[g.n];
      g.scores = g.won.map(x => x - target);
    } else {
      const { points, payer } = g.finish;
      g.scores = g.won.map((x, i) =>
        i === g.winner ? 0 : payer === null ? -Math.max(0, points - x) : i === payer ? -points : 0
      );
      g.scores[g.winner] = -g.scores.reduce((sum, x) => sum + x, 0);
    }
  }

  function isLast(g) {
    return g.phase === 'result' && (g.finish !== null || g.hands.every(h => !h.length));
  }

  function next(g) {
    if (g.phase !== 'result') throw Error('Lượt chưa xong');
    if (isLast(g)) return end(g);
    if (g.winner >= 0 && !isForfeited(g, g.winner)) g.leader = g.winner;
    else if (isForfeited(g, g.leader)) g.leader = nextActiveLeader(g, (g.leader + 1) % g.n);
    g.round++;
    begin(g);
  }

  function forceEnd(g) {
    if (g.phase === 'end') return;
    g.finish = null;
    end(g);
  }

  // Produce a cheat-proof snapshot for a specific seat (or -1 for spectators).
  // Never leaks opponents' hands, face-down choices, hidden (chui) cards, or Tứ tử color before reveal.
  function sanitizeForPlayer(g, playerIndex = -1) {
    const validSeat = Number.isInteger(playerIndex) && playerIndex >= 0 && playerIndex < g.n;
    const revealed = g.phase === 'result' || g.phase === 'end';
    const plays = g.plays.map((move, i) => {
      if (!move) return null;
      if (!revealed) {
        if (validSeat && i === playerIndex) {
          return { placed: true, count: move.cards.length, hidden: move.hidden, cards: move.cards.slice() };
        }
        return { placed: true, count: move.cards.length };
      }
      if (move.hidden) {
        return {
          placed: true,
          count: move.cards.length,
          hidden: true,
          cards: validSeat && i === playerIndex ? move.cards.slice() : null,
        };
      }
      return { placed: true, count: move.cards.length, hidden: false, cards: move.cards.slice() };
    });

    const declaration = g.declaration
      ? {
          player: g.declaration.player,
          count: g.declaration.cards.length,
          red: (g.declaration.cards.length === 5 || revealed) ? g.declaration.cards[0].red : null,
        }
      : null;

    return {
      n: g.n,
      bots: Array.isArray(g.bots) ? g.bots.slice() : Array.from({ length: g.n }, (_, i) => i !== 0),
      forfeited: Array.isArray(g.forfeited) ? g.forfeited.slice() : Array(g.n).fill(false),
      mySeat: validSeat ? playerIndex : -1,
      myHand: validSeat ? g.hands[playerIndex].slice() : [],
      handCounts: g.hands.map(h => h.length),
      captured: g.captured.map(list => list.slice()),
      won: g.won.slice(),
      leader: g.leader,
      round: g.round,
      phase: g.phase,
      count: g.count,
      plays,
      winner: g.winner,
      finish: g.finish ? Object.assign({}, g.finish) : null,
      scores: g.scores.slice(),
      declaration,
      myDeclareOptions: validSeat && g.phase === 'declare'
        ? getDeclareOptions(g, playerIndex).map(set => set.slice())
        : [],
      myDeclareDecided: Boolean(validSeat && Array.isArray(g.declareDecisions) && g.declareDecisions[playerIndex] !== null),
    };
  }

  return {
    newGame,
    declare,
    declareFor,
    check,
    checkFor,
    combo,
    limit,
    play,
    playFor,
    forfeitFor,
    forceEnd,
    reveal,
    isLast,
    next,
    hint: (g, player = 0) => choose(g, player),
    sanitizeForPlayer,
  };
})();

if (typeof module !== 'undefined') module.exports = TC;
