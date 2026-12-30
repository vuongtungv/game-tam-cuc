'use strict';
const $ = s => document.querySelector(s);
const HTML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPE[ch]);

const icons = {
  group:'M15 21v-2c0-5-13-5-13 0v2M22 21v-2q0-4-5-4M15 4a4 4 0 0 1 0 8M12 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  down:'m6 9 6 6 6-6', next:'M4 12h16m-6-6 6 6-6 6',
  restart:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  book:'M12 6q-4-3-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  mute:'M3 9h4l5-5v16l-5-5H3zM17 9l5 6m0-6-5 6',
  sound:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q6 7 0 14',
  cards:'M10 4h10v16H10zM7 6l-5 1 3 13 2-.5M15 10v4m-2-2h4',
  light:'M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9zM10 22h4',
  hide:'M2 2l20 20M9 5c5-2 10 1 13 7q-1 3-4 5M5 6q-2 2-4 6 5 9 14 7M9 9a4 4 0 0 0 6 6',
  user:'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  trophy:'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3',
  leave:'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  rooms:'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'
};
const icon = id => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[id]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(el=>{
  el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon));
  if(el.title)el.setAttribute('aria-label',el.title);
});

// Thin game adapter: currently backed by local TC engine (offline/PvE),
// designed so online multiplayer (WebSocket/API) can plug in cleanly.
const gameClient = {
  newGame: n => TC.newGame(n),
  declare: (state, cards) => TC.declare(state, cards),
  check: (state, cards, hide) => TC.check(state, cards, hide),
  combo: cards => TC.combo(cards),
  limit: state => TC.limit(state),
  play: (state, cards, hide) => TC.play(state, cards, hide),
  reveal: state => TC.reveal(state),
  isLast: state => TC.isLast(state),
  next: state => TC.next(state),
  hint: state => TC.hint(state),
};

const tableSound=setupTableSound($('#sound'),icon);
let g=null, currentMode='pvp', lobbyTab='pvp', lobbySize=null, onlineCreateSize=3;
let onlineRoom=null, onlineState=null, onlinePrevKey='', onlinePrevPlaced=0;
let roomsPageOpen=false, roomsPageFilter='all', roomsPageSize=0, roomsPageQuery='', goHomeAfterLeave=false;
let selected=[], timer, turnTimer, dealTimer, dealing=false;
const botNames=typeof TCConstants!=='undefined'?TCConstants.BOT_NAMES.slice(0,3):['Ông Phúc','Cô Mai','Chú An'];
const names=['Bạn',...botNames];
const ranks=typeof TCConstants!=='undefined'?TCConstants.RANKS:['Tốt','Mã','Pháo','Xe','Tượng','Sĩ','Tướng'];
const tieTargets=typeof TCConstants!=='undefined'?TCConstants.TIE_TARGETS:{2:8,3:3,4:2};
const avatarPositions=[0,33.333,66.667,100];
let seatAvatarIndices=[0,1,2,3];
const tableConfigs=[
  {size:2, cards:16, bots:1, tie:8, desc:'1 đối thủ máy · Đấu tay đôi kịch tính'},
  {size:3, cards:9, bots:2, tie:3, desc:'2 đối thủ máy · Bỏ 2 Tướng, 2 Sĩ, 1 Tốt đen'},
  {size:4, cards:8, bots:3, tie:2, desc:'3 đối thủ máy · Bàn Tam Cúc truyền thống'},
];
const modal=$('#modal');
const lobby=$('#lobby');
const closeIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
function popup(html,{wide=false}={}){
  modal.classList.toggle('wide',wide);
  modal.innerHTML='<button type="button" aria-label="Đóng" class="close">'+closeIcon+'</button><div class="modal-body">'+html+'</div>';
  modal.querySelector('.close').onclick=()=>modal.close();
  if(!modal.open) modal.showModal();
}
modal.onclick=e=>{if(e.target===modal)modal.close()};
$('#rules').onclick=()=>popup($('#guide').innerHTML,{wide:true});

function syncPlayerIdentity(authState) {
  const u=authState.user;
  names[0]=u?u.displayName:'Bạn';
  const myAv=u?u.avatarIndex:0;
  const others=[0,1,2,3].filter(idx=>idx!==myAv);
  seatAvatarIndices=[myAv,...others];
  if(online) {
    const id=online.state.identity;
    const expectedId=u?('u:'+u.id):null;
    const switchedIdentity=Boolean(u ? (id?.id!==expectedId) : (id && !id.isGuest));
    const avatarChanged=Boolean(u && id && id.id===expectedId && (id.avatarUrl!==u.avatarUrl || id.avatarIndex!==u.avatarIndex || id.name!==u.displayName));
    if(switchedIdentity) {
      if(onlineRoom) {
        goHomeAfterLeave=true;
        if(online.state.connected) online.leaveRoom();
        onlineRoom=null;
        onlineState=null;
        onlinePrevKey='';
        onlinePrevPlaced=0;
        showLobby(lobbySize, 'pvp');
        setTimeout(()=>online.reconnect(), 60);
        return;
      }
      online.reconnect();
    } else if(avatarChanged && !onlineRoom) {
      online.reconnect();
    }
  }
  if(!g && !onlineRoom && !lobby.hidden) {
    renderLobbyAuthBanner();
    if(roomsPageOpen) renderRoomsPageGrid();
    else if(lobbyTab==='pvp') renderOnlineLobbyBody();
  } else if(g && !dealing && g.phase!=='end') {
    $('#self').innerHTML=person(0);
  }
}

async function recordPveForfeitIfActive() {
  if(currentMode!=='pve' || !g || g.phase==='end' || !account.state.user) return;
  const target=tieTargets[g.n]||2;
  const scores=[-target, target, ...Array(Math.max(0,g.n-2)).fill(0)];
  const won=[0, target, ...Array(Math.max(0,g.n-2)).fill(0)];
  await account.recordPveMatch({ n:g.n, round:g.round, scores, won, winner:1, finish:null });
}

const account=setupAccount({
  escapeHtml,
  icon,
  popup,
  closeModal:()=>modal.close(),
  avatarPositions,
  onAuthChange:syncPlayerIdentity,
  isInActiveMatch:()=>Boolean((g && g.phase!=='end') || (onlineRoom && onlineRoom.status==='playing')),
  onBeforeLogout:async()=>{
    await recordPveForfeitIfActive();
    if(currentMode==='pve' && g && g.phase!=='end') {
      showLobby(g.n, 'pvp');
    }
  },
});
const online=setupOnlineClient({
  onStatus:()=>{
    if(!g && !onlineRoom && !lobby.hidden) {
      if(roomsPageOpen) renderRoomsPageStatus();
      else if(lobbyTab==='pvp') renderOnlineLobbyBody();
    }
  },
  onRooms:rooms=>{
    updateRoomsBadge(rooms);
    if(!g && !onlineRoom && !lobby.hidden) {
      if(roomsPageOpen) renderRoomsPageGrid();
      else if(lobbyTab==='pvp') renderOnlineLobbyBody();
    }
  },
  onRoomState:(room, state, event)=>{
    onlineRoom=room;
    onlineState=state;
    roomsPageOpen=false;
    if(modal.open) modal.close();
    if(room.status==='waiting' || !state) {
      renderWaitingRoom(room);
    } else {
      renderOnlineTable(room, state, event);
    }
  },
  onRoomLeft:rooms=>{
    onlineRoom=null;
    onlineState=null;
    onlinePrevKey='';
    onlinePrevPlaced=0;
    updateRoomsBadge(rooms);
    if(goHomeAfterLeave) {
      goHomeAfterLeave=false;
      showLobby(lobbySize, 'pvp');
    } else {
      showRoomsPage();
    }
  },
  onError:msg=>{
    const errEl=$('#roomsPageError')||$('#createRoomError')||$('#onlineError');
    if(errEl) errEl.textContent=msg;
    else announce(msg);
  },
});
$('#accountBtn').onclick=()=>account.state.user?account.openProfileModal('stats'):account.openAuthModal('login');
$('#leaderboardBtn').onclick=()=>account.openLeaderboardModal();
$('#roomsMenuBtn').onclick=()=>{
  if(g || onlineRoom)return;
  if(roomsPageOpen) showLobby(lobbySize, 'pvp');
  else showRoomsPage();
};
function setLeaveButton(visible, label='Thoát game') {
  const btn=$('#leaveRoomBtn');
  if(!btn)return;
  btn.hidden=!visible;
  btn.title=label;
  btn.setAttribute('aria-label', label);
  const span=btn.querySelector('span');
  if(span) span.textContent=label;
}

$('#leaveRoomBtn').onclick=()=>{
  if(onlineRoom) {
    if(onlineRoom.status==='playing') {
      popup('<h2>Thoát ván đang chơi?</h2><p>Nếu bạn thoát giữa ván, bài của bạn sẽ <strong>úp bỏ</strong> (không có máy đánh thay) và ván này tính <strong>thua trắng (0 cây ăn)</strong>.</p><div class="buttons"><button id="cancelLeave">Ở lại</button><button class="primary" id="confirmLeave">Thoát game</button></div>');
      $('#cancelLeave').onclick=()=>modal.close();
      $('#confirmLeave').onclick=()=>{modal.close(); goHomeAfterLeave=false; online.leaveRoom()};
    } else {
      goHomeAfterLeave=false;
      online.leaveRoom();
    }
    return;
  }
  if(g) {
    if(g.phase!=='end') {
      popup('<h2>Thoát game?</h2><p>Ván đấu hiện tại sẽ kết thúc, tính <strong>thua trắng (0 cây ăn)</strong> và quay về màn Danh sách bàn.</p><div class="buttons"><button id="cancelLeave">Ở lại</button><button class="primary" id="confirmLeave">Thoát game</button></div>');
      $('#cancelLeave').onclick=()=>modal.close();
      $('#confirmLeave').onclick=()=>{modal.close(); recordPveForfeitIfActive(); showRoomsPage()};
    } else {
      showRoomsPage();
    }
  }
};
function confirmNew(n) {
  if(currentMode!=='pve')return;
  popup('<h2>Chia lại bài?</h2><p>Ván đấu với máy hiện tại sẽ kết thúc và chia lại bài mới cho bàn '+escapeHtml(n)+' người.</p><div class="buttons"><button id="cancel">Quay lại</button><button class="primary" id="deal">Chia bài</button></div>');
  $('#cancel').onclick=()=>modal.close();
  $('#deal').onclick=()=>start(n);
}

function setRoute(path, replace=false) {
  if(location.pathname===path)return;
  try {
    if(replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
  } catch {}
}

function goHome() {
  if(g && g.phase!=='end') {
    popup('<h2>Về sảnh chính?</h2><p>Ván đấu hiện tại sẽ kết thúc và tính <strong>thua trắng (0 cây ăn)</strong>.</p><div class="buttons"><button id="cancelHome">Ở lại</button><button class="primary" id="confirmHome">Về sảnh chính</button></div>');
    $('#cancelHome').onclick=()=>modal.close();
    $('#confirmHome').onclick=()=>{modal.close(); recordPveForfeitIfActive(); showLobby(g.n, 'pvp')};
    return;
  }
  if(onlineRoom) {
    if(onlineRoom.status==='playing') {
      popup('<h2>Về sảnh chính?</h2><p>Nếu bạn rời giữa ván online, bài của bạn sẽ <strong>úp bỏ</strong> và tính <strong>thua trắng (0 cây ăn)</strong>.</p><div class="buttons"><button id="cancelHome">Ở lại</button><button class="primary" id="confirmHome">Thoát & Về sảnh</button></div>');
      $('#cancelHome').onclick=()=>modal.close();
      $('#confirmHome').onclick=()=>{modal.close(); goHomeAfterLeave=true; online.leaveRoom()};
      return;
    }
    goHomeAfterLeave=true;
    online.leaveRoom();
    return;
  }
  showLobby(lobbySize, 'pvp');
}

$('#homeLogo').onclick=e=>{
  if(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)return;
  e.preventDefault();
  goHome();
};

window.addEventListener('popstate',()=>{
  if(g || onlineRoom)return;
  $('main').addEventListener('click', e=>{
  const personEl=e.target.closest('.person[data-seat-view]');
  if(!personEl)return;
  const idx=Number(personEl.dataset.seatView);
  if(currentMode==='pvp' && onlineRoom) {
    const p=onlineRoom.players?.[idx];
    if(p) account.openPlayerModal(p);
    return;
  }
  if(g) {
    if(idx===0) {
      if(account.state.user) account.openProfileModal('stats');
      else account.openPlayerModal({ userId:null, name:names[0], avatarIndex:seatAvatarIndices[0]??0, avatarUrl:null, isBot:false });
    } else {
      account.openPlayerModal({ userId:null, name:names[idx], avatarIndex:seatAvatarIndices[idx]??idx, avatarUrl:null, isBot:true });
    }
  }
});

if(location.pathname==='/rooms') showRoomsPage(false);
  else showLobby(lobbySize, 'pvp', false);
});

$('#restart').onclick=()=>{if(g && currentMode==='pve') confirmNew(g.n)};

function selectLobbySize(n) {
  lobbySize=n;
  for(const cardEl of lobby.querySelectorAll('[data-lobby-size]')){
    const active=Number(cardEl.dataset.lobbySize)===n;
    cardEl.classList.toggle('active',active);
    cardEl.setAttribute('aria-pressed',String(active));
  }
  const enterBtn=$('#enterGame');
  if(enterBtn){
    enterBtn.disabled=!n;
    enterBtn.innerHTML=(n?'Vào bàn '+n+' người':'Vào bàn chơi')+icon('next');
  }
}

function stopDealing() {
  dealing=false;
  clearTimeout(dealTimer);
}

function renderLobbyAuthBanner() {
  const banner=$('#lobbyAuth');
  if(!banner)return;
  if(account.state.user) {
    const s=account.state.stats;
    const scoreTxt=s?` · Tổng điểm: <b>${s.totalScore>0?'+':''}${s.totalScore}</b> (${s.wins} thắng / ${s.gamesPlayed} ván)`:'';
    banner.innerHTML=`Xin chào <strong>${escapeHtml(account.state.user.displayName)}</strong>${scoreTxt} <button type="button" class="link-btn" id="lobbyProfile">Hồ sơ</button>`;
    $('#lobbyProfile').onclick=()=>account.openProfileModal('stats');
  } else {
    banner.innerHTML='Đang chơi với tư cách khách · <button type="button" class="link-btn" id="lobbyLogin">Đăng nhập / Đăng ký</button> để lưu lịch sử & đua bảng xếp hạng.';
    $('#lobbyLogin').onclick=()=>account.openAuthModal('login');
  }
}

function showLobby(preset=null, tab=lobbyTab, pushUrl=true) {
  stopDealing();
  clearTimeout(flipTimer);
  clearTimeout(turnTimer);
  clearTimeout(timer);
  modal.close();
  faces.disconnect();
  g=null;
  onlineRoom=null;
  onlineState=null;
  onlinePrevKey='';
  onlinePrevPlaced=0;
  roomsPageOpen=false;
  currentMode=tab==='pvp'?'pvp':'pve';
  lobbyTab=tab==='pvp'?'pvp':'pve';
  selected=[];
  lobbySize=preset;
  delete $('main').dataset.players;
  $('main').className='lobby';
  $('#restart').disabled=true;
  setLeaveButton(false);
  $('#roomPill').hidden=true;
  $('#roomsMenuBtn').hidden=false;
  $('#roomsMenuBtn').classList.remove('active');
  if(pushUrl) setRoute('/');
  $('#seats').replaceChildren();
  $('#self').replaceChildren();
  $('#hand').replaceChildren();
  $('#hand').className='';
  $('#trick').replaceChildren();
  $('#status').replaceChildren();
  $('#actions').replaceChildren();
  $('#notice').textContent='';
  lobby.hidden=false;
  lobby.innerHTML=`
    <div class="lobby-card">
      <div class="round">Bài dân gian Việt Nam</div>
      <div class="mode-tabs" role="tablist" aria-label="Chọn chế độ chơi">
        <button type="button" role="tab" class="${lobbyTab==='pvp'?'active':''}" data-mode-tab="pvp">Chơi online (PvP)</button>
        <button type="button" role="tab" class="${lobbyTab==='pve'?'active':''}" data-mode-tab="pve">Đấu với máy</button>
      </div>
      <div id="lobbyBody"></div>
      <p id="lobbyAuth" class="lobby-auth"></p>
    </div>`;
  lobby.querySelectorAll('[data-mode-tab]').forEach(btn=>{
    btn.onclick=()=>{
      const nextTab=btn.dataset.modeTab;
      if(nextTab===lobbyTab)return;
      lobbyTab=nextTab;
      currentMode=nextTab;
      lobby.querySelectorAll('[data-mode-tab]').forEach(el=>el.classList.toggle('active', el.dataset.modeTab===lobbyTab));
      renderLobbyBody();
    };
  });
  renderLobbyBody();
  renderLobbyAuthBanner();
}

function renderLobbyBody() {
  const body=$('#lobbyBody');
  if(!body)return;
  if(lobbyTab==='pve') {
    body.innerHTML=`
      <h2>Chọn số lượng người chơi</h2>
      <p class="lobby-sub">Chọn cỡ bàn bạn muốn tham gia với máy trước khi chia bài.</p>
      <div class="lobby-grid" role="group" aria-label="Chọn cỡ bàn">${tableConfigs.map(cfg=>`
        <button type="button" class="lobby-option" data-lobby-size="${cfg.size}" aria-pressed="false">
          <span class="table-icon">${'<i></i>'.repeat(cfg.size)}</span>
          <strong>Bàn ${cfg.size} người</strong>
          <span class="lobby-meta">${cfg.cards} lá/người · Mốc hòa ${cfg.tie} cây</span>
          <small>${cfg.desc}</small>
        </button>`).join('')}
      </div>
      <div class="lobby-actions">
        <button type="button" id="lobbyRules">${icon('book')}Xem luật chơi</button>
        <button type="button" id="enterGame" class="primary" disabled>Vào bàn chơi${icon('next')}</button>
      </div>`;
    body.querySelectorAll('[data-lobby-size]').forEach(btn=>{
      btn.onclick=()=>{
        selectLobbySize(Number(btn.dataset.lobbySize));
        tableSound('select');
      };
      btn.ondblclick=()=>{
        const n=Number(btn.dataset.lobbySize);
        selectLobbySize(n);
        start(n);
      };
    });
    $('#lobbyRules').onclick=()=>popup($('#guide').innerHTML,{wide:true});
    $('#enterGame').onclick=()=>{if(lobbySize) start(lobbySize)};
    if(lobbySize) selectLobbySize(lobbySize);
  } else {
    online.connect();
    renderOnlineLobbyBody();
  }
}

function renderOnlineLobbyBody() {
  const body=$('#lobbyBody');
  if(!body || lobbyTab!=='pvp' || onlineRoom)return;
  const connected=online.state.connected;
  const user=account.state.user;
  const guestVal=online.getGuestName()||(online.state.identity?.isGuest?online.state.identity.name:'');
  const rooms=online.state.rooms||[];

  body.innerHTML=`
    <h2>Phòng chơi trực tuyến</h2>
    <p class="lobby-sub online-status"><span class="dot ${connected?'on':'off'}"></span>${connected?'Đã kết nối máy chủ online · Tạo phòng hoặc nhập mã để chơi cùng bạn bè':'Đang kết nối máy chủ online…'}</p>
    ${!user?`<div class="guest-name-bar"><label for="guestNameInput">Tên hiển thị của bạn:</label><input id="guestNameInput" type="text" maxlength="24" placeholder="Nhập tên (vd: Anh Hùng)" value="${escapeHtml(guestVal)}"></div>`:''}
    <div class="online-panels">
      <section class="online-box">
        <h3>Tạo phòng mới</h3>
        <div class="size-pills" role="group" aria-label="Cỡ bàn online">${[2,3,4].map(n=>
          `<button type="button" class="${onlineCreateSize===n?'active':''}" data-online-size="${n}">${n} người</button>`
        ).join('')}</div>
        <button type="button" id="createOnlineRoom" class="primary" ${connected?'':'disabled'}>Tạo phòng${icon('next')}</button>
      </section>
      <section class="online-box">
        <h3>Vào bằng mã phòng</h3>
        <form id="joinCodeForm" class="join-code-row">
          <input id="joinCodeInput" type="text" maxlength="6" placeholder="VD: AB12CD" autocomplete="off" spellcheck="false">
          <button type="submit" ${connected?'':'disabled'}>Vào</button>
        </form>
      </section>
    </div>
    <p id="onlineError" class="form-error" role="alert"></p>
    <section class="room-list-box">
      <div class="room-list-head"><h3>Danh sách bàn đã tạo (${rooms.length})</h3><div class="room-list-links"><button type="button" id="openAllRooms" class="link-btn">Mở toàn bộ</button><button type="button" id="refreshRooms" class="link-btn">Làm mới</button></div></div>
      ${rooms.length?`<div class="room-list">${rooms.map(renderRoomRowHtml).join('')}</div>`
      :'<p class="muted-note">Chưa có bàn online nào được tạo. Hãy tạo phòng mới và gửi mã cho bạn bè!</p>'}
    </section>`;

  const getOnlineName=()=>{
    const inp=$('#guestNameInput');
    if(!inp)return undefined;
    return online.setGuestName(inp.value);
  };
  body.querySelectorAll('[data-online-size]').forEach(btn=>{
    btn.onclick=()=>{
      onlineCreateSize=Number(btn.dataset.onlineSize);
      body.querySelectorAll('[data-online-size]').forEach(el=>el.classList.toggle('active', Number(el.dataset.onlineSize)===onlineCreateSize));
    };
  });
  $('#createOnlineRoom').onclick=()=>{
    $('#onlineError').textContent='';
    online.createRoom(onlineCreateSize, getOnlineName());
  };
  $('#joinCodeForm').onsubmit=e=>{
    e.preventDefault();
    $('#onlineError').textContent='';
    online.joinRoom($('#joinCodeInput').value.trim().toUpperCase(), getOnlineName());
  };
  $('#refreshRooms').onclick=()=>online.listRooms();
  $('#openAllRooms').onclick=()=>showRoomsPage();
  body.querySelectorAll('[data-join-room]').forEach(btn=>{
    btn.onclick=()=>{
      $('#onlineError').textContent='';
      online.joinRoom(btn.dataset.joinRoom, getOnlineName());
    };
  });
}

function roomStatusMeta(r) {
  const myId=online.state.identity?.id;
  const inThisRoom=Boolean(onlineRoom && onlineRoom.id===r.id) || Boolean(myId && (r.players||[]).some(p=>p && !p.isBot && !p.forfeited && p.id===myId));
  const missing=r.missing ?? Math.max(0, r.size - r.occupied);
  const full=Boolean(r.isFull) || missing===0 || r.status==='playing';
  if(r.status==='playing') {
    return { cls:'playing', label:'Đang chơi (Full)', canJoin:inThisRoom, btnText:inThisRoom?'Vào lại':'Đang chơi', inThisRoom };
  }
  if(r.status==='finished') {
    return { cls:'finished', label:'Vừa xong', canJoin:inThisRoom, btnText:inThisRoom?'Vào lại':'Chờ ván mới', inThisRoom };
  }
  if(full) {
    return { cls:'full', label:'Đủ người (Full)', canJoin:inThisRoom, btnText:inThisRoom?'Vào lại':'Đã đủ', inThisRoom };
  }
  return { cls:'open', label:'Thiếu '+missing+' người', canJoin:true, btnText:inThisRoom?'Vào lại':'Vào bàn', inThisRoom };
}

function renderRoomRowHtml(r) {
  const meta=roomStatusMeta(r);
  const host=r.players?.find(p=>p && p.id===r.hostId) || r.players?.[0];
  const seatDots=Array.from({length:r.size},(_,idx)=>{
    const s=r.players?.[idx];
    return `<i class="seat-dot ${s?(s.isBot?'bot':'human'):'empty'}" title="${s?escapeHtml(s.name):'Ghế trống'}"></i>`;
  }).join('');
  const botNote=r.botCount>0?` (${r.humanCount} người + ${r.botCount} máy)`:'';
  const myTag=meta.inThisRoom?'<span class="room-pill mine">Bàn của bạn</span>':'';
  return `<div class="room-row ${meta.cls}">
    ${account.renderPortrait(host?.avatarIndex ?? 0, host?.avatarUrl, true)}
    <div class="room-info">
      <div class="room-title-line">
        <strong>Phòng ${escapeHtml(r.id)}</strong>
        <span class="room-pill ${meta.cls}">${meta.label}</span>
        ${myTag}
      </div>
      <small>Chủ phòng: ${escapeHtml(host?.name||'Ẩn danh')} · Bàn ${r.size} người${botNote}</small>
      <div class="seat-dots" aria-hidden="true">${seatDots}</div>
    </div>
    <div class="room-right">
      <span class="room-cap ${meta.cls}">${r.occupied}/${r.size}</span>
      <button type="button" class="${meta.canJoin?'primary':''}" data-join-room="${escapeHtml(r.id)}" ${meta.canJoin?'':'disabled'}>${meta.btnText}</button>
    </div>
  </div>`;
}

function updateRoomsBadge(rooms) {
  const badge=$('#roomsCountBadge');
  if(!badge)return;
  const total=Array.isArray(rooms)?rooms.length:0;
  badge.hidden=total===0;
  badge.textContent=total>99?'99+':String(total);
}

function renderRoomCardHtml(r) {
  const meta=roomStatusMeta(r);
  const host=r.players?.find(p=>p && p.id===r.hostId) || r.players?.[0];
  const seatsHtml=Array.from({length:r.size},(_,idx)=>{
    const s=r.players?.[idx];
    if(s) {
      const badge=s.forfeited?'<em class="rc-tag off">Đã thoát</em>':s.isBot?'<em class="rc-tag bot">Máy</em>':(!s.connected?'<em class="rc-tag off">Mất mạng</em>':'');
      return `<button type="button" class="rc-seat filled clickable" data-view-room="${escapeHtml(r.id)}" data-view-seat="${idx}" title="Xem thông tin ${escapeHtml(s.name)}">${account.renderPortrait(s.avatarIndex ?? 0, s.avatarUrl, true)}<span>${escapeHtml(s.name)}</span>${badge}</button>`;
    }
    if(meta.canJoin && !meta.inThisRoom) {
      return `<button type="button" class="rc-seat empty clickable" data-seat-join="${escapeHtml(r.id)}" title="Bấm để vào bàn ${escapeHtml(r.id)}"><i class="rc-empty-dot">+</i><span>Ghế trống</span></button>`;
    }
    return '<div class="rc-seat empty"><i class="rc-empty-dot">+</i><span>Ghế trống</span></div>';
  }).join('');
  const myTag=meta.inThisRoom?'<span class="room-pill mine">Bàn của bạn</span>':'';
  return `<article class="room-card ${meta.cls}">
    <div class="rc-head">
      <div class="rc-code">
        <strong>Phòng ${escapeHtml(r.id)}</strong>
        <small>Chủ phòng: ${escapeHtml(host?.name||'Ẩn danh')}</small>
      </div>
      <div class="rc-badges">
        <span class="room-pill ${meta.cls}">${meta.label}</span>
        ${myTag}
      </div>
    </div>
    <div class="rc-seats s${r.size}">${seatsHtml}</div>
    <div class="rc-foot">
      <div class="rc-meta">
        <span>Bàn ${r.size} người</span>
        <strong class="room-cap ${meta.cls}">${r.occupied}/${r.size}</strong>
      </div>
      <button type="button" class="${meta.canJoin?'primary':''}" data-join-room="${escapeHtml(r.id)}" ${meta.canJoin?'':'disabled'}>${meta.btnText}</button>
    </div>
  </article>`;
}

function renderRoomsPageStatus() {
  const el=$('#roomsConnStatus');
  if(!el)return;
  const ok=online.state.connected;
  el.innerHTML=`<span class="dot ${ok?'on':'off'}"></span>${ok?'Đang cập nhật trực tiếp':'Đang kết nối máy chủ…'}`;
}

function openCreateRoomModal() {
  const user=account.state.user;
  const guestVal=online.getGuestName()||(online.state.identity?.isGuest?online.state.identity.name:'');
  popup(`
    <h2>Tạo bàn online mới</h2>
    <p class="muted-note">Chọn số người chơi cho bàn mới. Sau khi tạo bạn sẽ nhận mã phòng để mời bạn bè hoặc thêm máy lấp ghế trống.</p>
    <div class="auth-form">
      ${!user?`<div class="field"><label for="crGuestName">Tên hiển thị của bạn</label><input id="crGuestName" type="text" maxlength="24" placeholder="vd: Anh Hùng" value="${escapeHtml(guestVal)}"></div>`:''}
      <div class="field">
        <label>Số lượng người chơi</label>
        <div class="lobby-grid create-size-grid" role="group" aria-label="Chọn cỡ bàn online">${tableConfigs.map(cfg=>`
          <button type="button" class="lobby-option ${onlineCreateSize===cfg.size?'active':''}" data-cr-size="${cfg.size}" aria-pressed="${onlineCreateSize===cfg.size}">
            <span class="table-icon">${'<i></i>'.repeat(cfg.size)}</span>
            <strong>Bàn ${cfg.size} người</strong>
            <span class="lobby-meta">${cfg.cards} lá mỗi người</span>
            <small>Mốc hòa ${cfg.tie} cây</small>
          </button>`).join('')}
        </div>
      </div>
      <p id="createRoomError" class="form-error" role="alert"></p>
      <div class="buttons">
        <button type="button" id="cancelCreateRoom">Quay lại</button>
        <button type="button" id="confirmCreateRoom" class="primary">Tạo bàn ngay${icon('next')}</button>
      </div>
    </div>
  `, { wide: true });
  document.querySelectorAll('[data-cr-size]').forEach(btn=>{
    btn.onclick=()=>{
      onlineCreateSize=Number(btn.dataset.crSize);
      tableSound('select');
      document.querySelectorAll('[data-cr-size]').forEach(el=>{
        const active=Number(el.dataset.crSize)===onlineCreateSize;
        el.classList.toggle('active', active);
        el.setAttribute('aria-pressed', String(active));
      });
    };
  });
  $('#cancelCreateRoom').onclick=()=>modal.close();
  $('#confirmCreateRoom').onclick=()=>{
    const inp=$('#crGuestName');
    const name=inp?online.setGuestName(inp.value):undefined;
    online.createRoom(onlineCreateSize, name);
  };
}

function renderRoomsPageGrid() {
  const gridWrap=$('#roomsGridWrap');
  if(!gridWrap || !roomsPageOpen)return;
  const allRooms=online.state.rooms||[];
  const openCount=allRooms.filter(r=>r.status==='waiting' && !r.isFull).length;
  const fullCount=allRooms.length-openCount;

  const setTxt=(sel, txt)=>{ const el=$(sel); if(el) el.textContent=txt; };
  setTxt('#rpTabAll', `Tất cả (${allRooms.length})`);
  setTxt('#rpTabOpen', `Còn chỗ (${openCount})`);
  setTxt('#rpTabFull', `Full / Đang chơi (${fullCount})`);

  const q=roomsPageQuery.trim().toLowerCase();
  const filtered=allRooms.filter(r=>{
    const isOpen=r.status==='waiting' && !r.isFull;
    if(roomsPageFilter==='open' && !isOpen) return false;
    if(roomsPageFilter==='full' && isOpen) return false;
    if(roomsPageSize && r.size!==roomsPageSize) return false;
    if(q) {
      const hostName=(r.players?.find(p=>p && p.id===r.hostId)?.name || '').toLowerCase();
      if(!r.id.toLowerCase().includes(q) && !hostName.includes(q)) return false;
    }
    return true;
  });

  if(!filtered.length) {
    gridWrap.innerHTML=`<div class="rooms-empty">
      <p>${allRooms.length?'Không có bàn nào khớp với bộ lọc hiện tại.':'Hiện chưa có bàn online nào được tạo.'}</p>
      <button type="button" id="emptyCreateBtn" class="primary">+ Tạo bàn đầu tiên${icon('next')}</button>
    </div>`;
    $('#emptyCreateBtn').onclick=()=>openCreateRoomModal();
    return;
  }

  gridWrap.innerHTML='<div class="rooms-grid">'+filtered.map(renderRoomCardHtml).join('')+'</div>';
  const joinFromRoomsPage=roomId=>{
    const err=$('#roomsPageError');
    if(err) err.textContent='';
    const inp=$('#rpGuestName');
    const guestName=inp?online.setGuestName(inp.value):(account.state.user?undefined:online.getGuestName()||undefined);
    online.joinRoom(roomId, guestName);
  };
  gridWrap.querySelectorAll('[data-join-room]').forEach(btn=>{
    btn.onclick=()=>joinFromRoomsPage(btn.dataset.joinRoom);
  });
  gridWrap.querySelectorAll('[data-view-room]').forEach(btn=>{
    btn.onclick=()=>{
      const room=allRooms.find(r=>r.id===btn.dataset.viewRoom);
      const p=room?.players?.[Number(btn.dataset.viewSeat)];
      if(p) account.openPlayerModal(p);
    };
  });
  gridWrap.querySelectorAll('[data-seat-join]').forEach(btn=>{
    btn.onclick=()=>{
      const roomId=btn.dataset.seatJoin;
      const room=allRooms.find(r=>r.id===roomId);
      if(!room)return;
      const hostName=room.players?.find(p=>p && p.id===room.hostId)?.name || 'Ẩn danh';
      popup(`<h2>Vào bàn ${escapeHtml(room.id)}?</h2><p>Bạn có muốn vào bàn <strong>Phòng ${escapeHtml(room.id)}</strong> (Chủ phòng: ${escapeHtml(hostName)} · ${room.occupied}/${room.size} người) không?</p><div class="buttons"><button type="button" id="cancelSeatJoin">Quay lại</button><button type="button" id="confirmSeatJoin" class="primary">Vào bàn${icon('next')}</button></div>`);
      $('#cancelSeatJoin').onclick=()=>modal.close();
      $('#confirmSeatJoin').onclick=()=>{modal.close(); joinFromRoomsPage(roomId)};
    };
  });
}

function showRoomsPage(pushUrl=true) {
  stopDealing();
  clearTimeout(flipTimer);
  clearTimeout(turnTimer);
  clearTimeout(timer);
  modal.close();
  faces.disconnect();
  g=null;
  onlineRoom=null;
  onlineState=null;
  onlinePrevKey='';
  onlinePrevPlaced=0;
  currentMode='pvp';
  lobbyTab='pvp';
  roomsPageOpen=true;
  selected=[];
  delete $('main').dataset.players;
  $('main').className='lobby rooms-view';
  $('#restart').disabled=true;
  setLeaveButton(false);
  $('#roomPill').hidden=true;
  $('#roomsMenuBtn').hidden=false;
  $('#roomsMenuBtn').classList.add('active');
  if(pushUrl) setRoute('/rooms');
  $('#seats').replaceChildren();
  $('#self').replaceChildren();
  $('#hand').replaceChildren();
  $('#hand').className='';
  $('#trick').replaceChildren();
  $('#status').replaceChildren();
  $('#actions').replaceChildren();
  $('#notice').textContent='';

  online.connect();
  if(online.state.connected) online.listRooms();
  else {
    fetch('/api/v1/rooms').then(r=>r.json()).then(d=>{
      if(Array.isArray(d.rooms)) {
        online.state.rooms=d.rooms;
        updateRoomsBadge(d.rooms);
        if(roomsPageOpen) renderRoomsPageGrid();
      }
    }).catch(()=>{});
  }

  const user=account.state.user;
  const guestVal=online.getGuestName()||(online.state.identity?.isGuest?online.state.identity.name:'');

  lobby.hidden=false;
  lobby.innerHTML=`
    <div class="rooms-board">
      <div class="rooms-header">
        <div class="rooms-header-left">
          <button type="button" id="backToLobby" class="back-btn">← Sảnh chính</button>
          <div>
            <h2>Danh sách bàn online</h2>
            <p id="roomsConnStatus" class="rooms-conn"></p>
          </div>
        </div>
        <div class="rooms-header-actions">
          <form id="rpJoinCodeForm" class="join-code-row compact">
            <input id="rpJoinCodeInput" type="text" maxlength="6" placeholder="Mã phòng…" autocomplete="off" spellcheck="false">
            <button type="submit">Vào mã</button>
          </form>
          <button type="button" id="rpCreateBtn" class="primary">+ Tạo bàn mới</button>
        </div>
      </div>

      <div class="rooms-controls">
        <div class="modal-tabs rooms-tabs" role="tablist">
          <button type="button" role="tab" id="rpTabAll" class="${roomsPageFilter==='all'?'active':''}" data-rp-filter="all">Tất cả (0)</button>
          <button type="button" role="tab" id="rpTabOpen" class="${roomsPageFilter==='open'?'active':''}" data-rp-filter="open">Còn chỗ (0)</button>
          <button type="button" role="tab" id="rpTabFull" class="${roomsPageFilter==='full'?'active':''}" data-rp-filter="full">Full / Đang chơi (0)</button>
        </div>
        <div class="size-filter-pills" role="group" aria-label="Lọc theo cỡ bàn">
          ${[0,2,3,4].map(sz=>`<button type="button" class="${roomsPageSize===sz?'active':''}" data-rp-size="${sz}">${sz?sz+' người':'Mọi bàn'}</button>`).join('')}
        </div>
        <div class="rooms-search-inline">
          ${!user?`<input id="rpGuestName" type="text" maxlength="24" placeholder="Tên hiển thị của bạn…" value="${escapeHtml(guestVal)}">`:''}
          <input id="rpSearchInput" type="search" placeholder="Tìm mã phòng / chủ phòng…" value="${escapeHtml(roomsPageQuery)}">
          <button type="button" id="rpRefreshBtn">Làm mới</button>
        </div>
      </div>

      <p id="roomsPageError" class="form-error" role="alert"></p>
      <div id="roomsGridWrap"></div>
    </div>`;

  $('#backToLobby').onclick=()=>showLobby(lobbySize, 'pvp');
  $('#rpCreateBtn').onclick=()=>openCreateRoomModal();
  $('#rpJoinCodeForm').onsubmit=e=>{
    e.preventDefault();
    $('#roomsPageError').textContent='';
    const inp=$('#rpGuestName');
    const name=inp?online.setGuestName(inp.value):undefined;
    online.joinRoom($('#rpJoinCodeInput').value.trim().toUpperCase(), name);
  };
  document.querySelectorAll('[data-rp-filter]').forEach(btn=>{
    btn.onclick=()=>{
      roomsPageFilter=btn.dataset.rpFilter;
      document.querySelectorAll('[data-rp-filter]').forEach(el=>el.classList.toggle('active', el.dataset.rpFilter===roomsPageFilter));
      renderRoomsPageGrid();
    };
  });
  document.querySelectorAll('[data-rp-size]').forEach(btn=>{
    btn.onclick=()=>{
      roomsPageSize=Number(btn.dataset.rpSize);
      document.querySelectorAll('[data-rp-size]').forEach(el=>el.classList.toggle('active', Number(el.dataset.rpSize)===roomsPageSize));
      renderRoomsPageGrid();
    };
  });
  $('#rpSearchInput').oninput=e=>{
    roomsPageQuery=e.target.value;
    renderRoomsPageGrid();
  };
  $('#rpRefreshBtn').onclick=()=>{
    if(online.state.connected) online.listRooms();
    else online.connect();
  };

  renderRoomsPageStatus();
  renderRoomsPageGrid();
}

function renderWaitingRoom(room) {
  stopDealing();
  clearTimeout(flipTimer);
  clearTimeout(turnTimer);
  g=null;
  roomsPageOpen=false;
  currentMode='pvp';
  lobbyTab='pvp';
  delete $('main').dataset.players;
  $('main').className='lobby';
  $('#restart').disabled=true;
  setLeaveButton(true, 'Rời phòng');
  $('#roomPill').hidden=false;
  $('#roomPill').textContent='Phòng '+room.id;
  $('#roomsMenuBtn').hidden=true;
  $('#roomsMenuBtn').classList.remove('active');
  $('#seats').replaceChildren();
  $('#self').replaceChildren();
  $('#hand').replaceChildren();
  $('#trick').replaceChildren();
  $('#status').replaceChildren();
  $('#actions').replaceChildren();

  const myId=online.state.identity?.id;
  const isHost=myId && room.hostId===myId;
  const missing=room.size-room.occupied;

  lobby.hidden=false;
  lobby.innerHTML=`
    <div class="lobby-card waiting-room">
      <div class="round">Phòng chờ trực tuyến · Bàn ${room.size} người</div>
      <div class="room-code-banner">
        <span>Mã phòng</span>
        <strong>${escapeHtml(room.id)}</strong>
        <button type="button" id="copyRoomCode">Sao chép</button>
      </div>
      <p class="lobby-sub">${missing>0?'Đang chờ thêm '+missing+' người chơi (hoặc chủ phòng có thể thêm máy lấp ghế trống).':'Phòng đã đủ người! Sẵn sàng chia bài.'}</p>
      <div class="waiting-seats">${room.players.map((p,idx)=>p?`
        <button type="button" class="waiting-seat filled clickable" data-waiting-seat="${idx}" title="Xem thông tin & ảnh đại diện của ${escapeHtml(p.name)}">
          ${account.renderPortrait(p.avatarIndex ?? 0, p.avatarUrl, false)}
          <strong>${escapeHtml(p.name)}</strong>
          <div class="seat-tags">
            ${p.id===room.hostId?'<span class="tag host">Chủ phòng</span>':''}
            ${p.id===myId?'<span class="tag me">Bạn</span>':''}
            ${p.isBot?'<span class="tag bot">Máy</span>':`<span class="tag ${p.connected?'on':'off'}">${p.connected?'Online':'Mất kết nối'}</span>`}
          </div>
        </button>`:`
        <div class="waiting-seat empty">
          <div class="empty-slot">+</div>
          <strong>Ghế ${idx+1}</strong>
          <small>Đang chờ người vào…</small>
        </div>`).join('')}
      </div>
      <p id="onlineError" class="form-error" role="alert"></p>
      <div class="lobby-actions">
        <button type="button" id="leaveWaiting">Rời phòng</button>
        ${isHost
          ? (missing===0
              ? '<button type="button" id="startOnlineBtn" class="primary">Bắt đầu ván'+icon('next')+'</button>'
              : '<button type="button" id="startWithBotsBtn" class="primary">Bắt đầu (thêm '+missing+' máy)'+icon('next')+'</button>')
          : '<span class="waiting-host-note">Đang chờ chủ phòng bắt đầu…</span>'}
      </div>
    </div>`;

  $('#copyRoomCode').onclick=async()=>{
    try {
      await navigator.clipboard.writeText(room.id);
      $('#copyRoomCode').textContent='Đã sao chép!';
      setTimeout(()=>{if($('#copyRoomCode'))$('#copyRoomCode').textContent='Sao chép'},1500);
    } catch {
      announce('Mã phòng: '+room.id);
    }
  };
  $('#leaveWaiting').onclick=()=>online.leaveRoom();
  lobby.querySelectorAll('[data-waiting-seat]').forEach(btn=>{
    btn.onclick=()=>{
      const p=room.players?.[Number(btn.dataset.waitingSeat)];
      if(p) account.openPlayerModal(p);
    };
  });
  const startFull=$('#startOnlineBtn');
  if(startFull) startFull.onclick=()=>online.startMatch(false);
  const startBots=$('#startWithBotsBtn');
  if(startBots) startBots.onclick=()=>online.startMatch(true);
}

function animateDeal() {
  const current=g;
  const perPlayer=g.hands[0].length;
  const total=perPlayer*g.n;
  const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(reduceMotion) return refresh();

  stopDealing();
  clearTimeout(flipTimer);
  clearTimeout(turnTimer);
  faces.disconnect();
  dealing=true;
  selected=[];
  announce('');

  $('main').className='dealing';
  $('#seats').innerHTML=g.hands.map((_,i)=>i?'<div class="seat '+seat(i)+'">'+person(i)+fan(0)+'</div>':'').join('');
  $('#self').innerHTML=person(0);
  $('#hand').className=perPlayer>9?'many':perPlayer===9?'nine':'';
  $('#hand').replaceChildren();
  $('#status').innerHTML='<div class="round">Bàn '+g.n+' người</div><h2>Đang chia bài</h2><p>'+total+' lá · '+perPlayer+' lá mỗi người</p>';
  $('#trick').innerHTML='<div class="deal-deck" id="dealDeck" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';
  $('#actions').innerHTML='<button id="skipDeal">Bỏ qua'+icon('next')+'</button>';

  const finish=()=>{
    if(!dealing || g!==current)return;
    stopDealing();
    $('#trick').replaceChildren();
    refresh();
  };
  $('#skipDeal').onclick=finish;

  const dealtCounts=Array(g.n).fill(0);
  const deckEl=$('#dealDeck');
  const portrait=window.matchMedia('(max-aspect-ratio: 1/1)').matches;
  let step=0;

  function targetVector(seatIdx, cardIndex) {
    const pos=seat(seatIdx);
    if(pos==='south') {
      const spread=(cardIndex-(perPlayer-1)/2)*(perPlayer>9?2.4:4.2);
      return { tx: spread.toFixed(1)+'vw', ty: '24dvh', rot: (spread*0.4).toFixed(1)+'deg' };
    }
    if(pos==='north') return { tx: '0vw', ty: '-31dvh', rot: '180deg' };
    if(g.n===3) {
      const dir=pos==='west'?-1:1;
      return {
        tx: (dir*(portrait?26:28))+'vw',
        ty: (portrait?-30:-26)+'dvh',
        rot: (dir*120)+'deg',
      };
    }
    if(pos==='west') return { tx: portrait?'-30vw':'-35vw', ty: portrait?'-16dvh':'1dvh', rot: '-90deg' };
    return { tx: portrait?'30vw':'35vw', ty: portrait?'-16dvh':'1dvh', rot: '90deg' };
  }

  function dealNext() {
    if(!dealing || g!==current)return;
    if(step>=total) {
      deckEl.classList.add('empty');
      dealTimer=setTimeout(finish, 260);
      return;
    }
    const seatIdx=(g.leader+step)%g.n;
    const cardIdx=dealtCounts[seatIdx];
    const remaining=total-step-1;
    const layers=Math.ceil((remaining/total)*5);
    Array.from(deckEl.children).forEach((el,idx)=>{ el.hidden=idx>=layers; });

    const vec=targetVector(seatIdx, cardIdx);
    const fly=document.createElement('i');
    fly.className='back fly-card';
    fly.style.setProperty('--tx', vec.tx);
    fly.style.setProperty('--ty', vec.ty);
    fly.style.setProperty('--rot', vec.rot);
    $('#trick').append(fly);
    if(step%2===0 || seatIdx===0) tableSound('deal');

    dealtCounts[seatIdx]++;
    const arrivedCount=dealtCounts[seatIdx];
    const arrivedCard=seatIdx===0?g.hands[0][cardIdx]:null;

    setTimeout(()=>{
      fly.remove();
      if(!dealing || g!==current)return;
      if(seatIdx===0 && arrivedCard) {
        $('#hand').insertAdjacentHTML('beforeend', card(arrivedCard, false));
        const lastEl=$('#hand').lastElementChild;
        if(lastEl) lastEl.classList.add('dealt-in');
      } else if(seatIdx>0) {
        const fanEl=$('.seat.'+seat(seatIdx)+' .fan');
        if(fanEl) fanEl.outerHTML=fan(arrivedCount);
      }
    }, 205);

    step++;
    dealTimer=setTimeout(dealNext, g.n===2?48:56);
  }

  dealTimer=setTimeout(dealNext, 140);
}

function start(n) {
  stopDealing();
  modal.close();
  lobby.hidden=true;
  lobby.replaceChildren();
  onlineRoom=null;
  onlineState=null;
  currentMode='pve';
  g=gameClient.newGame(n);
  lobbySize=n;
  roomsPageOpen=false;
  $('main').dataset.players=String(n);
  $('#restart').disabled=currentMode!=='pve';
  setLeaveButton(true, 'Thoát game');
  $('#roomPill').hidden=true;
  $('#roomsMenuBtn').hidden=true;
  $('#roomsMenuBtn').classList.remove('active');
  animateDeal();
}
function person(i) {
  const displayName=escapeHtml(names[i]);
  const avIdx=seatAvatarIndices[i]??i;
  const avUrl=i===0?account.state.user?.avatarUrl:null;
  return `<div class="person clickable ${i===g.leader?'leader':''}" data-seat-view="${i}" role="button" tabindex="0" title="Xem thông tin ${displayName}">
    ${account.renderPortrait(avIdx, avUrl, false)}
    <div><strong>${displayName}</strong>${g.leader===i?'<span class="badge">Cái</span>':''}
    <div class="who">${icon('cards')}${g.won[i]} cây ăn</div></div></div>`;
}
function fan(n) {
  const count=Math.min(n,9);
  return '<div class="fan" title="'+n+' lá còn lại">'+Array.from({length:count},(_,i)=>{
    const x=i-(count-1)/2;
    return `<i class="back" style="--a:${x*5}deg;--y:${x*x*.12}dvh"></i>`;
  }).join('')+'</div>';
}
// Rasterize the original sheet at the displayed pixel size, including on
// high-DPI displays. Keep the CSS face until the sheet has decoded.
const sheet=new Image();
const faces=new ResizeObserver(entries=>{
  for(const {target,contentRect} of entries){
    if(!target.isConnected || !contentRect.width)continue;
    const w=Math.round(contentRect.width*devicePixelRatio);
    const h=Math.round(contentRect.height*devicePixelRatio);
    if(!w || !h)continue;
    if(target.dataset.pw===String(w) && target.dataset.ph===String(h))continue;
    target.dataset.pw=w;
    target.dataset.ph=h;
    const canvas=document.createElement('canvas');
    canvas.width=w;
    canvas.height=h;
    const ctx=canvas.getContext('2d');
    if(!ctx)continue;
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    const x=Number(target.dataset.x),y=Number(target.dataset.y);
    ctx.drawImage(sheet,x,y,103,409,0,0,w,h);
    if(target.classList.contains('general')){
      ctx.translate(w,h);
      ctx.rotate(Math.PI);
      ctx.drawImage(sheet,x,y,103,102,0,0,w,Math.round(h/4));
    }
    target.replaceChildren(canvas);
    target.classList.add('painted');
  }
});
function watchFaces(){
  if(!sheet.naturalWidth)return;
  document.querySelectorAll('#trick .card').forEach(el=>faces.observe(el));
}
sheet.onload=watchFaces;
sheet.src='assets/tam-cuc.png';

function card(c, active=false) {
  const name=ranks[c.rank]+(c.red?' đỏ':' đen');
  // The supplied sheet has two rows, with Mã preceding Pháo.
  const x=[639,429,534,324,220,115,9][c.rank];
  const y=c.red?6:419;
  const style='--cx:'+x/647*100+'%;--cy:'+y/426*100+'%';
  return '<button class="card '+(c.red?'red':c.rank===6?'general':'')+'" data-x="'+x+'" data-y="'+y+'" style="'+style+'" title="'+name+'" aria-label="'+name+'" '+
    (active?'data-id="'+c.id+'" aria-pressed="false"':'disabled')+'></button>';
}
function announce(txt) {
  clearTimeout(timer);
  $('#notice').textContent=txt;
  if(txt)timer=setTimeout(()=>announce(''),3000);
}
function mark() {
  announce('');
  for(const el of $('#hand').children) {
    const chosen=selected.some(c=>c.id===Number(el.dataset.id));
    el.classList.toggle('chosen',chosen);
    el.setAttribute('aria-pressed',chosen);
  }
  $('#show').disabled=Boolean(gameClient.check(g,selected));
  $('#hide').disabled=Boolean(gameClient.check(g,selected,true));
  $('#show').innerHTML=icon('cards')+'Ra bài'+(selected.length?' ('+selected.length+')':'');
  if(selected.length && !gameClient.check(g,selected,true) && gameClient.check(g,selected)) announce(gameClient.check(g,selected));
}
$('#hand').onclick=e=>{
  const target=e.target.closest('[data-id]');
  if(!target)return;
  if(currentMode==='pvp' && onlineState) {
    if(!canActOnlinePlay(onlineState))return;
    const c=onlineState.myHand.find(c=>c.id===Number(target.dataset.id));
    if(!c)return;
    if(selected.includes(c))selected=selected.filter(a=>a!==c);
    else {
      const maxPick=onlineState.count||Math.min(5,...onlineState.handCounts);
      if(selected.length===maxPick)selected.shift();
      selected.push(c);
    }
    tableSound('select');
    markOnline();
    return;
  }
  if(!g || g.phase!=='play')return;
  const c=g.hands[0].find(c=>c.id===Number(target.dataset.id));
  if(selected.includes(c))selected=selected.filter(a=>a!==c);
  else {
    if(selected.length===(g.count||gameClient.limit(g)))selected.shift();
    selected.push(c);
  }
  tableSound('select');
  mark();
};
function play(hide) {
  const err=gameClient.check(g,selected,hide);
  if(err)return announce(err);
  gameClient.play(g,selected,hide);
  refresh();
}
function showResults() {
  if(g.captured.some(cards=>cards.length))tableSound('flip');
  const title=g.scores[0]>0?'Bạn thắng':g.scores[0]<0?'Bạn thua':'Hòa điểm';
  const detail=g.finish?escapeHtml(names[g.winner])+' · '+escapeHtml(g.finish.type)+' · '+g.finish.points+' điểm':'Mốc hòa '+tieTargets[g.n]+' cây';
  const best=Math.max(...g.scores);
  $('#seats').replaceChildren();
  $('#self').replaceChildren();
  $('#hand').replaceChildren();
  $('#hand').className='';
  $('#trick').innerHTML=g.captured.map((cards,i)=>{
    const won=g.scores[i]===best && best>0;
    const stack=cards.map((c,k)=>'<span class="prize" style="--k:'+k+'">'+back+card(c)+'</span>').join('');
    return `<section class="captured ${seat(i)} ${won?'best':''}" data-seat="${i}" aria-label="${escapeHtml(names[i])} ăn ${cards.length} cây">
      ${person(i)}
      <div class="pile" style="--count:${Math.max(1,cards.length)}">${stack||'<small>Không ăn cây nào</small>'}</div>
    </section>`;
  }).join('');
  $('#status').innerHTML='<div class="round">Kết quả ván</div><h2>'+title+'</h2><p>'+detail+'</p>';
  $('#actions').innerHTML='<section id="summary" aria-label="Điểm ván này">'+g.scores.map((score,i)=>
    `<div class="${score>0?'gain':score<0?'loss':'draw'}"><span>${escapeHtml(names[i])}</span><strong>${score>0?'+':''}${score}</strong> điểm</div>`
  ).join('')+'</section><div class="end-buttons"><button id="changeTable">Đổi bàn</button><button class="primary" id="again">Chơi ván mới'+icon('next')+'</button></div><p id="saveStatus" class="save-status"></p>';
  watchFaces();
  $('#changeTable').onclick=()=>showLobby(g.n, 'pve');
  $('#again').onclick=()=>start(g.n);
  if(currentMode==='pve' && account.state.user) {
    const saveEl=$('#saveStatus');
    saveEl.textContent='Đang lưu kết quả ván đấu…';
    account.recordPveMatch(g).then(res=>{
      if(!$('#saveStatus'))return;
      if(res && res.stats) {
        const total=res.stats.totalScore;
        $('#saveStatus').innerHTML='Đã lưu vào lịch sử · Tổng điểm hiện tại: <strong>'+(total>0?'+':'')+total+'</strong>';
      } else {
        $('#saveStatus').textContent='';
      }
    });
  }
}
// One cancellable sequence per trick, including turns with only bots left.
let flipTimer;
const back='<i class="back" aria-label="Lá bài úp"></i>';
function seat(i) {
  return !i?'south':g.n===2?'north':i===1?'west':i===g.n-1?'east':'north';
}
function moveOrder(){
  return Array.from({length:g.n},(_,k)=>(g.leader+k)%g.n).filter(i=>g.plays[i]);
}
function placeMove(i) {
  const p=g.plays[i], el=document.createElement('div');
  el.className='move '+seat(i);
  el.dataset.seat=i;
  el.setAttribute('aria-label',names[i]+' đặt úp '+p.cards.length+' lá');
  el.innerHTML='<div class="moveCards">'+back.repeat(p.cards.length)+'</div><p></p>';
  $('#trick').append(el);
  tableSound('place');
  if(i){
    const n=g.hands[i].length-(g.phase==='play'?p.cards.length:0);
    $('.seat.'+seat(i)+' .fan').outerHTML=fan(n);
  }
}
// Keep each move on the felt from placement through the result, including
// when the user plays while other seats are still placing their cards.
function dealMoves(){
  const order=moveOrder();
  const pending=order.filter(i=>!$('#trick [data-seat="'+i+'"]'));
  function deal(){
    placeMove(pending.shift());
    if(pending.length) flipTimer=setTimeout(deal,390);
    else if(g.phase==='covered') waitForFlip();
  }
  if(g.phase==='play'){
    if(pending.length) deal();
    return;
  }
  $('#actions').innerHTML='<span class="waiting">Đang đặt bài…</span>';
  if(pending.includes(0)){
    placeMove(0);
    pending.splice(pending.indexOf(0),1);
    if(pending.length)flipTimer=setTimeout(deal,390);
    else waitForFlip();
  }else deal();
}
function waitForFlip(){
  const moves=moveOrder().map(i=>$('#trick [data-seat="'+i+'"]'));
  const actions=$('#actions');
  actions.innerHTML='<span class="waiting">Đang đặt bài…</span>';
  function flip(){
    clearTimeout(flipTimer);
    actions.innerHTML='<span class="waiting">Đang lật bài…</span>';
    $('#status h2').textContent='Đang lật bài';
    let k=0;
    function turn(){
      if(k===moves.length){
        gameClient.reveal(g);
        refresh();
        return;
      }
      const move=moves[k++], p=g.plays[move.dataset.seat];
      if(p.hidden){
        tableSound('hide');
        move.querySelector('p').textContent='Chui';
      }else{
        tableSound('flip');
        const row=move.querySelector('.moveCards');
        row.classList.add('turning');
        flipTimer=setTimeout(()=>{
          move.removeAttribute('aria-label');
          row.innerHTML=p.cards.map(c=>card(c)).join('');
          row.classList.replace('turning','faceUp');
          watchFaces();
          flipTimer=setTimeout(turn,285);
        },145);
        return;
      }
      flipTimer=setTimeout(turn,260);
    }
    turn();
  }
  // The countdown starts after the last group has landed.
  flipTimer=setTimeout(()=>{
    $('#status h2').textContent=moves.length===g.n?'Cả bàn đã úp bài':moves.length+' người đã úp bài';
    actions.innerHTML='<span class="countdown">Tự lật sau <b id="seconds">4</b> giây</span>'+
      (g.leader===0?'<button id="flip" class="primary">'+icon('cards')+'Lật bài</button>':'');
    if(g.leader===0)$('#flip').onclick=flip;
    const deadline=performance.now()+4000;
    function tick(){
      const remaining=deadline-performance.now();
      if(remaining<=0)return flip();
      const seconds=Math.ceil(remaining/1000);
      $('#seconds').textContent=seconds;
      flipTimer=setTimeout(tick,Math.max(1,remaining-1000*(seconds-1)));
    }
    tick();
  },280);
}
const TURN_MS=typeof TCConstants!=='undefined'?TCConstants.TIMERS.TURN_MS:30000;
const NEXT_MS=typeof TCConstants!=='undefined'?TCConstants.TIMERS.NEXT_ROUND_MS:5000;
function startClock(clock,duration,onExpire) {
  const current=g, round=g.round, phase=g.phase;
  let remaining=duration, last=performance.now();
  function tick(){
    if(g!==current || g.phase!==phase || g.round!==round)return;
    const now=performance.now();
    if(!modal.open)remaining-=now-last;
    last=now;
    if(remaining<=0)return onExpire();
    const seconds=Math.ceil(remaining/1000);
    const label=String(seconds)+(phase==='play'?'s':'');
    if(clock.textContent!==label)clock.textContent=label;
    clock.classList.toggle('urgent',seconds<=5);
    turnTimer=setTimeout(tick,Math.min(200,remaining));
  }
  tick();
}
function autoPlay(){
  if(gameClient.check(g,selected,Boolean(g.declaration)))selected=gameClient.hint(g);
  play(Boolean(gameClient.check(g,selected)));
  announce('Hết 30 giây · Đã tự động ra bài');
}
function refresh() {
  clearTimeout(flipTimer);
  clearTimeout(turnTimer);
  selected=[];
  announce('');
  const playing=g.phase==='play', result=g.phase==='result', hand=g.hands[0];
  $('main').className=g.phase;
  if(!result)faces.disconnect();
  if(g.phase==='end')return showResults();
  $('#seats').innerHTML=g.hands.map((h,i)=>{
    if(!i)return '';
    const waiting=g.phase==='covered' && g.plays[i] && !$('#trick [data-seat="'+i+'"]');
    return '<div class="seat '+seat(i)+'">'+person(i)+fan(h.length+(waiting?g.count:0))+'</div>';
  }).join('');
  $('#self').innerHTML=person(0);
  $('#hand').className=hand.length>9?'many':hand.length===9?'nine':'';
  $('#hand').innerHTML=hand.map(c=>card(c,playing)).join('');
  if(g.phase!=='covered' && !result)$('#trick').replaceChildren();
  const actions=$('#actions');
  let title='',subtitle='';
  const opening=g.declaration;
  const leaderName=escapeHtml(names[g.leader]);
  const callTitle=opening?leaderName+' trình '+(g.count===4?'Tứ tử':'Ngũ tử '+(opening.cards[0].red?'đỏ':'đen')):leaderName+' gọi '+g.count+' cây';
  if(g.phase==='declare') {
    title='Trình làng?';
    subtitle='Cả bàn cùng ra đủ số lá. Bộ mạnh hơn thắng.';
    const twoFours=g.options.filter(set=>set.length===4).length===2;
    const optionLabel=(set,i)=>set.length===4
      ? 'Tứ tử'+(twoFours?(i===0?' (trái)':' (phải)'):'')
      : 'Ngũ tử '+(set[0].red?'đỏ':'đen');
    actions.innerHTML='<button id="skip">Bỏ qua</button>'+g.options.map((a,i)=>'<button class="primary" data-declare="'+i+'">'+optionLabel(a,i)+'</button>').join('');
    $('#skip').onclick=()=>{gameClient.declare(g,[]);refresh()};
    actions.querySelectorAll('[data-declare]').forEach(el=>el.onclick=()=>{gameClient.declare(g,g.options[el.dataset.declare]);refresh()});
  } else if(playing) {
    title=g.count?callTitle:'Đến lượt bạn gọi bài';
    subtitle=g.round===1?'Lượt đầu chỉ được ra tối đa Xe đỏ':g.count?'Chọn '+g.count+' lá để ra bài hoặc chui':'Chọn bài để gọi số cây bạn muốn';
    if(opening){
      const canMatch=gameClient.combo(gameClient.hint(g))>=0;
      subtitle=canMatch?'Ra '+g.count+' Tốt cùng màu hoặc chui':'Chọn '+g.count+' lá để chui';
    }
    actions.innerHTML='<button id="hint">'+icon('light')+'Gợi ý</button><button id="hide">'+icon('hide')+'Chui</button><button class="primary" id="show"></button>';
    $('#hint').onclick=()=>{selected=gameClient.hint(g);mark();tableSound('select')};
    $('#show').onclick=()=>play(false);
    $('#hide').onclick=()=>play(true);
    mark();
    dealMoves();
  } else if(g.phase==='covered') {
    title=callTitle;
    dealMoves();
  } else if(result) {
    title=g.winner<0?'Cả bàn đều chui':escapeHtml(names[g.winner])+' ăn '+g.count+' cây';
    subtitle=escapeHtml(g.finish?.type||(opening?(g.winner===g.leader?'Trình làng thắng':'Tốt đỏ đè Tốt đen'):''));
    if(g.winner>=0) $('#trick [data-seat="'+g.winner+'"]').classList.add('win');
    const last=gameClient.isLast(g);
    const countdown=last?'':'<span class="countdown">Lượt mới sau <b id="nextSeconds">'+NEXT_MS/1000+'</b> giây</span>';
    const nextCaller=g.winner<0?g.leader:g.winner;
    const canAdvance=last || nextCaller===0;
    actions.innerHTML=countdown+(canAdvance?'<button class="primary" id="next">'+(last?'Xem kết quả':'Lượt tiếp')+icon('next')+'</button>':'');
    const current=g;
    const advance=()=>{
      if(g!==current || g.phase!=='result')return;
      $('#trick').replaceChildren();
      gameClient.next(g);
      refresh();
    };
    if(canAdvance)$('#next').onclick=advance;
    if(!last)startClock($('#nextSeconds'),NEXT_MS,advance);
    else {
      const auto=()=>{
        if(modal.open)flipTimer=setTimeout(auto,250);
        else advance();
      };
      flipTimer=setTimeout(auto,1500);
    }
  }
  const clock=playing?'<span id="turnClock" title="Thời gian chọn bài">30s</span>':'';
  $('#status').innerHTML='<div class="round">Lượt '+g.round+clock+'</div><h2>'+title+'</h2><p>'+subtitle+'</p>';
  if(playing)startClock($('#turnClock'),TURN_MS,autoPlay);
}
function onlineSeatPos(seatIdx, n, mySeat) {
  const rel=(seatIdx-mySeat+n)%n;
  return !rel?'south':n===2?'north':rel===1?'west':rel===n-1?'east':'north';
}

function canActOnlinePlay(state) {
  if(!state || state.phase!=='play' || state.mySeat<0)return false;
  if(state.plays[state.mySeat])return false;
  if(state.count===0 && state.leader!==state.mySeat)return false;
  return state.myHand.length>0;
}

function onlineCheck(state, cards, hide=false) {
  if(!state || state.phase!=='play') return 'Chưa đến lượt đánh';
  if(state.plays[state.mySeat]) return 'Bạn đã đặt bài lượt này rồi';
  if(!state.count && state.leader!==state.mySeat) return 'Đang chờ người có cái gọi bài';
  if(!cards.length) return 'Hãy chọn bài';
  const maxLimit=Math.min(5,...state.handCounts);
  if(state.count && cards.length!==state.count) return 'Cần chọn đúng '+state.count+' cây';
  if(cards.length>maxLimit) return 'Chỉ được gọi tối đa '+maxLimit+' cây';
  const okCombo=TC.combo(cards)>=0 && (state.round>1 || cards.every(c=>c.rank<=3));
  if(!hide && state.declaration && !okCombo) return 'Cần '+state.count+' Tốt cùng màu để ngửa. Nếu không, hãy chui.';
  if(!hide && !okCombo) return state.round===1 && cards.some(c=>c.rank>3)
    ? 'Lượt đầu tối đa Xe hồng. Bạn có thể chui.' : 'Bộ không hợp lệ. Bạn có thể chui.';
  return '';
}

function onlineHint(state) {
  const pseudo={
    hands:state.handCounts.map((cnt,i)=>i===state.mySeat?state.myHand:Array(cnt).fill(null)),
    count:state.count,
    round:state.round,
  };
  return TC.hint(pseudo, state.mySeat);
}

function markOnline() {
  if(!onlineState)return;
  announce('');
  for(const el of $('#hand').children) {
    const chosen=selected.some(c=>c.id===Number(el.dataset.id));
    el.classList.toggle('chosen',chosen);
    el.setAttribute('aria-pressed',chosen);
  }
  const showBtn=$('#show'), hideBtn=$('#hide');
  if(!showBtn || !hideBtn)return;
  showBtn.disabled=Boolean(onlineCheck(onlineState,selected,false));
  hideBtn.disabled=Boolean(onlineCheck(onlineState,selected,true));
  showBtn.innerHTML=icon('cards')+'Ra bài'+(selected.length?' ('+selected.length+')':'');
  if(selected.length && !onlineCheck(onlineState,selected,true) && onlineCheck(onlineState,selected,false)) {
    announce(onlineCheck(onlineState,selected,false));
  }
}

function startOnlineClock(clockEl, deadline, suffix='') {
  clearTimeout(turnTimer);
  if(!clockEl || !deadline)return;
  const activeKey=onlinePrevKey;
  function tick() {
    if(currentMode!=='pvp' || !onlineState || onlinePrevKey!==activeKey || !clockEl.isConnected)return;
    const remaining=online.remainingMs(deadline);
    const seconds=Math.max(0, Math.ceil(remaining/1000));
    const label=String(seconds)+suffix;
    if(clockEl.textContent!==label) clockEl.textContent=label;
    clockEl.classList.toggle('urgent', seconds<=5);
    if(remaining>0) turnTimer=setTimeout(tick, Math.min(250, remaining));
  }
  tick();
}

function renderOnlinePerson(room, state, i) {
  const p=room.players[i]||{name:'Người chơi '+(i+1), avatarIndex:i%4, avatarUrl:null, isBot:false, forfeited:false, connected:true};
  const isForfeited=Boolean(p.forfeited || state.forfeited?.[i]);
  const statusBadge=isForfeited
    ? '<span class="badge forfeited">Đã thoát</span>'
    : (!p.isBot && !p.connected?'<span class="badge offline">Mất mạng</span>':'');
  return `<div class="person clickable ${i===state.leader?'leader':''} ${isForfeited?'forfeited':''}" data-seat-view="${i}" role="button" tabindex="0" title="Xem thông tin ${escapeHtml(p.name)}">
    ${account.renderPortrait(p.avatarIndex??0, p.avatarUrl, false)}
    <div><strong>${escapeHtml(p.name)}</strong>${state.leader===i && !isForfeited?'<span class="badge">Cái</span>':''}${statusBadge}
    <div class="who">${icon('cards')}${isForfeited?0:state.won[i]} cây ăn</div></div></div>`;
}

function renderOnlineResults(room, state) {
  const mySeat=state.mySeat;
  const myScore=mySeat>=0?state.scores[mySeat]:0;
  const title=myScore>0?'Bạn thắng':myScore<0?'Bạn thua':'Hòa điểm';
  const winnerName=state.winner>=0?(room.players[state.winner]?.name||'Người thắng'):'';
  const detail=state.finish
    ? escapeHtml(winnerName)+' · '+escapeHtml(state.finish.type)+' · '+state.finish.points+' điểm'
    : 'Mốc hòa '+tieTargets[state.n]+' cây';
  const best=Math.max(...state.scores);
  const myId=online.state.identity?.id;
  const isHost=myId && room.hostId===myId;

  if(state.captured.some(cards=>cards.length)) tableSound('flip');
  $('#seats').replaceChildren();
  $('#self').replaceChildren();
  $('#hand').replaceChildren();
  $('#hand').className='';
  $('#trick').innerHTML=state.captured.map((cards,i)=>{
    const won=state.scores[i]===best && best>0;
    const pName=room.players[i]?.name||('Người chơi '+(i+1));
    const stack=cards.map((c,k)=>'<span class="prize" style="--k:'+k+'">'+back+card(c)+'</span>').join('');
    return `<section class="captured ${onlineSeatPos(i,state.n,mySeat)} ${won?'best':''}" data-seat="${i}" aria-label="${escapeHtml(pName)} ăn ${cards.length} cây">
      ${renderOnlinePerson(room, state, i)}
      <div class="pile" style="--count:${Math.max(1,cards.length)}">${stack||'<small>Không ăn cây nào</small>'}</div>
    </section>`;
  }).join('');
  $('#status').innerHTML='<div class="round">Kết quả ván · Phòng '+escapeHtml(room.id)+'</div><h2>'+title+'</h2><p>'+detail+'</p>';
  $('#actions').innerHTML='<section id="summary" aria-label="Điểm ván này">'+state.scores.map((score,i)=>{
    const pName=room.players[i]?.name||('Người chơi '+(i+1));
    return `<div class="${score>0?'gain':score<0?'loss':'draw'}"><span>${escapeHtml(pName)}</span><strong>${score>0?'+':''}${score}</strong> điểm</div>`;
  }).join('')+'</section><div class="end-buttons"><button id="leaveEndRoom">Rời phòng</button>'+
    (isHost?'<button class="primary" id="rematchBtn">Chơi ván mới'+icon('next')+'</button>':'<span class="waiting">Đang chờ chủ phòng chia ván mới…</span>')+
    '</div>'+(account.state.user?'<p class="save-status">Kết quả đã tự động lưu vào tài khoản của bạn.</p>':'');
  watchFaces();
  $('#leaveEndRoom').onclick=()=>online.leaveRoom();
  const rematch=$('#rematchBtn');
  if(rematch) rematch.onclick=()=>online.restartMatch();
  if(account.state.user) account.init();
}

function renderOnlineTable(room, state, event) {
  stopDealing();
  clearTimeout(flipTimer);
  clearTimeout(turnTimer);
  g=null;
  currentMode='pvp';
  lobbyTab='pvp';
  lobby.hidden=true;
  lobby.replaceChildren();

  const mySeat=state.mySeat;
  const phaseKey=`${room.id}:${state.round}:${state.phase}:${state.count}:${state.plays[mySeat]?1:0}:${state.myDeclareDecided?1:0}`;
  const isNewPhase=phaseKey!==onlinePrevKey;
  const placedNow=state.plays.filter(Boolean).length;
  if(isNewPhase) {
    selected=[];
    announce('');
  } else {
    const handIds=new Set(state.myHand.map(c=>c.id));
    selected=selected.filter(c=>handIds.has(c.id));
  }
  const shouldPlayPlaceSound=placedNow>onlinePrevPlaced && (state.phase==='play' || state.phase==='covered');
  const shouldPlayRevealSound=isNewPhase && state.phase==='result';
  onlinePrevKey=phaseKey;
  onlinePrevPlaced=placedNow;

  $('main').dataset.players=String(state.n);
  $('main').className=state.phase;
  $('#restart').disabled=true;
  setLeaveButton(true, 'Thoát game');
  $('#roomPill').hidden=false;
  $('#roomPill').textContent='Phòng '+room.id;
  $('#roomsMenuBtn').hidden=true;
  $('#roomsMenuBtn').classList.remove('active');

  if(state.phase!=='result') faces.disconnect();
  if(state.phase==='end') return renderOnlineResults(room, state);

  // Seats around the table (you are always south)
  $('#seats').innerHTML=Array.from({length:state.n},(_,i)=>{
    if(i===mySeat)return '';
    const move=state.plays[i];
    const remaining=state.handCounts[i]-(state.phase==='play' && move?move.count:0);
    return '<div class="seat '+onlineSeatPos(i,state.n,mySeat)+'">'+renderOnlinePerson(room,state,i)+fan(Math.max(0,remaining))+'</div>';
  }).join('');
  $('#self').innerHTML=renderOnlinePerson(room,state,mySeat);

  const canAct=canActOnlinePlay(state);
  $('#hand').className=state.myHand.length>9?'many':state.myHand.length===9?'nine':'';
  $('#hand').innerHTML=state.myHand.map(c=>card(c, canAct)).join('');

  // Render moves on the felt
  const order=Array.from({length:state.n},(_,k)=>(state.leader+k)%state.n).filter(i=>state.plays[i]);
  if(state.phase==='result') {
    $('#trick').innerHTML=order.map(i=>{
      const move=state.plays[i];
      const pos=onlineSeatPos(i,state.n,mySeat);
      const isWin=i===state.winner;
      const isForfeited=Boolean(room.players[i]?.forfeited || state.forfeited?.[i]);
      const body=move.hidden
        ? '<div class="moveCards">'+back.repeat(move.count)+'</div><p>'+(isForfeited?'Úp bỏ':'Chui')+'</p>'
        : '<div class="moveCards faceUp">'+(move.cards||[]).map(c=>card(c)).join('')+'</div><p></p>';
      return `<div class="move ${pos} ${isWin?'win':''}" data-seat="${i}">${body}</div>`;
    }).join('');
    watchFaces();
    if(shouldPlayRevealSound) {
      const anyFaceUp=order.some(i=>!state.plays[i].hidden);
      tableSound(anyFaceUp?'flip':'hide');
    }
  } else {
    $('#trick').innerHTML=order.map(i=>{
      const move=state.plays[i];
      const pos=onlineSeatPos(i,state.n,mySeat);
      const pName=room.players[i]?.name||('Người chơi '+(i+1));
      return `<div class="move ${pos}" data-seat="${i}" aria-label="${escapeHtml(pName)} đặt úp ${move.count} lá"><div class="moveCards">${back.repeat(move.count)}</div><p></p></div>`;
    }).join('');
    if(event==='start') tableSound('place');
    else if(shouldPlayPlaceSound) tableSound('place');
  }

  const actions=$('#actions');
  const leaderName=escapeHtml(room.players[state.leader]?.name||('Người chơi '+(state.leader+1)));
  const opening=state.declaration;
  const callTitle=opening
    ? leaderName+' trình '+(state.count===4?'Tứ tử':'Ngũ tử '+(opening.red?'đỏ':'đen'))
    : leaderName+' gọi '+state.count+' cây';

  let title='', subtitle='', clockHtml='';
  if(state.phase==='declare') {
    const opts=state.myDeclareOptions||[];
    if(opts.length && !state.myDeclareDecided) {
      title='Trình làng?';
      subtitle='Cả bàn cùng ra đủ số lá. Bộ mạnh hơn thắng.';
      const twoFours=opts.filter(s=>s.length===4).length===2;
      const optionLabel=(set,i)=>set.length===4
        ? 'Tứ tử'+(twoFours?(i===0?' (trái)':' (phải)'):'')
        : 'Ngũ tử '+(set[0].red?'đỏ':'đen');
      actions.innerHTML='<button id="skipOnline">Bỏ qua</button>'+opts.map((a,i)=>'<button class="primary" data-odeclare="'+i+'">'+optionLabel(a,i)+'</button>').join('');
      $('#skipOnline').onclick=()=>online.declare([]);
      actions.querySelectorAll('[data-odeclare]').forEach(el=>el.onclick=()=>{
        const pick=opts[Number(el.dataset.odeclare)];
        online.declare(pick.map(c=>c.id));
      });
    } else {
      title='Đang chờ trình làng';
      subtitle='Người chơi có Tứ tử / Ngũ tử đang quyết định…';
      actions.innerHTML='<span class="waiting">Đang chờ người chơi khác…</span>';
    }
    clockHtml='<span id="turnClock" title="Thời gian còn lại">20s</span>';
  } else if(state.phase==='play') {
    if(canAct) {
      title=state.count?callTitle:'Đến lượt bạn gọi bài';
      subtitle=state.round===1
        ? 'Lượt đầu chỉ được ra tối đa Xe đỏ'
        : state.count?'Chọn '+state.count+' lá để ra bài hoặc chui':'Chọn bài để gọi số cây bạn muốn';
      if(opening) {
        const canMatch=TC.combo(onlineHint(state))>=0;
        subtitle=canMatch?'Ra '+state.count+' Tốt cùng màu hoặc chui':'Chọn '+state.count+' lá để chui';
      }
      actions.innerHTML='<button id="hint">'+icon('light')+'Gợi ý</button><button id="hide">'+icon('hide')+'Chui</button><button class="primary" id="show"></button>';
      $('#hint').onclick=()=>{selected=onlineHint(state); markOnline(); tableSound('select')};
      $('#show').onclick=()=>{
        const err=onlineCheck(state,selected,false);
        if(err)return announce(err);
        online.play(selected.map(c=>c.id), false);
      };
      $('#hide').onclick=()=>{
        const err=onlineCheck(state,selected,true);
        if(err)return announce(err);
        online.play(selected.map(c=>c.id), true);
      };
      markOnline();
    } else if(state.plays[mySeat]) {
      title=callTitle;
      subtitle='Bạn đã úp bài. Đang chờ các tay còn lại đặt bài…';
      actions.innerHTML='<span class="waiting">Đã đặt bài ('+placedNow+'/'+state.n+')…</span>';
    } else {
      title='Đang chờ '+leaderName+' gọi bài';
      subtitle='Người có cái sẽ chọn số cây trước.';
      actions.innerHTML='<span class="waiting">Đang chờ '+leaderName+'…</span>';
    }
    clockHtml='<span id="turnClock" title="Thời gian chọn bài">30s</span>';
  } else if(state.phase==='covered') {
    title='Cả bàn đã úp bài';
    subtitle=callTitle;
    actions.innerHTML='<span class="countdown">Tự lật sau <b id="seconds">4</b> giây</span>'+
      (state.leader===mySeat?'<button id="flipOnline" class="primary">'+icon('cards')+'Lật bài</button>':'');
    if(state.leader===mySeat) $('#flipOnline').onclick=()=>online.reveal();
  } else if(state.phase==='result') {
    const winName=state.winner>=0?escapeHtml(room.players[state.winner]?.name||('Người chơi '+(state.winner+1))):'';
    title=state.winner<0?'Cả bàn đều chui':winName+' ăn '+state.count+' cây';
    subtitle=escapeHtml(state.finish?.type||(opening?(state.winner===state.leader?'Trình làng thắng':'Tốt đỏ đè Tốt đen'):''));
    const last=state.finish!==null || state.handCounts.every(c=>c===0);
    const nextCaller=state.winner<0?state.leader:state.winner;
    const canAdvance=last || nextCaller===mySeat;
    const countdown=last?'':'<span class="countdown">Lượt mới sau <b id="nextSeconds">5</b> giây</span>';
    actions.innerHTML=countdown+(canAdvance?'<button class="primary" id="nextOnline">'+(last?'Xem kết quả':'Lượt tiếp')+icon('next')+'</button>':'');
    if(canAdvance) $('#nextOnline').onclick=()=>online.next();
  }

  $('#status').innerHTML='<div class="round">Lượt '+state.round+clockHtml+'</div><h2>'+title+'</h2><p>'+subtitle+'</p>';

  if(state.phase==='declare' || state.phase==='play') {
    startOnlineClock($('#turnClock'), state.deadline, 's');
  } else if(state.phase==='covered') {
    startOnlineClock($('#seconds'), state.deadline, '');
  } else if(state.phase==='result') {
    startOnlineClock($('#nextSeconds'), state.deadline, '');
  }
}

$('main').addEventListener('click', e=>{
  const personEl=e.target.closest('.person[data-seat-view]');
  if(!personEl)return;
  const idx=Number(personEl.dataset.seatView);
  if(currentMode==='pvp' && onlineRoom) {
    const p=onlineRoom.players?.[idx];
    if(p) account.openPlayerModal(p);
    return;
  }
  if(g) {
    if(idx===0) {
      if(account.state.user) account.openProfileModal('stats');
      else account.openPlayerModal({ userId:null, name:names[0], avatarIndex:seatAvatarIndices[0]??0, avatarUrl:null, isBot:false });
    } else {
      account.openPlayerModal({ userId:null, name:names[idx], avatarIndex:seatAvatarIndices[idx]??idx, avatarUrl:null, isBot:true });
    }
  }
});

if(location.pathname==='/rooms') showRoomsPage(false);
else showLobby(null, 'pvp', false);
account.init();
online.connect();
