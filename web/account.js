'use strict';
// Account, Profile, Match History & Leaderboard controller (PostgreSQL API v1).
function setupAccount({ escapeHtml, icon, popup, closeModal, avatarPositions, onAuthChange, onBeforeLogout, isInActiveMatch }) {
  const state = {
    user: null,
    stats: null,
    dbReady: false,
  };

  async function api(path, options = {}) {
    const res = await fetch('/api/v1' + path, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error(data.error || 'Đã xảy ra lỗi kết nối máy chủ.');
      if (data.field) err.field = data.field;
      throw err;
    }
    return data;
  }

  function isSafeAvatarUrl(url) {
    return typeof url === 'string' && (/^\/api\/v1\/users\/\d+\/avatar(\?v=\d+)?$/.test(url) || /^data:image\/(webp|jpeg|png);base64,/.test(url));
  }

  function renderPortrait(avatarIndex = 0, avatarUrl = null, mini = false) {
    const cls = mini ? 'mini-portrait' : 'portrait';
    if (isSafeAvatarUrl(avatarUrl)) {
      return `<i class="${cls} custom"><img src="${escapeHtml(avatarUrl)}" alt=""></i>`;
    }
    const pos = avatarPositions[avatarIndex] ?? 0;
    return `<i class="${cls}" style="--pos:${pos}%"></i>`;
  }

  function compressAvatarFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !String(file.type || '').startsWith('image/')) {
        return reject(new Error('Vui lòng chọn file ảnh (JPG, PNG hoặc WebP).'));
      }
      if (file.size > 15 * 1024 * 1024) {
        return reject(new Error('Ảnh gốc quá lớn (tối đa 15 MB).'));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không thể đọc file ảnh này.'));
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth, h = img.naturalHeight;
          if (!w || !h) return reject(new Error('Không thể đọc kích thước ảnh.'));
          const side = Math.min(w, h);
          const sx = Math.floor((w - side) / 2);
          const sy = Math.floor((h - side) / 2);
          const canvas = document.createElement('canvas');
          canvas.width = 256;
          canvas.height = 256;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);

          let dataUrl = canvas.toDataURL('image/webp', 0.84);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.86);
          }
          if (dataUrl.length > 130_000) {
            const mime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
            dataUrl = canvas.toDataURL(mime, 0.68);
          }
          resolve(dataUrl);
        };
        img.onerror = () => reject(new Error('Không thể đọc file ảnh này, hãy thử ảnh JPG/PNG khác.'));
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function avatarPickerHtml(selected = 0) {
    return `<div class="avatar-picker" role="radiogroup" aria-label="Chọn chân dung">${avatarPositions.map((pos, idx) =>
      `<button type="button" class="avatar-choice ${idx === selected ? 'active' : ''}" data-avatar="${idx}" aria-checked="${idx === selected}" role="radio" title="Chân dung ${idx + 1}">
        <i class="portrait" style="--pos:${pos}%"></i>
      </button>`
    ).join('')}</div>`;
  }

  function syncHeaderButton() {
    const btn = document.querySelector('#accountBtn');
    if (!btn) return;
    if (state.user) {
      btn.classList.add('signed-in');
      btn.title = state.user.displayName + ' (@' + state.user.username + ')';
      btn.setAttribute('aria-label', 'Tài khoản ' + state.user.displayName);
      btn.innerHTML = `${renderPortrait(state.user.avatarIndex, state.user.avatarUrl, true)}<span>${escapeHtml(state.user.displayName)}</span>`;
    } else {
      btn.classList.remove('signed-in');
      btn.title = 'Đăng nhập / Đăng ký';
      btn.setAttribute('aria-label', 'Đăng nhập hoặc đăng ký tài khoản');
      btn.innerHTML = icon('user') + '<span>Đăng nhập</span>';
    }
  }

  function setSession(user, stats, dbReady = state.dbReady) {
    state.user = user || null;
    state.stats = stats || null;
    state.dbReady = Boolean(dbReady);
    syncHeaderButton();
    if (typeof onAuthChange === 'function') onAuthChange(state);
  }

  async function init() {
    try {
      const data = await api('/auth/me', { method: 'GET' });
      setSession(data.user, data.stats, data.dbReady);
    } catch {
      setSession(null, null, false);
    }
  }

  const USERNAME_RE = /^[a-zA-Z](?:[a-zA-Z0-9]|_(?=[a-zA-Z0-9]))*$/;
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
  const eyeOpenSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOffSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.7 10.7 0 0 1 12 5c6.2 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.3M6.6 6.6A17.7 17.7 0 0 0 2 12s3.8 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/></svg>';

  function checkField(field, values) {
    const username = String(values.username || '').trim();
    const displayName = String(values.displayName || '').replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '').trim().replace(/\s+/g, ' ');
    const password = String(values.password || '');
    const confirmPassword = String(values.confirmPassword || '');

    if (field === 'username') {
      if (!username) return 'Vui lòng nhập tên đăng nhập.';
      if (values.isRegister) {
        if (username.length < 3 || username.length > 24) return 'Tên đăng nhập phải dài từ 3 đến 24 ký tự.';
        if (!USERNAME_RE.test(username)) return 'Bắt đầu bằng chữ không dấu, chỉ gồm chữ, số và dấu gạch dưới (_).';
        if (RESERVED_USERNAMES.has(username.toLowerCase())) return 'Tên đăng nhập này thuộc hệ thống, hãy chọn tên khác.';
      }
      return '';
    }
    if (field === 'displayName') {
      if (!displayName) return 'Vui lòng nhập tên hiển thị trên bàn.';
      if (displayName.length < 2 || displayName.length > 24) return 'Tên hiển thị phải dài từ 2 đến 24 ký tự.';
      if ((displayName.match(/[\p{L}\p{N}]/gu) || []).length < 2) return 'Tên hiển thị phải có ít nhất 2 ký tự chữ hoặc số.';
      return '';
    }
    if (field === 'password') {
      if (!password) return 'Vui lòng nhập mật khẩu.';
      if (values.isRegister) {
        if (password.length < 6 || password.length > 72) return 'Mật khẩu phải dài từ 6 đến 72 ký tự.';
        if (password.trim() !== password || !/\S/.test(password)) return 'Mật khẩu không được có khoảng trắng ở đầu hoặc cuối.';
        if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Mật khẩu cần gồm cả chữ cái và chữ số.';
        if (username && password.toLowerCase() === username.toLowerCase()) return 'Mật khẩu không được trùng tên đăng nhập.';
        if (WEAK_PASSWORDS.has(password.toLowerCase())) return 'Mật khẩu quá phổ biến, hãy chọn mật khẩu khác.';
      }
      return '';
    }
    if (field === 'confirmPassword') {
      if (!confirmPassword) return 'Vui lòng nhập lại mật khẩu.';
      if (confirmPassword !== password) return 'Mật khẩu nhập lại không khớp.';
      return '';
    }
    return '';
  }

  function passwordStrength(pwd) {
    if (!pwd) return { level: 0, label: '' };
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 10) score++;
    if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score++;
    if (/[0-9]/.test(pwd)) score++;
    if (/[^a-zA-Z0-9]/.test(pwd)) score++;
    if (pwd.length < 6 || WEAK_PASSWORDS.has(pwd.toLowerCase()) || !/[a-zA-Z]/.test(pwd) || !/[0-9]/.test(pwd)) {
      return { level: 1, label: 'Yếu' };
    }
    if (score >= 4) return { level: 3, label: 'Mạnh' };
    return { level: 2, label: 'Khá' };
  }

  function openAuthModal(defaultTab = 'login') {
    let tab = defaultTab;
    let chosenAvatar = 0;
    const draft = { username: '', displayName: '' };

    function render() {
      const isRegister = tab === 'register';
      const dbWarning = !state.dbReady
        ? '<p class="form-warn">Server chưa cấu hình <code>DATABASE_URL</code> (PostgreSQL). Hãy cấu hình trong <code>.env</code> để dùng tài khoản và lưu điểm.</p>'
        : '';

      popup(`
        <h2>${isRegister ? 'Tạo tài khoản mới' : 'Đăng nhập'}</h2>
        <div class="modal-tabs" role="tablist">
          <button type="button" role="tab" class="${!isRegister ? 'active' : ''}" data-auth-tab="login">Đăng nhập</button>
          <button type="button" role="tab" class="${isRegister ? 'active' : ''}" data-auth-tab="register">Đăng ký</button>
        </div>
        ${dbWarning}
        <form id="authForm" class="auth-form" novalidate>
          <div class="field">
            <label for="authUsername">Tên đăng nhập</label>
            <input id="authUsername" name="username" type="text" autocomplete="username" maxlength="24" placeholder="vd: tung_tamcuc" value="${escapeHtml(draft.username)}" required>
            ${isRegister ? '<small class="field-hint">3–24 ký tự, bắt đầu bằng chữ không dấu, chỉ gồm chữ, số và _</small>' : ''}
            <small class="field-error" id="err-username"></small>
          </div>
          ${isRegister ? `
          <div class="field">
            <label for="authDisplayName">Tên hiển thị trên bàn</label>
            <input id="authDisplayName" name="displayName" type="text" autocomplete="nickname" maxlength="24" placeholder="vd: Anh Tùng" value="${escapeHtml(draft.displayName)}" required>
            <small class="field-error" id="err-displayName"></small>
          </div>` : ''}
          <div class="field">
            <label for="authPassword">Mật khẩu</label>
            <div class="password-wrap">
              <input id="authPassword" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" maxlength="72" placeholder="${isRegister ? 'Ít nhất 6 ký tự (chữ + số)' : 'Nhập mật khẩu'}" required>
              <button type="button" class="pwd-toggle" data-toggle-pwd="authPassword" aria-label="Hiện mật khẩu">${eyeOpenSvg}</button>
            </div>
            ${isRegister ? '<div id="pwdStrength" class="pwd-strength" hidden><i></i><i></i><i></i><span></span></div>' : ''}
            <small class="field-error" id="err-password"></small>
          </div>
          ${isRegister ? `
          <div class="field">
            <label for="authConfirmPassword">Nhập lại mật khẩu</label>
            <div class="password-wrap">
              <input id="authConfirmPassword" name="confirmPassword" type="password" autocomplete="new-password" maxlength="72" placeholder="Nhập lại đúng mật khẩu ở trên" required>
              <button type="button" class="pwd-toggle" data-toggle-pwd="authConfirmPassword" aria-label="Hiện mật khẩu">${eyeOpenSvg}</button>
            </div>
            <small class="field-error" id="err-confirmPassword"></small>
          </div>
          <div class="field">
            <label>Chọn ảnh đại diện</label>
            ${avatarPickerHtml(chosenAvatar)}
          </div>` : ''}
          <p id="authError" class="form-error" role="alert"></p>
          <div class="buttons">
            <button type="submit" id="authSubmit" class="primary">${isRegister ? 'Đăng ký & Vào chơi' : 'Đăng nhập'}</button>
          </div>
        </form>
      `);

      const form = document.querySelector('#authForm');
      const errEl = document.querySelector('#authError');
      const submitBtn = document.querySelector('#authSubmit');

      const readValues = () => ({
        isRegister,
        username: form.username.value,
        displayName: isRegister ? form.displayName.value : '',
        password: form.password.value,
        confirmPassword: isRegister ? form.confirmPassword.value : '',
      });

      const showFieldError = (field, message) => {
        const msgEl = document.querySelector('#err-' + field);
        const inputEl = form.elements[field];
        if (msgEl) msgEl.textContent = message || '';
        if (inputEl) inputEl.classList.toggle('invalid', Boolean(message));
      };

      const updateStrength = () => {
        const bar = document.querySelector('#pwdStrength');
        if (!bar) return;
        const st = passwordStrength(form.password.value);
        bar.hidden = st.level === 0;
        bar.className = 'pwd-strength s' + st.level;
        const span = bar.querySelector('span');
        if (span) span.textContent = st.label ? 'Độ mạnh: ' + st.label : '';
      };

      form.username.oninput = () => {
        draft.username = form.username.value;
        showFieldError('username', '');
        errEl.textContent = '';
      };
      form.username.onblur = () => showFieldError('username', checkField('username', readValues()));

      if (isRegister) {
        form.displayName.oninput = () => {
          draft.displayName = form.displayName.value;
          showFieldError('displayName', '');
          errEl.textContent = '';
        };
        form.displayName.onblur = () => showFieldError('displayName', checkField('displayName', readValues()));

        form.confirmPassword.oninput = () => {
          showFieldError('confirmPassword', '');
          errEl.textContent = '';
        };
        form.confirmPassword.onblur = () => showFieldError('confirmPassword', checkField('confirmPassword', readValues()));
      }

      form.password.oninput = () => {
        showFieldError('password', '');
        errEl.textContent = '';
        if (isRegister) {
          updateStrength();
          if (form.confirmPassword.value) {
            showFieldError('confirmPassword', checkField('confirmPassword', readValues()));
          }
        }
      };
      form.password.onblur = () => showFieldError('password', checkField('password', readValues()));

      document.querySelectorAll('[data-toggle-pwd]').forEach(btn => {
        btn.onclick = () => {
          const inp = document.querySelector('#' + btn.dataset.togglePwd);
          if (!inp) return;
          const show = inp.type === 'password';
          inp.type = show ? 'text' : 'password';
          btn.innerHTML = show ? eyeOffSvg : eyeOpenSvg;
          btn.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
        };
      });

      document.querySelectorAll('[data-auth-tab]').forEach(btn => {
        btn.onclick = () => {
          draft.username = form.username.value;
          if (isRegister && form.displayName) draft.displayName = form.displayName.value;
          tab = btn.dataset.authTab;
          render();
        };
      });

      document.querySelectorAll('.avatar-choice').forEach(btn => {
        btn.onclick = () => {
          chosenAvatar = Number(btn.dataset.avatar);
          document.querySelectorAll('.avatar-choice').forEach(el => {
            const active = Number(el.dataset.avatar) === chosenAvatar;
            el.classList.toggle('active', active);
            el.setAttribute('aria-checked', String(active));
          });
        };
      });

      form.onsubmit = async e => {
        e.preventDefault();
        errEl.textContent = '';
        const vals = readValues();
        const fieldsToCheck = isRegister
          ? ['username', 'displayName', 'password', 'confirmPassword']
          : ['username', 'password'];
        let firstBad = null;
        for (const f of fieldsToCheck) {
          const msg = checkField(f, vals);
          showFieldError(f, msg);
          if (msg && !firstBad) firstBad = f;
        }
        if (firstBad) {
          form.elements[firstBad]?.focus();
          return;
        }

        submitBtn.disabled = true;
        try {
          const payload = isRegister
            ? {
                username: vals.username.trim(),
                displayName: vals.displayName.trim(),
                password: vals.password,
                confirmPassword: vals.confirmPassword,
                avatarIndex: chosenAvatar,
              }
            : {
                username: vals.username.trim(),
                password: vals.password,
              };
          const data = await api(isRegister ? '/auth/register' : '/auth/login', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSession(data.user, data.stats, true);
          closeModal();
        } catch (err) {
          if (err.field && form.elements[err.field]) {
            showFieldError(err.field, err.message);
            form.elements[err.field].focus();
          } else {
            errEl.textContent = err.message;
          }
          submitBtn.disabled = false;
        }
      };
    }

    render();
  }

  function formatDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  async function openProfileModal(defaultTab = 'stats') {
    if (!state.user) return openAuthModal('login');
    let tab = defaultTab;
    let editAvatar = state.user.avatarIndex;
    let pendingImageDataUrl = null;
    let clearCustom = false;
    let draftName = state.user.displayName;
    let history = null;

    function previewAvatarUrl() {
      if (pendingImageDataUrl) return pendingImageDataUrl;
      if (!clearCustom && state.user.avatarUrl) return state.user.avatarUrl;
      return null;
    }

    function render() {
      const s = state.stats || { gamesPlayed: 0, wins: 0, losses: 0, draws: 0, totalScore: 0, bestScore: 0, currentStreak: 0, bestStreak: 0 };
      const winRate = s.gamesPlayed ? Math.round((s.wins / s.gamesPlayed) * 100) : 0;
      const activeCustomUrl = previewAvatarUrl();
      const usingCustom = Boolean(activeCustomUrl);

      let tabBody = '';
      if (tab === 'stats') {
        const sizeKb = pendingImageDataUrl ? Math.max(1, Math.round((pendingImageDataUrl.length * 0.75) / 1024)) : 0;
        tabBody = `
          <div class="stat-grid">
            <div class="stat-box"><span>Tổng điểm</span><strong class="${s.totalScore >= 0 ? 'gain-text' : 'loss-text'}">${s.totalScore > 0 ? '+' : ''}${s.totalScore}</strong></div>
            <div class="stat-box"><span>Số ván</span><strong>${s.gamesPlayed}</strong><small>${s.wins}T · ${s.losses}B · ${s.draws}H</small></div>
            <div class="stat-box"><span>Tỷ lệ thắng</span><strong>${winRate}%</strong><small>Điểm cao nhất: +${s.bestScore}</small></div>
            <div class="stat-box"><span>Chuỗi thắng</span><strong>${s.bestStreak}</strong><small>Hiện tại: ${s.currentStreak}</small></div>
          </div>
          <h3>Cập nhật hồ sơ</h3>
          <form id="profileForm" class="auth-form" novalidate>
            <div class="field">
              <label for="profileDisplayName">Tên hiển thị</label>
              <input id="profileDisplayName" name="displayName" type="text" maxlength="24" value="${escapeHtml(draftName)}" required>
            </div>
            <div class="field">
              <label>Ảnh đại diện</label>
              <div class="avatar-upload-box">
                <div class="avatar-upload-preview">${renderPortrait(editAvatar, activeCustomUrl, false)}</div>
                <div class="avatar-upload-controls">
                  <div class="avatar-upload-btns">
                    <input id="avatarFileInput" type="file" accept="image/png,image/jpeg,image/webp" hidden>
                    <button type="button" id="uploadAvatarBtn">Tải ảnh từ máy</button>
                    ${usingCustom ? '<button type="button" id="removeAvatarBtn">Dùng ảnh mặc định</button>' : ''}
                  </div>
                  <small class="avatar-hint">${pendingImageDataUrl ? `Đã chọn ảnh mới (~${sizeKb} KB) · Bấm <b>Lưu thay đổi</b> để áp dụng.` : 'Hỗ trợ JPG, PNG, WebP · Tự động cắt vuông 256×256.'}</small>
                </div>
              </div>
              <small class="avatar-preset-label">Hoặc chọn chân dung dân gian:</small>
              ${avatarPickerHtml(usingCustom ? -1 : editAvatar)}
            </div>
            <p id="profileMsg" class="form-info" role="status"></p>
            <div class="buttons">
              <button type="submit" id="profileSave" class="primary">Lưu thay đổi</button>
              <button type="button" id="logoutBtn">Đăng xuất</button>
            </div>
          </form>
        `;
      } else {
        const rows = history === null
          ? '<p class="muted-note">Đang tải lịch sử đấu…</p>'
          : !history.length
            ? '<p class="muted-note">Bạn chưa có ván đấu nào được lưu. Hoàn thành một ván để ghi nhận điểm!</p>'
            : `<table><thead><tr><th>Thời gian</th><th>Bàn</th><th>Kết quả</th><th>Cây ăn</th><th>Điểm</th></tr></thead><tbody>${history.map(m => {
                const badge = m.result === 'win' ? '<span class="res-tag win">Thắng</span>' : m.result === 'loss' ? '<span class="res-tag loss">Thua</span>' : '<span class="res-tag draw">Hòa</span>';
                const detail = m.finishType ? '<small class="row-sub">' + escapeHtml(m.finishType) + '</small>' : '';
                return `<tr>
                  <td>${escapeHtml(formatDate(m.createdAt))}</td>
                  <td>${m.tableSize} người${detail}</td>
                  <td>${badge}</td>
                  <td>${m.capturedCount}</td>
                  <td class="${m.score > 0 ? 'gain-text' : m.score < 0 ? 'loss-text' : ''}"><strong>${m.score > 0 ? '+' : ''}${m.score}</strong></td>
                </tr>`;
              }).join('')}</tbody></table>`;
        tabBody = rows + '<div class="buttons"><button type="button" id="logoutBtn">Đăng xuất</button></div>';
      }

      popup(`
        <div class="profile-head">
          <button type="button" class="portrait-zoom-btn" id="myAvatarZoom" title="Bấm để xem ảnh đại diện phóng to">
            ${renderPortrait(state.user.avatarIndex, state.user.avatarUrl, false)}
            <span class="zoom-tip">Phóng to</span>
          </button>
          <div>
            <h2>${escapeHtml(state.user.displayName)}</h2>
            <p class="profile-handle">@${escapeHtml(state.user.username)}</p>
          </div>
        </div>
        <div class="modal-tabs" role="tablist">
          <button type="button" role="tab" class="${tab === 'stats' ? 'active' : ''}" data-profile-tab="stats">Thống kê & Hồ sơ</button>
          <button type="button" role="tab" class="${tab === 'history' ? 'active' : ''}" data-profile-tab="history">Lịch sử đấu</button>
        </div>
        ${tabBody}
      `, { wide: true });

      const myZoom = document.querySelector('#myAvatarZoom');
      if (myZoom) {
        myZoom.onclick = () => openAvatarViewer({
          name: state.user.displayName,
          avatarIndex: state.user.avatarIndex,
          avatarUrl: state.user.avatarUrl,
          onBack: () => openProfileModal(tab),
        });
      }

      document.querySelectorAll('[data-profile-tab]').forEach(btn => {
        btn.onclick = async () => {
          tab = btn.dataset.profileTab;
          render();
          if (tab === 'history' && history === null) {
            try {
              const res = await api('/matches/me?limit=25', { method: 'GET' });
              history = res.matches || [];
            } catch {
              history = [];
            }
            render();
          }
        };
      });

      const logoutBtn = document.querySelector('#logoutBtn');
      if (logoutBtn) {
        logoutBtn.onclick = () => {
          const inMatch = typeof isInActiveMatch === 'function' && isInActiveMatch();
          const uname = state.user ? '@' + escapeHtml(state.user.username) : '';
          popup(`
            <h2>${inMatch ? 'Đăng xuất giữa ván?' : 'Đăng xuất tài khoản?'}</h2>
            <p>${inMatch
              ? 'Bạn đang ngồi trong ván bài. Nếu đăng xuất lúc này, bài của bạn sẽ <strong>úp bỏ</strong> và ván này tính <strong>thua trắng (0 cây ăn)</strong>.'
              : 'Bạn có chắc muốn đăng xuất khỏi tài khoản <strong>' + uname + '</strong> không?'}</p>
            <div class="buttons">
              <button type="button" id="cancelLogout">Quay lại</button>
              <button type="button" id="confirmLogout" class="primary">Đăng xuất</button>
            </div>
          `);
          document.querySelector('#cancelLogout').onclick = () => openProfileModal(tab);
          document.querySelector('#confirmLogout').onclick = async () => {
            const btn = document.querySelector('#confirmLogout');
            if (btn) btn.disabled = true;
            if (typeof onBeforeLogout === 'function') {
              await Promise.resolve(onBeforeLogout()).catch(() => {});
            }
            await api('/auth/logout', { method: 'POST' }).catch(() => {});
            setSession(null, null, state.dbReady);
            closeModal();
          };
        };
      }

      const form = document.querySelector('#profileForm');
      if (form) {
        form.displayName.oninput = () => { draftName = form.displayName.value; };

        const fileInput = document.querySelector('#avatarFileInput');
        document.querySelector('#uploadAvatarBtn').onclick = () => fileInput.click();
        fileInput.onchange = async () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) return;
          const msg = document.querySelector('#profileMsg');
          msg.className = 'form-info';
          msg.textContent = 'Đang xử lý ảnh…';
          try {
            pendingImageDataUrl = await compressAvatarFile(file);
            clearCustom = false;
            render();
          } catch (err) {
            msg.className = 'form-error';
            msg.textContent = err.message;
          }
        };

        const removeBtn = document.querySelector('#removeAvatarBtn');
        if (removeBtn) {
          removeBtn.onclick = () => {
            pendingImageDataUrl = null;
            clearCustom = true;
            render();
          };
        }

        document.querySelectorAll('.avatar-choice').forEach(btn => {
          btn.onclick = () => {
            editAvatar = Number(btn.dataset.avatar);
            pendingImageDataUrl = null;
            clearCustom = true;
            render();
          };
        });

        form.onsubmit = async e => {
          e.preventDefault();
          const msg = document.querySelector('#profileMsg');
          const saveBtn = document.querySelector('#profileSave');
          msg.className = 'form-info';
          msg.textContent = '';
          saveBtn.disabled = true;
          try {
            const nextName = form.displayName.value.trim();
            let latest = null;
            if (pendingImageDataUrl) {
              latest = await api('/auth/avatar', {
                method: 'POST',
                body: JSON.stringify({ image: pendingImageDataUrl }),
              });
              pendingImageDataUrl = null;
              clearCustom = false;
              if (nextName && nextName !== latest.user.displayName) {
                latest = await api('/auth/profile', {
                  method: 'PATCH',
                  body: JSON.stringify({ displayName: nextName }),
                });
              }
            } else {
              latest = await api('/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify({
                  displayName: nextName,
                  avatarIndex: editAvatar,
                  clearAvatar: clearCustom,
                }),
              });
              clearCustom = false;
            }
            if (latest && latest.user) {
              draftName = latest.user.displayName;
              editAvatar = latest.user.avatarIndex;
              setSession(latest.user, latest.stats, true);
              render();
              const updatedMsg = document.querySelector('#profileMsg');
              if (updatedMsg) updatedMsg.textContent = 'Đã cập nhật hồ sơ & ảnh đại diện thành công.';
            }
          } catch (err) {
            msg.className = 'form-error';
            msg.textContent = err.message;
          } finally {
            const btn = document.querySelector('#profileSave');
            if (btn) btn.disabled = false;
          }
        };
      }
    }

    render();
    // Refresh latest stats in background (only re-render if user hasn't picked a draft image yet)
    api('/auth/me', { method: 'GET' })
      .then(data => {
        if (data.user) {
          setSession(data.user, data.stats, data.dbReady);
          if (document.querySelector('#modal')?.open && !pendingImageDataUrl && !clearCustom) {
            draftName = data.user.displayName;
            editAvatar = data.user.avatarIndex;
            render();
          }
        }
      })
      .catch(() => {});
  }

  function formatJoinDate(iso) {
    try {
      return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
      return '';
    }
  }

  function openAvatarViewer({ name = 'Người chơi', avatarIndex = 0, avatarUrl = null, onBack = null } = {}) {
    const safeCustom = isSafeAvatarUrl(avatarUrl);
    const pos = avatarPositions[avatarIndex] ?? 0;
    const visual = safeCustom
      ? `<div class="avatar-lightbox-frame custom"><img src="${escapeHtml(avatarUrl)}" alt="Ảnh đại diện của ${escapeHtml(name)}"></div>`
      : `<div class="avatar-lightbox-frame preset" style="--pos:${pos}%" role="img" aria-label="Ảnh đại diện của ${escapeHtml(name)}"></div>`;

    popup(`
      <div class="avatar-lightbox">
        <h2>Ảnh đại diện</h2>
        ${visual}
        <p class="avatar-lightbox-name">${escapeHtml(name)}</p>
        <div class="buttons">
          ${onBack ? '<button type="button" id="avatarBackBtn">← Quay lại</button>' : ''}
          <button type="button" id="avatarCloseBtn" class="primary">Đóng</button>
        </div>
      </div>
    `);

    if (onBack) {
      const backBtn = document.querySelector('#avatarBackBtn');
      if (backBtn) backBtn.onclick = () => onBack();
    }
    const closeBtn = document.querySelector('#avatarCloseBtn');
    if (closeBtn) closeBtn.onclick = () => closeModal();
  }

  async function openPlayerModal(info, { onBack = null } = {}) {
    if (!info) return;
    const baseName = info.name || info.displayName || 'Người chơi';
    const baseAvIdx = Number.isInteger(info.avatarIndex) ? info.avatarIndex : 0;
    const baseAvUrl = info.avatarUrl || null;

    const backBar = onBack ? '<button type="button" id="playerBackBtn" class="link-btn back-inline">← Quay lại</button>' : '';

    // Bot or Guest (no PostgreSQL account ID)
    if (!info.userId) {
      const roleTag = info.isBot
        ? '<span class="tag bot">Đối thủ máy (AI)</span>'
        : '<span class="tag guest">Người chơi khách</span>';
      const note = info.isBot
        ? 'Người chơi máy đánh tự động theo chiến thuật Tam Cúc truyền thống.'
        : 'Người chơi này đang tham gia với tư cách khách nên chưa có tài khoản lưu thống kê và lịch sử đấu.';

      popup(`
        ${backBar}
        <div class="profile-head player-view-head">
          <button type="button" class="portrait-zoom-btn" id="playerAvatarZoom" title="Bấm để xem ảnh đại diện phóng to">
            ${renderPortrait(baseAvIdx, baseAvUrl, false)}
            <span class="zoom-tip">Phóng to</span>
          </button>
          <div>
            <h2>${escapeHtml(baseName)}</h2>
            <div class="player-role-row">${roleTag}</div>
          </div>
        </div>
        <p class="muted-note">${note}</p>
        <div class="buttons">
          <button type="button" id="viewAvatarBigBtn">Xem ảnh đại diện lớn</button>
          <button type="button" id="closePlayerModal" class="primary">Đóng</button>
        </div>
      `);

      const openZoom = () => openAvatarViewer({
        name: baseName,
        avatarIndex: baseAvIdx,
        avatarUrl: baseAvUrl,
        onBack: () => openPlayerModal(info, { onBack }),
      });
      if (onBack && document.querySelector('#playerBackBtn')) {
        document.querySelector('#playerBackBtn').onclick = () => onBack();
      }
      document.querySelector('#playerAvatarZoom').onclick = openZoom;
      document.querySelector('#viewAvatarBigBtn').onclick = openZoom;
      document.querySelector('#closePlayerModal').onclick = () => closeModal();
      return;
    }

    // Registered account: fetch public stats & recent matches from PostgreSQL
    popup(`
      ${backBar}
      <div class="profile-head player-view-head">
        ${renderPortrait(baseAvIdx, baseAvUrl, false)}
        <div>
          <h2>${escapeHtml(baseName)}</h2>
          <p class="profile-handle">Đang tải thông tin người chơi…</p>
        </div>
      </div>
    `, { wide: true });

    try {
      const data = await api('/users/' + encodeURIComponent(info.userId) + '/profile', { method: 'GET' });
      const u = data.user;
      const s = data.stats || { gamesPlayed: 0, wins: 0, losses: 0, draws: 0, totalScore: 0, bestScore: 0, currentStreak: 0, bestStreak: 0 };
      const recent = data.recentMatches || [];
      const winRate = s.gamesPlayed ? Math.round((s.wins / s.gamesPlayed) * 100) : 0;
      const isMe = state.user && state.user.id === u.id;

      const recentHtml = recent.length
        ? `<table><thead><tr><th>Thời gian</th><th>Bàn</th><th>Kết quả</th><th>Cây ăn</th><th>Điểm</th></tr></thead><tbody>${recent.map(m => {
            const badge = m.result === 'win' ? '<span class="res-tag win">Thắng</span>' : m.result === 'loss' ? '<span class="res-tag loss">Thua</span>' : '<span class="res-tag draw">Hòa</span>';
            const modeTxt = m.mode === 'pvp' ? 'Online' : 'Với máy';
            const detail = m.finishType ? '<small class="row-sub">' + escapeHtml(m.finishType) + '</small>' : '';
            return `<tr>
              <td>${escapeHtml(formatDate(m.createdAt))}</td>
              <td>${m.tableSize} người · ${modeTxt}${detail}</td>
              <td>${badge}</td>
              <td>${m.capturedCount}</td>
              <td class="${m.score > 0 ? 'gain-text' : m.score < 0 ? 'loss-text' : ''}"><strong>${m.score > 0 ? '+' : ''}${m.score}</strong></td>
            </tr>`;
          }).join('')}</tbody></table>`
        : '<p class="muted-note">Người chơi này chưa có ván đấu nào được ghi nhận.</p>';

      popup(`
        ${backBar}
        <div class="profile-head player-view-head">
          <button type="button" class="portrait-zoom-btn" id="playerAvatarZoom" title="Bấm để xem ảnh đại diện phóng to">
            ${renderPortrait(u.avatarIndex, u.avatarUrl, false)}
            <span class="zoom-tip">Phóng to</span>
          </button>
          <div>
            <h2>${escapeHtml(u.displayName)}${isMe ? ' <span class="tag me">Bạn</span>' : ''}</h2>
            <p class="profile-handle">@${escapeHtml(u.username)} · Tham gia ${escapeHtml(formatJoinDate(u.createdAt))}</p>
          </div>
        </div>
        <div class="stat-grid">
          <div class="stat-box"><span>Tổng điểm</span><strong class="${s.totalScore >= 0 ? 'gain-text' : 'loss-text'}">${s.totalScore > 0 ? '+' : ''}${s.totalScore}</strong></div>
          <div class="stat-box"><span>Số ván</span><strong>${s.gamesPlayed}</strong><small>${s.wins}T · ${s.losses}B · ${s.draws}H</small></div>
          <div class="stat-box"><span>Tỷ lệ thắng</span><strong>${winRate}%</strong><small>Cao nhất: +${s.bestScore}</small></div>
          <div class="stat-box"><span>Chuỗi thắng</span><strong>${s.bestStreak}</strong><small>Hiện tại: ${s.currentStreak}</small></div>
        </div>
        <h3>10 ván gần nhất</h3>
        ${recentHtml}
        <div class="buttons">
          <button type="button" id="viewAvatarBigBtn">Xem ảnh đại diện</button>
          ${isMe ? '<button type="button" id="editOwnProfileBtn" class="primary">Chỉnh sửa hồ sơ</button>' : '<button type="button" id="closePlayerModal" class="primary">Đóng</button>'}
        </div>
      `, { wide: true });

      const openZoom = () => openAvatarViewer({
        name: u.displayName,
        avatarIndex: u.avatarIndex,
        avatarUrl: u.avatarUrl,
        onBack: () => openPlayerModal(info, { onBack }),
      });
      if (onBack && document.querySelector('#playerBackBtn')) {
        document.querySelector('#playerBackBtn').onclick = () => onBack();
      }
      document.querySelector('#playerAvatarZoom').onclick = openZoom;
      document.querySelector('#viewAvatarBigBtn').onclick = openZoom;
      const editBtn = document.querySelector('#editOwnProfileBtn');
      if (editBtn) editBtn.onclick = () => openProfileModal('stats');
      const closeBtn = document.querySelector('#closePlayerModal');
      if (closeBtn) closeBtn.onclick = () => closeModal();
    } catch (err) {
      popup(`
        ${backBar}
        <h2>Thông tin người chơi</h2>
        <p class="form-error">${escapeHtml(err.message)}</p>
        <div class="buttons"><button type="button" id="closePlayerModal" class="primary">Đóng</button></div>
      `);
      if (onBack && document.querySelector('#playerBackBtn')) {
        document.querySelector('#playerBackBtn').onclick = () => onBack();
      }
      document.querySelector('#closePlayerModal').onclick = () => closeModal();
    }
  }

  async function openLeaderboardModal() {
    popup('<h2>Bảng xếp hạng</h2><p class="muted-note">Đang tải bảng xếp hạng…</p>', { wide: true });
    try {
      const data = await api('/leaderboard?limit=20', { method: 'GET' });
      const list = data.leaderboard || [];
      if (!list.length) {
        popup('<h2>Bảng xếp hạng</h2><p class="muted-note">Chưa có người chơi nào ghi nhận điểm. Hãy đăng nhập và hoàn thành ván bài đầu tiên!</p>', { wide: true });
        return;
      }
      const rows = list.map((entry, idx) => {
        const isMe = state.user && state.user.id === entry.userId;
        const rankBadge = entry.rank <= 3 ? `<span class="rank-medal r${entry.rank}">#${entry.rank}</span>` : `#${entry.rank}`;
        return `<tr class="lb-clickable ${isMe ? 'me-row' : ''}" data-lb-idx="${idx}" title="Bấm để xem hồ sơ ${escapeHtml(entry.displayName)}">
          <td>${rankBadge}</td>
          <td><div class="lb-player">${renderPortrait(entry.avatarIndex, entry.avatarUrl, true)}<div><strong>${escapeHtml(entry.displayName)}</strong><small>@${escapeHtml(entry.username)}</small></div></div></td>
          <td class="${entry.totalScore >= 0 ? 'gain-text' : 'loss-text'}"><strong>${entry.totalScore > 0 ? '+' : ''}${entry.totalScore}</strong></td>
          <td>${entry.wins}/${entry.gamesPlayed}</td>
          <td>${entry.bestStreak}</td>
        </tr>`;
      }).join('');
      popup(`
        <h2>Bảng xếp hạng</h2>
        <p class="muted-note">Xếp theo tổng điểm tích lũy · Bấm vào người chơi để xem hồ sơ & ảnh đại diện.</p>
        <table class="lb-table">
          <thead><tr><th>Hạng</th><th>Người chơi</th><th>Tổng điểm</th><th>Thắng/Ván</th><th>Chuỗi</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `, { wide: true });
      document.querySelectorAll('[data-lb-idx]').forEach(row => {
        row.onclick = () => {
          const entry = list[Number(row.dataset.lbIdx)];
          if (!entry) return;
          openPlayerModal({
            userId: entry.userId,
            name: entry.displayName,
            username: entry.username,
            avatarIndex: entry.avatarIndex,
            avatarUrl: entry.avatarUrl,
            isBot: false,
          }, { onBack: openLeaderboardModal });
        };
      });
    } catch (err) {
      popup(`<h2>Bảng xếp hạng</h2><p class="form-error">${escapeHtml(err.message)}</p>`, { wide: true });
    }
  }

  async function recordPveMatch(g) {
    if (!state.user || !state.dbReady) return null;
    try {
      const data = await api('/matches/pve', {
        method: 'POST',
        body: JSON.stringify({
          tableSize: g.n,
          rounds: g.round,
          scores: g.scores,
          won: g.won,
          winner: g.winner,
          finish: g.finish ? { type: g.finish.type, points: g.finish.points } : null,
        }),
      });
      if (data.stats) {
        state.stats = data.stats;
        if (typeof onAuthChange === 'function') onAuthChange(state);
      }
      return data;
    } catch {
      return null;
    }
  }

  return {
    state,
    init,
    renderPortrait,
    openAvatarViewer,
    openPlayerModal,
    openAuthModal,
    openProfileModal,
    openLeaderboardModal,
    recordPveMatch,
  };
}
