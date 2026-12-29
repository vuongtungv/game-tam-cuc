'use strict';

const MAX_AVATAR_BYTES = 100 * 1024; // 100 KB binary max (160x160 webp/jpeg is typically 10-25 KB)
const DATA_URL_RE = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/;

function badRequest(message) {
  return Object.assign(Error(message), { status: 400 });
}

function detectMimeFromMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function parseAvatarDataUrl(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw badRequest('Vui lòng chọn file ảnh hợp lệ (JPG, PNG hoặc WebP).');
  }
  const match = DATA_URL_RE.exec(input.trim());
  if (!match) {
    throw badRequest('Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WebP.');
  }
  const declaredMime = match[1];
  const base64 = match[2].replace(/\s+/g, '');
  const data = Buffer.from(base64, 'base64');

  if (data.length < 32) {
    throw badRequest('File ảnh quá nhỏ hoặc bị hỏng.');
  }
  if (data.length > MAX_AVATAR_BYTES) {
    throw badRequest('Ảnh đại diện vượt quá giới hạn 100 KB sau khi nén.');
  }

  const detectedMime = detectMimeFromMagicBytes(data);
  if (!detectedMime || detectedMime !== declaredMime) {
    throw badRequest('Nội dung file không phải ảnh JPG/PNG/WebP hợp lệ.');
  }

  return { data, mime: detectedMime };
}

module.exports = { parseAvatarDataUrl, detectMimeFromMagicBytes, MAX_AVATAR_BYTES };
