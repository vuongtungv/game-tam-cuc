'use strict';
const { TABLE_SIZES, BOT_NAMES } = require('../../shared');

const USERNAME_RE = /^[a-zA-Z0-9_]{3,24}$/;
const ALLOWED_FINISH_TYPES = new Set([
  'Kết đôi',
  'Kết ba',
  'Kết Tốt đen',
  'Kết Tứ tử',
  'Kết Ngũ tử',
  'Tốt đỏ đè Tốt đen',
]);

function badRequest(message) {
  return Object.assign(Error(message), { status: 400 });
}

function validateRegister(body) {
  const username = String(body?.username || '').trim();
  const displayName = String(body?.displayName || username).trim().replace(/\s+/g, ' ');
  const password = String(body?.password || '');
  const avatarIndex = body?.avatarIndex === undefined ? 0 : Number(body.avatarIndex);

  if (!USERNAME_RE.test(username)) {
    throw badRequest('Tên đăng nhập dài 3–24 ký tự, chỉ gồm chữ cái không dấu, số và dấu gạch dưới (_).');
  }
  if (displayName.length < 2 || displayName.length > 24) {
    throw badRequest('Tên hiển thị phải dài từ 2 đến 24 ký tự.');
  }
  if (password.length < 6 || password.length > 72) {
    throw badRequest('Mật khẩu phải dài từ 6 đến 72 ký tự.');
  }
  if (!Number.isInteger(avatarIndex) || avatarIndex < 0 || avatarIndex > 3) {
    throw badRequest('Ảnh đại diện không hợp lệ.');
  }
  return { username, displayName, password, avatarIndex };
}

function validateLogin(body) {
  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  if (!username || !password) {
    throw badRequest('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
  }
  return { username, password };
}

function validateProfileUpdate(body) {
  const out = {};
  if (body?.displayName !== undefined) {
    const displayName = String(body.displayName).trim().replace(/\s+/g, ' ');
    if (displayName.length < 2 || displayName.length > 24) {
      throw badRequest('Tên hiển thị phải dài từ 2 đến 24 ký tự.');
    }
    out.displayName = displayName;
  }
  if (body?.avatarIndex !== undefined) {
    const avatarIndex = Number(body.avatarIndex);
    if (!Number.isInteger(avatarIndex) || avatarIndex < 0 || avatarIndex > 3) {
      throw badRequest('Ảnh đại diện không hợp lệ.');
    }
    out.avatarIndex = avatarIndex;
  }
  if (body?.clearAvatar === true) {
    out.clearAvatar = true;
  }
  if (out.displayName === undefined && out.avatarIndex === undefined && !out.clearAvatar) {
    throw badRequest('Không có thông tin nào cần cập nhật.');
  }
  return out;
}

function validatePveMatch(body, user) {
  const tableSize = Number(body?.tableSize);
  if (!TABLE_SIZES.includes(tableSize)) {
    throw badRequest('Cỡ bàn phải là 2, 3 hoặc 4 người.');
  }
  const rounds = Number(body?.rounds);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 16) {
    throw badRequest('Số lượt chơi không hợp lệ.');
  }
  const scores = Array.isArray(body?.scores) ? body.scores.map(Number) : null;
  const won = Array.isArray(body?.won) ? body.won.map(Number) : null;
  if (!scores || scores.length !== tableSize || !scores.every(s => Number.isInteger(s) && s >= -48 && s <= 48)) {
    throw badRequest('Bảng điểm không hợp lệ.');
  }
  const sumScores = scores.reduce((a, b) => a + b, 0);
  if (sumScores !== 0) {
    throw badRequest('Tổng điểm của ván bài không cân bằng.');
  }
  const maxDeckCards = tableSize === 3 ? 27 : 32;
  if (!won || won.length !== tableSize || !won.every(w => Number.isInteger(w) && w >= 0 && w <= 16)) {
    throw badRequest('Số cây ăn được không hợp lệ.');
  }
  if (won.reduce((a, b) => a + b, 0) > maxDeckCards) {
    throw badRequest('Tổng số cây ăn vượt quá bộ bài.');
  }

  let finishType = null;
  let finishPoints = 0;
  if (body?.finish) {
    const type = String(body.finish.type || '');
    const pts = Number(body.finish.points);
    if (!ALLOWED_FINISH_TYPES.has(type) || !Number.isInteger(pts) || pts < 0 || pts > 48) {
      throw badRequest('Thông tin kết bài không hợp lệ.');
    }
    finishType = type;
    finishPoints = pts;
  }

  const winnerSeat = body?.winner === undefined || body?.winner === null ? null : Number(body.winner);
  if (winnerSeat !== null && (!Number.isInteger(winnerSeat) || winnerSeat < -1 || winnerSeat >= tableSize)) {
    throw badRequest('Vị trí người thắng lượt cuối không hợp lệ.');
  }

  const players = scores.map((score, seat) => ({
    userId: seat === 0 ? user.id : null,
    seat,
    playerName: seat === 0 ? user.displayName : BOT_NAMES[(seat - 1) % BOT_NAMES.length],
    isBot: seat !== 0,
    capturedCount: won[seat],
    score,
    result: score > 0 ? 'win' : score < 0 ? 'loss' : 'draw',
  }));

  return {
    mode: 'pve',
    tableSize,
    winnerSeat: winnerSeat !== null && winnerSeat >= 0 ? winnerSeat : null,
    finishType,
    finishPoints,
    rounds,
    players,
  };
}

module.exports = {
  validateRegister,
  validateLogin,
  validateProfileUpdate,
  validatePveMatch,
};
