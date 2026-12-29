'use strict';
// Shared constants between server/ and web/ (UMD: works in Node.js and Browser).
const TCConstants = (() => {
  const TABLE_SIZES = Object.freeze([2, 3, 4]);
  const MODES = Object.freeze({ PVE: 'pve', PVP: 'pvp' });
  const RANKS = Object.freeze(['Tốt', 'Mã', 'Pháo', 'Xe', 'Tượng', 'Sĩ', 'Tướng']);
  const BOT_NAMES = Object.freeze(['Ông Phúc', 'Cô Mai', 'Chú An', 'Bác Bình']);
  const TIE_TARGETS = Object.freeze({ 2: 8, 3: 3, 4: 2 });
  const CARDS_PER_PLAYER = Object.freeze({ 2: 16, 3: 9, 4: 8 });
  const TIMERS = Object.freeze({
    TURN_MS: 30_000,
    AUTO_FLIP_MS: 4_000,
    NEXT_ROUND_MS: 5_000,
  });

  return Object.freeze({
    TABLE_SIZES,
    MODES,
    RANKS,
    BOT_NAMES,
    TIE_TARGETS,
    CARDS_PER_PLAYER,
    TIMERS,
  });
})();

if (typeof module !== 'undefined') module.exports = TCConstants;
