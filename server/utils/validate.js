'use strict';
const { TABLE_SIZES, BOT_NAMES } = require('../../shared');

const USERNAME_RE = /^[a-zA-Z](?:[a-zA-Z0-9]|_(?=[a-zA-Z0-9]))*$/;
const INVISIBLE_OR_CTRL_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const LETTER_OR_DIGIT_RE = /[\p{L}\p{N}]/gu;

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'root', 'system', 'support', 'moderator', 'mod',
  'staff', 'official', 'tamcuc', 'tam_cuc', 'guest', 'bot', 'null', 'undefined',
  'anonymous', 'api', 'login', 'register', 'logout', 'profile', 'rooms',
]);

const WEAK_PASSWORDS = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890',
  'password', 'password1', 'password123', 'qwerty', 'qwerty123',
  'abc123', 'abcd1234', '111111', '000000', 'admin123', 'tamcuc123',
]);

const ALLOWED_FINISH_TYPES = new Set([
  'Kết đôi',
  'Kết ba',
  'Kết Tốt đen',
  'Kết Tứ tử',
  'Kết Ngũ tử',
  'Tốt đỏ đè Tốt đen',
]);

function badRequest(message, field = null) {
  return Object.assign(Error(message), { status: 400, field });
}

function cleanDisplayName(raw) {
  return String(raw ?? '')
    .replace(INVISIBLE_OR_CTRL_RE, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function validateDisplayNameValue(raw) {
  const displayName = cleanDisplayName(raw);
  if (!displayName) {
    throw badRequest('Vui lòng nhập tên hiển thị trên bàn.', 'displayName');
  }
  if (displayName.length < 2 || displayName.length > 24) {
    throw badRequest('Tên hiển thị phải dài từ 2 đến 24 ký tự.', 'displayName');
  }
  const visibleChars = displayName.match(LETTER_OR_DIGIT_RE) || [];
  if (visibleChars.length < 2) {
    throw badRequest('Tên hiển thị phải chứa ít nhất 2 ký tự chữ hoặc số.', 'displayName');
  }
  return displayName;
}

function validateUsernameValue(raw) {
  const username = String(raw ?? '').trim();
  if (username.length < 3 || username.length > 24) {
    throw badRequest('Tên đăng nhập phải dài từ 3 đến 24 ký tự.', 'username');
  }
  if (!USERNAME_RE.test(username)) {
    throw badRequest('Tên đăng nhập phải bắt đầu bằng chữ cái không dấu, chỉ gồm chữ, số và dấu gạch dưới (_), không có __ liên tiếp.', 'username');
  }
  if (RESERVED_USERNAMES.has(username.toLowerCase())) {
    throw badRequest('Tên đăng nhập này thuộc hệ thống, vui lòng chọn tên khác.', 'username');
  }
  return username;
}

function validatePasswordValue(raw, username = '') {
  const password = String(raw ?? '');
  if (!password) {
    throw badRequest('Vui lòng nhập mật khẩu.', 'password');
  }
  if (password.length < 6 || password.length > 72) {
    throw badRequest('Mật khẩu phải dài từ 6 đến 72 ký tự.', 'password');
  }
  if (password.trim() !== password || !/\S/.test(password)) {
    throw badRequest('Mật khẩu không được chứa khoảng trắng ở đầu hoặc cuối.', 'password');
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw badRequest('Mật khẩu phải gồm cả chữ cái và chữ số (ví dụ: TamCuc2026).', 'password');
  }
  if (username && password.toLowerCase() === username.toLowerCase()) {
    throw badRequest('Mật khẩu không được giống với tên đăng nhập.', 'password');
  }
  if (WEAK_PASSWORDS.has(password.toLowerCase())) {
    throw badRequest('Mật khẩu này quá phổ biến, vui lòng chọn mật khẩu an toàn hơn.', 'password');
  }
  return password;
}

function validateRegister(body) {
  const username = validateUsernameValue(body?.username);
  const displayName = validateDisplayNameValue(body?.displayName);
  const password = validatePasswordValue(body?.password, username);

  if (body?.confirmPassword !== undefined && String(body.confirmPassword) !== password) {
    throw badRequest('Mật khẩu nhập lại không khớp.', 'confirmPassword');
  }

  const avatarIndex = body?.avatarIndex === undefined ? 0 : Number(body.avatarIndex);
  if (!Number.isInteger(avatarIndex) || avatarIndex < 0 || avatarIndex > 3) {
    throw badRequest('Ảnh đại diện không hợp lệ.', 'avatarIndex');
  }
  return { username, displayName, password, avatarIndex };
}

function validateLogin(body) {
  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  if (!username) {
    throw badRequest('Vui lòng nhập tên đăng nhập.', 'username');
  }
  if (!password) {
    throw badRequest('Vui lòng nhập mật khẩu.', 'password');
  }
  return { username, password };
}

function validateProfileUpdate(body) {
  const out = {};
  if (body?.displayName !== undefined) {
    out.displayName = validateDisplayNameValue(body.displayName);
  }
  if (body?.avatarIndex !== undefined) {
    const avatarIndex = Number(body.avatarIndex);
    if (!Number.isInteger(avatarIndex) || avatarIndex < 0 || avatarIndex > 3) {
      throw badRequest('Ảnh đại diện không hợp lệ.', 'avatarIndex');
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
  validateUsernameValue,
  validateDisplayNameValue,
  validatePasswordValue,
};
