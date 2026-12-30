'use strict';
// Account, Profile, Match History & Leaderboard controller (PostgreSQL API v1).
function setupAccount({ escapeHtml, icon, popup, closeModal, avatarPositions, onAuthChange }) {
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
      throw new Error(data.error || 'Đã xảy ra lỗi kết nối máy chủ.');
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
          canvas.width = 160;
          canvas.height = 160;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh.'));
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, side, side, 0, 0, 160, 160);

          let dataUrl = canvas.toDataURL('image/webp', 0.82);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          }
          if (dataUrl.length > 130_000) {
            const mime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
            dataUrl = canvas.toDataURL(mime, 0.65);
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

  function openAuthModal(defaultTab = 'login') {
    let tab = defaultTab;
    let chosenAvatar = 0;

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
            <input id="authUsername" name="username" type="text" autocomplete="username" maxlength="24" placeholder="vd: tung_tamcuc" required>
          </div>
          ${isRegister ? `
          <div class="field">
            <label for="authDisplayName">Tên hiển thị trên bàn</label>
            <input id="authDisplayName" name="displayName" type="text" autocomplete="nickname" maxlength="24" placeholder="vd: Anh Tùng" required>
          </div>` : ''}
          <div class="field">
            <label for="authPassword">Mật khẩu</label>
            <input id="authPassword" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" maxlength="72" placeholder="${isRegister ? 'Tối thiểu 6 ký tự' : 'Nhập mật khẩu'}" required>
          </div>
          ${isRegister ? `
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

      document.querySelectorAll('[data-auth-tab]').forEach(btn => {
        btn.onclick = () => {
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

      const form = document.querySelector('#authForm');
      const errEl = document.querySelector('#authError');
      const submitBtn = document.querySelector('#authSubmit');
      form.onsubmit = async e => {
        e.preventDefault();
        errEl.textContent = '';
        submitBtn.disabled = true;
        try {
          const payload = isRegister
            ? {
                username: form.username.value.trim(),
                displayName: form.displayName.value.trim(),
                password: form.password.value,
                avatarIndex: chosenAvatar,
              }
            : {
                username: form.username.value.trim(),
                password: form.password.value,
              };
          const data = await api(isRegister ? '/auth/register' : '/auth/login', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setSession(data.user, data.stats, true);
          closeModal();
        } catch (err) {
          errEl.textContent = err.message;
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
                  <small class="avatar-hint">${pendingImageDataUrl ? `Đã chọn ảnh mới (~${sizeKb} KB) · Bấm <b>Lưu thay đổi</b> để áp dụng.` : 'Hỗ trợ JPG, PNG, WebP · Tự động cắt vuông 160×160.'}</small>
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
          ${renderPortrait(state.user.avatarIndex, state.user.avatarUrl, false)}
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
        logoutBtn.onclick = async () => {
          await api('/auth/logout', { method: 'POST' }).catch(() => {});
          setSession(null, null, state.dbReady);
          closeModal();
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

  async function openLeaderboardModal() {
    popup('<h2>Bảng xếp hạng</h2><p class="muted-note">Đang tải bảng xếp hạng…</p>', { wide: true });
    try {
      const data = await api('/leaderboard?limit=20', { method: 'GET' });
      const list = data.leaderboard || [];
      if (!list.length) {
        popup('<h2>Bảng xếp hạng</h2><p class="muted-note">Chưa có người chơi nào ghi nhận điểm. Hãy đăng nhập và hoàn thành ván bài đầu tiên!</p>', { wide: true });
        return;
      }
      const rows = list.map(entry => {
        const isMe = state.user && state.user.id === entry.userId;
        const rankBadge = entry.rank <= 3 ? `<span class="rank-medal r${entry.rank}">#${entry.rank}</span>` : `#${entry.rank}`;
        return `<tr class="${isMe ? 'me-row' : ''}">
          <td>${rankBadge}</td>
          <td><div class="lb-player">${renderPortrait(entry.avatarIndex, entry.avatarUrl, true)}<div><strong>${escapeHtml(entry.displayName)}</strong><small>@${escapeHtml(entry.username)}</small></div></div></td>
          <td class="${entry.totalScore >= 0 ? 'gain-text' : 'loss-text'}"><strong>${entry.totalScore > 0 ? '+' : ''}${entry.totalScore}</strong></td>
          <td>${entry.wins}/${entry.gamesPlayed}</td>
          <td>${entry.bestStreak}</td>
        </tr>`;
      }).join('');
      popup(`
        <h2>Bảng xếp hạng</h2>
        <p class="muted-note">Xếp theo tổng điểm tích lũy từ các ván đã lưu.</p>
        <table class="lb-table">
          <thead><tr><th>Hạng</th><th>Người chơi</th><th>Tổng điểm</th><th>Thắng/Ván</th><th>Chuỗi</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `, { wide: true });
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
    openAuthModal,
    openProfileModal,
    openLeaderboardModal,
    recordPveMatch,
  };
}
