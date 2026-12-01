/**
 * 앱서랍 — 내 바이브코딩 앱 관리 웹앱 (app.js)
 * 3단계: 구글 시트 연결. CONFIG.GAS_URL에 내 GAS 웹앱 주소를 넣으면 시트와 연결된다.
 * 5단계: 불러오는 중 화면, 다른 기기 변경 자동 반영, 연결 끊김 안내.
 * v1.1(2026-12-02): 세부 분류 추가. 대분류 탭을 누르면 그 아래에 세부 분류 칩이 나온다.
 * CONFIG.DEMO = true 로 바꾸면 서버 없이 예시 데이터로 체험할 수 있다.
 * 로그인 방식: 비밀번호를 서버에 보내 확인받으면 "입장권(세션 토큰)"을 받고, 이후 요청에는 입장권만 보낸다.
 * 섹션 구조: CONFIG / STATE / UTIL / API / RENDER / EVENTS
 */

/** ===== CONFIG ===== */
const CONFIG = {
  DEMO: false,                         // true: 가짜 데이터 체험 / false: 실제 서버 연결
  GAS_URL: 'https://script.google.com/macros/s/AKfycbyV17nBKUXnqyUhorsWwFn_dE09Eb8GJr8kae9FZ6qHfhWRQPJDsdZYLyibMhVCjvLB/exec', // ★ 배포한 GAS 웹앱 주소(https://script.google.com/macros/s/.../exec)를 여기에 넣기
  TOKEN_KEY: 'appdrawer_session',      // "이 기기 기억"을 켰을 때 입장권을 보관하는 칸 이름 (비밀번호 자체는 저장 안 함)
  TIMEOUT: 30000,                      // 일반 요청 30초
  CATEGORIES: ['개인', '업무', '공유'],
  // 대분류별 세부 분류 기본 목록 (여기에 글자를 추가하면 바로 선택지가 늘어남)
  // 앱을 저장할 때 "직접 입력"한 세부 분류도 자동으로 선택지에 함께 나온다.
  SUBCATEGORIES: {
    '개인': ['생활', '포토', '엔터테인먼트'],
    '업무': ['학교행정', '체육', '담임'],
    '공유': ['공유 예정', '공유 중'],
  },
  STAGES: ['기획', '1단계 UI', '2단계 로직', '3단계 연동', '4단계 AI', '5단계 마무리', '운영 중'],
  SECURITY: ['잠금 적용', '잠금 대기', '위험', '해당 없음'],
  MADE_WITH: ['Claude', '제미나이', '기타'],
  COLORS: ['#0b6e5f', '#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#ca8a04', '#475569'],
  RECENT_COUNT: 5,
  REFRESH_AFTER: 60000,                // 다른 탭·앱에 갔다 오면, 1분 넘게 지났을 때 목록 새로 받기
  SLOW_HINT_AFTER: 5000,               // 5초 넘게 걸리면 "서버 깨우는 중" 안내
  MIN_PASSWORD: 6,
};

/** ===== STATE: 화면이 기억하는 값 ===== */
const STATE = {
  token: '',            // 서버가 준 입장권(세션 토큰). 비밀번호 원문은 보관하지 않음
  apps: [],             // 서버에서 받은 앱 목록 (원본은 시트)
  query: '',            // 검색어
  category: '전체',     // 대분류 탭
  sub: '',              // 세부 분류 ('' = 전체)
  tag: '',              // 선택한 태그
  onlyIssues: false,    // 점검 필요한 앱만 보기
  openMenuId: '',       // 열려 있는 점 메뉴
  loadedAt: 0,          // 마지막으로 목록을 받아 온 시각
};

/** ===== UTIL: 공통 도구 ===== */
function getSetting(key) {
  try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
}
function setSetting(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}
function removeSetting(key) {
  try { localStorage.removeItem(key); } catch (e) { /* 저장소 막힘: 무시 */ }
}

// 사용자 입력을 화면에 넣을 때 항상 사용 (XSS 방지)
function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// http·https 주소만 링크로 허용 (javascript: 같은 위험한 주소 차단)
function safeUrl(url) {
  return /^https?:\/\/[^\s]+$/i.test(String(url || '').trim()) ? String(url).trim() : '';
}

// 쉼표로 구분된 태그 문자열 → 배열
function splitTags(str) {
  return String(str || '').split(',').map(t => t.trim()).filter(Boolean);
}

// "3일 전" 같은 상대 시간
function timeAgo(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const min = Math.floor((Date.now() - t) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return min + '분 전';
  const h = Math.floor(min / 60);
  if (h < 24) return h + '시간 전';
  const d = Math.floor(h / 24);
  if (d < 30) return d + '일 전';
  return Math.floor(d / 30) + '달 전';
}

function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function showToast(message, type = 'info') {
  document.querySelectorAll('.toast').forEach(el => el.remove());
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// 버튼 중복 클릭 방지 + 로딩 표시
async function withLoading(btn, task) {
  if (!btn || btn.disabled) return;
  const original = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = '처리 중...';
  try { return await task(); }
  catch (err) { handleError(err); }
  finally { btn.disabled = false; btn.innerHTML = original; refreshIcons(); }
}

// 오류 처리 한곳: 입장권이 만료됐으면 잠금 화면으로, 아니면 안내 토스트
function handleError(err) {
  if (err && err.code === 'AUTH') {
    STATE.token = ''; STATE.apps = [];
    removeSetting(CONFIG.TOKEN_KEY);
    closeModal();
    renderLock('login');
    showToast(err.message, 'error');
    return;
  }
  showToast((err && err.message) || '문제가 생겼습니다. 다시 시도해 주세요.', 'error');
}

function refreshIcons() {
  try { if (window.lucide) lucide.createIcons(); } catch (e) { /* 아이콘 CDN 실패: 글자만 보임 */ }
}

// 보안 상태 → 배지 색
function securityClass(status) {
  return { '잠금 적용': 'ok', '잠금 대기': 'warn', '위험': 'danger' }[status] || '';
}
function needsCheck(app) {
  return app.securityStatus === '잠금 대기' || app.securityStatus === '위험';
}

// 대분류 하나의 세부 분류 목록 = 기본 목록 + 실제 앱에 쓰인 세부 분류 (중복 없이)
function subOptions(category) {
  const base = (CONFIG.SUBCATEGORIES[category] || []).slice();
  STATE.apps.forEach(a => {
    const s = String(a.subCategory || '').trim();
    if (a.category === category && s && !base.includes(s)) base.push(s);
  });
  return base;
}

// 카드에 보일 분류 이름: "개인 · 포토"
function categoryLabel(app) {
  return app.subCategory ? app.category + ' · ' + app.subCategory : app.category;
}

/** ===== DEMO: 체험용 가짜 서버 (3단계에서 실제 GAS로 바뀜) ===== */
const DEMO_DB = {
  passwordSet: false,
  password: '',
  apps: [
    { name: '스키 시즌 정복', repoName: 'ski-season-2627', url: 'https://knsupolo.github.io/ski-season-2627', repoUrl: 'https://github.com/knsupolo/ski-season-2627', category: '개인', subCategory: '생활', description: '가족 스키 일정·지출·일기·시즌권 관리', icon: '⛷️', color: '#2563eb', tags: '스키, 가족', stage: '운영 중', securityStatus: '잠금 적용', madeWith: '제미나이', note: '가족 비밀번호 잠금 적용', favorite: true, sortOrder: 1, lastOpenedAt: -2 },
    { name: '마인드로그', repoName: 'mindlog', url: 'https://knsupolo.github.io/mindlog', repoUrl: 'https://github.com/knsupolo/mindlog', category: '개인', subCategory: '생활', description: '사진과 키워드로 AI 일기 쓰기', icon: '📔', color: '#7c3aed', tags: '일기, AI', stage: '운영 중', securityStatus: '잠금 적용', madeWith: '제미나이', note: '', favorite: true, sortOrder: 2, lastOpenedAt: -26 },
    { name: '포토이스트 Pro', repoName: 'photobooth', url: 'https://knsupolo.github.io/photobooth', repoUrl: 'https://github.com/knsupolo/photobooth', category: '개인', subCategory: '포토', description: '아이패드 포토부스, 사진 QR 다운로드', icon: '📸', color: '#db2777', tags: '사진, 행사', stage: '운영 중', securityStatus: '잠금 적용', madeWith: '제미나이', note: '', favorite: false, sortOrder: 3, lastOpenedAt: -200 },
    { name: '포토이스트 스튜디오', repoName: 'photoist-studio', url: 'https://knsupolo.github.io/photoist-studio', repoUrl: 'https://github.com/knsupolo/photoist-studio', category: '개인', subCategory: '포토', description: '포토 스튜디오·갤러리', icon: '🖼️', color: '#ea580c', tags: '사진', stage: '운영 중', securityStatus: '잠금 적용', madeWith: '제미나이', note: '', favorite: false, sortOrder: 4, lastOpenedAt: null },
    { name: '스키앨범', repoName: '', url: 'https://knsupolo.github.io/ski-album', repoUrl: '', category: '개인', subCategory: '포토', description: '가족 스키 날 사진·영상·기록 앨범', icon: '🏔️', color: '#0b6e5f', tags: '스키, 가족, 사진', stage: '기획', securityStatus: '해당 없음', madeWith: 'Claude', note: '', favorite: false, sortOrder: 5, lastOpenedAt: null },
    { name: '수행평가입력기', repoName: '', url: 'https://script.google.com/macros/s/예시/exec', repoUrl: '', category: '업무', subCategory: '체육', description: '체육 수행평가 입력', icon: '🏃', color: '#dc2626', tags: '학교, 체육, 수행평가', stage: '운영 중', securityStatus: '잠금 대기', madeWith: '제미나이', note: '', favorite: false, sortOrder: 6, lastOpenedAt: -5 },
  ].map(a => {
    // lastOpenedAt 숫자 = "지금부터 몇 시간 전"을 날짜로 바꿈 (예시용)
    const now = new Date().toISOString();
    return Object.assign({ id: uuid(), archived: false, createdAt: now, updatedAt: now }, a, {
      lastOpenedAt: a.lastOpenedAt == null ? '' : new Date(Date.now() + a.lastOpenedAt * 3600000).toISOString(),
    });
  }),
};
DEMO_DB.apps.push({ id: uuid(), name: '앱서랍', repoName: 'app-drawer', url: 'https://knsupolo.github.io/app-drawer', repoUrl: '', category: '개인', subCategory: '', description: '서랍 자신은 보관함에 둠', icon: '🗄️', color: '#475569', tags: '관리', stage: '운영 중', securityStatus: '잠금 적용', madeWith: 'Claude', note: '', favorite: false, sortOrder: 7, archived: true, lastOpenedAt: '', createdAt: '', updatedAt: '' });

function demoApi(action, token, payload) {
  const db = DEMO_DB;
  const needAuth = !['authStatus', 'setupPassword', 'login'].includes(action);
  if (needAuth && (!db.session || token !== db.session)) { const e = new Error('로그인이 필요합니다.'); e.code = 'AUTH'; throw e; }
  const newSession = () => { db.session = uuid() + uuid(); return { token: db.session }; };
  const find = id => { const a = db.apps.find(x => x.id === id); if (!a) throw new Error('앱을 찾을 수 없습니다.'); return a; };
  const now = new Date().toISOString();
  switch (action) {
    case 'authStatus': return { hasPassword: db.passwordSet };
    case 'setupPassword':
      if (db.passwordSet) throw new Error('비밀번호가 이미 만들어져 있습니다.');
      db.password = payload.newPassword; db.passwordSet = true; return newSession();
    case 'login':
      if (!db.passwordSet || payload.password !== db.password) throw new Error('비밀번호가 맞지 않습니다.');
      return newSession();
    case 'logout': db.session = ''; return { ok: true };
    case 'changePassword': db.password = payload.newPassword; return newSession();
    case 'listApps': return JSON.parse(JSON.stringify(db.apps));
    case 'upsertApp': {
      const row = payload.app;
      if (row.id) { Object.assign(find(row.id), row, { updatedAt: now }); return { id: row.id }; }
      const id = uuid();
      db.apps.push(Object.assign({ favorite: false, archived: false, lastOpenedAt: '', sortOrder: db.apps.length + 1 }, row, { id, createdAt: now, updatedAt: now }));
      return { id };
    }
    case 'setFavorite': Object.assign(find(payload.id), { favorite: !!payload.favorite, updatedAt: now }); return { ok: true };
    case 'setArchived': Object.assign(find(payload.id), { archived: !!payload.archived, updatedAt: now }); return { ok: true };
    case 'markOpened': find(payload.id).lastOpenedAt = now; return { ok: true };
    default: throw new Error('알 수 없는 요청: ' + action);
  }
}

/** ===== API: 모든 서버 요청은 이 함수 하나로만 ===== */
async function api(action, payload = {}) {
  const token = STATE.token;
  if (CONFIG.DEMO) {
    await new Promise(r => setTimeout(r, 250)); // 실제 통신처럼 잠깐 기다림
    return demoApi(action, token, payload);
  }
  if (!CONFIG.GAS_URL) throw new Error('서버 주소가 아직 없습니다. app.js의 CONFIG.GAS_URL에 웹앱 주소를 넣어 주세요.');
  if (!navigator.onLine) throw new Error('인터넷 연결이 끊겨 있습니다.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CONFIG.TIMEOUT);
  try {
    const res = await fetch(CONFIG.GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // CORS 오류 방지 핵심
      body: JSON.stringify({ action, token, payload }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); }
    catch (e) { throw new Error('서버 응답을 해석할 수 없습니다. 웹앱 배포 설정을 확인해 주세요.'); }
    if (!json.ok) {
      const e = new Error(json.error || '알 수 없는 오류가 발생했습니다.');
      if (json.code) e.code = json.code;   // 'AUTH' = 입장권 만료 → 잠금 화면으로
      throw e;
    }
    return json.data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('응답 시간이 초과되었습니다. 다시 시도해 주세요.');
    if (err instanceof TypeError) throw new Error('서버에 연결할 수 없습니다. 네트워크를 확인해 주세요.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function loadApps() {
  STATE.apps = await api('listApps', { includeArchived: true });
  STATE.loadedAt = Date.now();
}

/** ===== RENDER: 화면 그리기 ===== */
const $ = id => document.getElementById(id);

function showView(name) {
  $('loadingView').hidden = name !== 'loading';
  $('lockView').hidden = name !== 'lock';
  $('homeView').hidden = name !== 'home';
}

// 잠금 화면: mode = 'setup'(처음 만들기) | 'login'(입력) | 'error'(서버 연결 실패)
function renderLock(mode, message) {
  const isSetup = mode === 'setup';
  let body;
  if (mode === 'error') {
    body = `
      <p class="err" style="margin-bottom:1rem">${escapeHtml(message || '서버에 연결할 수 없습니다.')}</p>
      <button id="btnRetry" class="btn btn-primary w-full" type="button"><i data-lucide="refresh-cw"></i>다시 시도</button>`;
  } else {
    body = `
      <form id="lockForm" class="flex flex-col gap-3" novalidate>
        <div class="field">
          <label for="pw1">${isSetup ? '새 비밀번호' : '비밀번호'}</label>
          <input id="pw1" class="input" type="password" autocomplete="${isSetup ? 'new-password' : 'current-password'}" required>
          ${isSetup ? `<p class="hint">${CONFIG.MIN_PASSWORD}자 이상. 다른 곳에서 쓰지 않는 비밀번호로 정해 주세요.</p>` : ''}
        </div>
        ${isSetup ? `
        <div class="field">
          <label for="pw2">비밀번호 한 번 더</label>
          <input id="pw2" class="input" type="password" autocomplete="new-password" required>
        </div>` : ''}
        <label class="check"><input id="rememberMe" type="checkbox"> 이 기기에서 기억하기</label>
        <p id="lockErr" class="err" role="alert"></p>
        <button id="btnUnlock" class="btn btn-primary w-full" type="submit">${isSetup ? '비밀번호 만들고 시작' : '열기'}</button>
      </form>`;
  }
  $('lockView').innerHTML = `
    <div class="lock">
      <div class="lock-mark"><i data-lucide="${isSetup ? 'key-round' : 'lock'}"></i></div>
      <h1 class="logo" style="font-size:2rem">앱서랍</h1>
      <p class="muted" style="margin:.4rem 0 1.25rem">${isSetup
        ? '처음 오셨네요. 앱서랍을 잠글 비밀번호를 직접 만들어 주세요.'
        : '내가 만든 앱을 모아 둔 서랍입니다. 비밀번호를 입력해 주세요.'}</p>
      ${body}
      ${CONFIG.DEMO ? '<p class="demo-note" style="margin-top:1rem">체험 화면: 비밀번호는 이 화면에서만 쓰이고 저장되지 않습니다.</p>' : ''}
    </div>`;
  showView('lock');
  refreshIcons();
  const first = $('pw1');
  if (first) first.focus();
}

// 앱 카드 아이콘 칸
function iconTile(app, cls = 'card-icon') {
  const color = /^#[0-9a-f]{6}$/i.test(app.color) ? app.color : CONFIG.COLORS[0];
  return `<div class="${cls}" style="background:${color}" aria-hidden="true">${escapeHtml(app.icon || '📦')}</div>`;
}

function badges(app) {
  const sec = app.securityStatus || '해당 없음';
  return `<div class="badges">
    <span class="badge">${escapeHtml(categoryLabel(app))}</span>
    <span class="badge">${escapeHtml(app.stage)}</span>
    ${sec !== '해당 없음' ? `<span class="badge ${securityClass(sec)}">${escapeHtml(sec)}</span>` : ''}
  </div>`;
}

// 앱을 여는 링크: 주소가 올바르지 않으면 링크 대신 안내
function openLink(app, cls, inner) {
  const href = safeUrl(app.url);
  if (!href) return `<button class="${cls}" type="button" data-action="bad-url" aria-label="${escapeHtml(app.name)} 주소 확인 필요">${inner}</button>`;
  return `<a class="${cls}" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" data-open="${escapeHtml(app.id)}" aria-label="${escapeHtml(app.name)} 열기">${inner}</a>`;
}

function menuHtml(app) {
  if (STATE.openMenuId !== app.id) return '';
  const repo = safeUrl(app.repoUrl);
  return `<div class="menu" role="menu">
    <button type="button" data-action="edit" data-id="${escapeHtml(app.id)}"><i data-lucide="pencil"></i>수정</button>
    ${repo ? `<button type="button" data-action="repo" data-id="${escapeHtml(app.id)}"><i data-lucide="github"></i>코드 보기</button>` : ''}
    <button type="button" data-action="archive" data-id="${escapeHtml(app.id)}"><i data-lucide="archive"></i>보관함으로</button>
  </div>`;
}

function cardHtml(app) {
  return `<article class="card">
    ${openLink(app, 'card-link', '')}
    ${iconTile(app)}
    <div class="card-body">
      <div class="card-name">${escapeHtml(app.name)}</div>
      ${app.description ? `<div class="card-desc">${escapeHtml(app.description)}</div>` : ''}
      ${badges(app)}
    </div>
    <div class="card-actions">
      <button class="icon-btn ${app.favorite ? 'star-on' : ''}" type="button" data-action="fav" data-id="${escapeHtml(app.id)}"
        aria-label="${app.favorite ? '즐겨찾기 해제' : '즐겨찾기'}" aria-pressed="${app.favorite ? 'true' : 'false'}"><i data-lucide="star"></i></button>
      <button class="icon-btn" type="button" data-action="menu" data-id="${escapeHtml(app.id)}" aria-label="더 보기" aria-haspopup="menu"><i data-lucide="more-horizontal"></i></button>
    </div>
    ${menuHtml(app)}
  </article>`;
}

function favHtml(app) {
  return `<article class="fav">
    ${openLink(app, 'card-link', '')}
    ${iconTile(app)}
    <div class="fav-name">${escapeHtml(app.name)}</div>
    ${needsCheck(app) ? `<span class="badge ${securityClass(app.securityStatus)}">${escapeHtml(app.securityStatus)}</span>` : ''}
  </article>`;
}

// 검색·분류·태그 조건에 맞는 앱만 고르기
function filteredApps() {
  const q = STATE.query.trim().toLowerCase();
  return STATE.apps
    .filter(a => !a.archived)
    .filter(a => STATE.category === '전체' || a.category === STATE.category)
    .filter(a => !STATE.sub || String(a.subCategory || '') === STATE.sub)
    .filter(a => !STATE.tag || splitTags(a.tags).includes(STATE.tag))
    .filter(a => !STATE.onlyIssues || needsCheck(a))
    .filter(a => !q || [a.name, a.repoName, a.description, a.tags, a.note, a.category, a.subCategory].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (Number(a.sortOrder) || 999) - (Number(b.sortOrder) || 999) || String(a.name).localeCompare(b.name, 'ko'));
}

function renderHome() {
  const active = STATE.apps.filter(a => !a.archived);
  const issues = active.filter(needsCheck);
  $('appCount').textContent = active.length + '개';
  $('demoNote').hidden = !CONFIG.DEMO;

  // 분류 탭
  $('categoryTabs').innerHTML = ['전체'].concat(CONFIG.CATEGORIES).map(c => {
    const n = c === '전체' ? active.length : active.filter(a => a.category === c).length;
    return `<button class="tab" type="button" data-cat="${c}" aria-pressed="${STATE.category === c}">${c} <span class="num muted">${n}</span></button>`;
  }).join('');

  // 세부 분류 칩: 대분류를 고르면 그 아래에 나옴 (앱이 0개인 세부 분류도 보여 줌)
  const subBox = $('subTabs');
  if (STATE.category === '전체') {
    subBox.hidden = true; subBox.innerHTML = '';
  } else {
    const inCat = active.filter(a => a.category === STATE.category);
    const noSub = inCat.filter(a => !a.subCategory).length;
    const chips = [`<button class="chip" type="button" data-sub="" aria-pressed="${STATE.sub === ''}">전체 <span class="num">${inCat.length}</span></button>`]
      .concat(subOptions(STATE.category).map(s => {
        const n = inCat.filter(a => a.subCategory === s).length;
        return `<button class="chip" type="button" data-sub="${escapeHtml(s)}" aria-pressed="${STATE.sub === s}">${escapeHtml(s)} <span class="num">${n}</span></button>`;
      }));
    if (noSub) chips.push(`<span class="muted text-sm" style="align-self:center">세부 분류 없음 ${noSub}개</span>`);
    subBox.innerHTML = chips.join('');
    subBox.hidden = false;
  }

  // 점검 필요 알림
  $('alertBox').innerHTML = issues.length
    ? `<button class="alert" type="button" data-action="issues" aria-pressed="${STATE.onlyIssues}">
         <i data-lucide="shield-alert"></i>
         <span>보안 점검이 필요한 앱 <span class="num">${issues.length}</span>개</span>
         <span style="margin-left:auto;font-weight:500">${STATE.onlyIssues ? '전체 보기' : '모아 보기'}</span>
       </button>`
    : '';

  // 태그 칩 (많이 쓴 순)
  const tagCount = {};
  active.forEach(a => splitTags(a.tags).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
  const tags = Object.keys(tagCount).sort((x, y) => tagCount[y] - tagCount[x] || x.localeCompare(y, 'ko'));
  $('tagChips').innerHTML = tags.map(t =>
    `<button class="chip" type="button" data-tag="${escapeHtml(t)}" aria-pressed="${STATE.tag === t}"># ${escapeHtml(t)}</button>`
  ).join('');

  // 본문 섹션
  const list = filteredApps();
  const filtering = STATE.query || STATE.category !== '전체' || STATE.sub || STATE.tag || STATE.onlyIssues;
  let html = '';

  if (!active.length) {
    html = `<div class="empty"><p style="font-weight:700;color:var(--fg)">서랍이 비어 있어요</p>
      <p style="margin:.3rem 0 1rem">첫 앱을 넣어 보세요. 이름과 주소만 있으면 됩니다.</p>
      <button class="btn btn-primary" type="button" data-action="add"><i data-lucide="plus"></i>앱 추가</button></div>`;
  } else if (filtering) {
    html = `<section class="flex flex-col gap-3">
      <h2 class="sec-title">찾은 앱 <span class="count num">${list.length}개</span>
        <button class="chip" type="button" data-action="clear" style="margin-left:auto">조건 지우기</button></h2>
      ${list.length ? `<div class="app-grid">${list.map(cardHtml).join('')}</div>`
        : `<div class="empty">조건에 맞는 앱이 없어요. 검색어나 태그를 바꿔 보세요.</div>`}
    </section>`;
  } else {
    const favs = list.filter(a => a.favorite);
    const recent = active.filter(a => a.lastOpenedAt).sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt)).slice(0, CONFIG.RECENT_COUNT);
    if (favs.length) {
      html += `<section class="flex flex-col gap-3"><h2 class="sec-title">즐겨찾기</h2>
        <div class="fav-grid">${favs.map(favHtml).join('')}</div></section>`;
    }
    if (recent.length) {
      html += `<section class="flex flex-col gap-3"><h2 class="sec-title">최근에 연 앱</h2>
        <div class="recent">${recent.map(a => {
          const href = safeUrl(a.url);
          const color = /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : CONFIG.COLORS[0];
          return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" data-open="${escapeHtml(a.id)}">
            <span class="mini" style="background:${color}">${escapeHtml(a.icon || '📦')}</span>${escapeHtml(a.name)} <small>${timeAgo(a.lastOpenedAt)}</small></a>` : '';
        }).join('')}</div></section>`;
    }
    html += `<section class="flex flex-col gap-3"><h2 class="sec-title">모든 앱 <span class="count num">${list.length}개</span></h2>
      <div class="app-grid">${list.map(cardHtml).join('')}</div></section>`;
  }
  $('homeSections').innerHTML = html;
  showView('home');
  refreshIcons();
}

/** ===== 창(모달) ===== */
function openModal(html) {
  $('modalRoot').innerHTML = `<div class="overlay" data-action="close-modal"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  refreshIcons();
  const first = $('modalRoot').querySelector('input, select, textarea, button:not([data-action="close-modal"])');
  if (first) first.focus();
}
function closeModal() { $('modalRoot').innerHTML = ''; }

function sheetHead(title) {
  return `<div class="sheet-head"><h2>${title}</h2>
    <button class="icon-btn" type="button" data-action="close-modal" aria-label="닫기"><i data-lucide="x"></i></button></div>`;
}

// 선택 버튼 묶음 (분류·단계·보안 상태)
function segHtml(name, options, value) {
  return `<div class="seg" data-seg="${name}">${options.map(o =>
    `<button type="button" data-value="${escapeHtml(o)}" aria-pressed="${o === value}">${escapeHtml(o)}</button>`).join('')}</div>`;
}

// 세부 분류 선택 버튼 (대분류가 바뀌면 다시 그림)
function subSegHtml(category, value) {
  return segHtml('subCategory', subOptions(category), value);
}

function openEditor(id) {
  const app = id ? STATE.apps.find(a => a.id === id) : null;
  // 새 앱은 지금 보고 있는 분류로 미리 골라 둠
  const startCat = CONFIG.CATEGORIES.includes(STATE.category) ? STATE.category : '개인';
  const v = app || { name: '', url: '', repoName: '', repoUrl: '', category: startCat, subCategory: STATE.sub, description: '', icon: '📦', color: CONFIG.COLORS[0], tags: '', stage: '기획', securityStatus: '잠금 적용', madeWith: 'Claude', note: '' };
  openModal(`${sheetHead(app ? '앱 수정' : '앱 추가')}
    <form id="appForm" class="flex flex-col gap-4" novalidate data-id="${escapeHtml(app ? app.id : '')}">
      <div class="grid gap-3" style="grid-template-columns:72px 1fr">
        <div class="field"><label for="fIcon">아이콘</label><input id="fIcon" class="input" maxlength="4" value="${escapeHtml(v.icon)}" style="text-align:center;font-size:1.4rem"></div>
        <div class="field"><label for="fName">앱 이름 *</label><input id="fName" class="input" maxlength="40" value="${escapeHtml(v.name)}" placeholder="예: 상담기록" required></div>
      </div>
      <div class="field"><label for="fUrl">앱 주소 *</label><input id="fUrl" class="input" type="url" inputmode="url" value="${escapeHtml(v.url)}" placeholder="https://knsupolo.github.io/앱이름" required></div>
      <div class="field"><label for="fDesc">한 줄 설명</label><input id="fDesc" class="input" maxlength="60" value="${escapeHtml(v.description)}"></div>
      <div class="field"><label>분류</label>${segHtml('category', CONFIG.CATEGORIES, v.category)}</div>
      <div class="field"><label>세부 분류</label>
        <div id="subSegBox">${subSegHtml(v.category, v.subCategory || '')}</div>
        <input id="fSubCustom" class="input" maxlength="12" placeholder="목록에 없으면 직접 입력 (예: 학급행사)" style="margin-top:.4rem">
        <p class="hint">한 번 더 누르면 선택이 풀려요. 직접 입력하면 그 이름이 저장되고 다음부터 목록에 나와요.</p></div>
      <div class="field"><label>지금 단계</label>${segHtml('stage', CONFIG.STAGES, v.stage)}</div>
      <div class="field"><label>보안 상태</label>${segHtml('securityStatus', CONFIG.SECURITY, v.securityStatus)}
        <p class="hint">"잠금 대기"나 "위험"으로 두면 홈 위쪽에 점검 알림이 뜹니다.</p></div>
      <div class="field"><label for="fTags">태그</label><input id="fTags" class="input" value="${escapeHtml(v.tags)}" placeholder="쉼표로 구분: 스키, 가족"></div>
      <div class="field"><label>카드 색</label><div class="swatches" data-seg="color">${CONFIG.COLORS.map(c =>
        `<button type="button" class="swatch" data-value="${c}" style="background:${c}" aria-label="색 ${c}" aria-pressed="${c === v.color}"></button>`).join('')}</div></div>
      <div class="field"><label>만든 도구</label>${segHtml('madeWith', CONFIG.MADE_WITH, v.madeWith)}</div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div class="field"><label for="fRepoName">저장소 이름</label><input id="fRepoName" class="input" value="${escapeHtml(v.repoName)}" placeholder="ski-season-2627"></div>
        <div class="field"><label for="fRepoUrl">코드 주소</label><input id="fRepoUrl" class="input" type="url" inputmode="url" value="${escapeHtml(v.repoUrl)}" placeholder="https://github.com/..."></div>
      </div>
      <div class="field"><label for="fNote">메모</label><textarea id="fNote" class="input" rows="2" maxlength="200">${escapeHtml(v.note)}</textarea>
        <p class="hint">비밀번호·키·시트 주소는 적지 마세요.</p></div>
      <p id="formErr" class="err" role="alert"></p>
      <div class="flex gap-2 justify-end">
        <button class="btn" type="button" data-action="close-modal">취소</button>
        <button id="btnSave" class="btn btn-primary" type="submit">저장</button>
      </div>
    </form>`);
}

function openArchive() {
  const archived = STATE.apps.filter(a => a.archived);
  openModal(`${sheetHead('보관함')}
    <p class="muted" style="margin-bottom:1rem">숨겨 둔 앱입니다. 되살리면 홈에 다시 나타납니다.</p>
    ${archived.length ? `<div class="flex flex-col gap-2">${archived.map(a => `
      <div class="flex items-center gap-3" style="padding:.6rem;border:1px solid var(--line);border-radius:14px">
        ${iconTile(a, 'card-icon')}
        <div style="flex:1;min-width:0"><div class="card-name">${escapeHtml(a.name)}</div>
          ${a.note ? `<div class="card-desc">${escapeHtml(a.note)}</div>` : ''}</div>
        <button class="btn" type="button" data-action="restore" data-id="${escapeHtml(a.id)}">되살리기</button>
      </div>`).join('')}</div>` : '<div class="empty">보관함이 비어 있어요.</div>'}`);
}

function openSettings() {
  const remembered = !!getSetting(CONFIG.TOKEN_KEY);
  openModal(`${sheetHead('설정')}
    <form id="pwForm" class="flex flex-col gap-3" novalidate>
      <h3 style="font-weight:700">비밀번호 바꾸기</h3>
      <div class="field"><label for="newPw1">새 비밀번호</label><input id="newPw1" class="input" type="password" autocomplete="new-password">
        <p class="hint">${CONFIG.MIN_PASSWORD}자 이상</p></div>
      <div class="field"><label for="newPw2">새 비밀번호 한 번 더</label><input id="newPw2" class="input" type="password" autocomplete="new-password"></div>
      <p id="pwErr" class="err" role="alert"></p>
      <button id="btnChangePw" class="btn btn-primary" type="submit">비밀번호 바꾸기</button>
    </form>
    <hr style="border:0;border-top:1px solid var(--line);margin:1.25rem 0">
    <div class="flex flex-col gap-2">
      <h3 style="font-weight:700">이 기기</h3>
      <p class="muted">${remembered ? '이 기기는 비밀번호를 기억하고 있어요. 다른 사람과 같이 쓰는 기기라면 지워 주세요.' : '이 기기는 비밀번호를 기억하지 않아요. 열 때마다 입력합니다.'}</p>
      ${remembered ? '<button class="btn btn-danger" type="button" data-action="forget">이 기기에서 기억 지우기</button>' : ''}
    </div>`);
}

/** ===== EVENTS: 버튼·입력 동작 ===== */

// 첫 실행: 비밀번호가 만들어져 있는지 확인 → 잠금 화면 또는 홈
async function boot() {
  STATE.token = getSetting(CONFIG.TOKEN_KEY);
  showView('loading');
  $('loadingMsg').textContent = '서랍 여는 중...';
  // 구글 서버는 한동안 안 쓰면 잠들어서 첫 응답이 느릴 수 있음 → 안내 문구
  const slowTimer = setTimeout(() => {
    $('loadingMsg').textContent = '서버를 깨우는 중이에요. 처음엔 10초쯤 걸릴 수 있어요.';
  }, CONFIG.SLOW_HINT_AFTER);
  try {
    await bootInner();
  } finally {
    clearTimeout(slowTimer);
  }
}

async function bootInner() {
  try {
    const status = await api('authStatus');
    if (!status.hasPassword) return renderLock('setup');
    if (STATE.token) {
      // 기억된 입장권으로 바로 목록을 불러 봄. 만료됐으면 비밀번호 입력으로
      try { await loadApps(); return renderHome(); }
      catch (e) {
        if (e.code !== 'AUTH') return renderLock('error', e.message);
        removeSetting(CONFIG.TOKEN_KEY); STATE.token = '';
      }
    }
    renderLock('login');
  } catch (err) {
    renderLock('error', err.message);
  }
}

// 잠금 화면 제출
async function handleUnlock(e) {
  e.preventDefault();
  const isSetup = !!$('pw2');
  const pw = $('pw1').value;
  const errEl = $('lockErr');
  errEl.textContent = '';
  if (!pw) { errEl.textContent = '비밀번호를 입력해 주세요.'; return; }
  if (isSetup) {
    if (pw.length < CONFIG.MIN_PASSWORD) { errEl.textContent = CONFIG.MIN_PASSWORD + '자 이상으로 만들어 주세요.'; return; }
    if (pw !== $('pw2').value) { errEl.textContent = '두 비밀번호가 서로 다릅니다.'; return; }
  }
  const btn = $('btnUnlock');
  if (btn.disabled) return;
  btn.disabled = true; btn.textContent = '확인 중...';
  try {
    const res = isSetup
      ? await api('setupPassword', { newPassword: pw })
      : await api('login', { password: pw });
    STATE.token = res.token;
    if ($('rememberMe').checked) setSetting(CONFIG.TOKEN_KEY, res.token); else removeSetting(CONFIG.TOKEN_KEY);
    await loadApps();
    renderHome();
    if (isSetup) showToast('비밀번호를 만들었어요. 잊지 않게 따로 적어 두세요.');
  } catch (err) {
    STATE.token = '';
    errEl.textContent = err.message;
    btn.disabled = false; btn.textContent = isSetup ? '비밀번호 만들고 시작' : '열기';
    $('pw1').select();
  }
}

// 앱 추가·수정 저장
async function handleSave(e) {
  e.preventDefault();
  const form = $('appForm');
  const errEl = $('formErr');
  const pick = name => { const b = form.querySelector(`[data-seg="${name}"] [aria-pressed="true"]`); return b ? b.dataset.value : ''; };
  const row = {
    name: $('fName').value.trim(),
    url: $('fUrl').value.trim(),
    description: $('fDesc').value.trim(),
    icon: $('fIcon').value.trim() || '📦',
    color: pick('color') || CONFIG.COLORS[0],
    category: pick('category'),
    subCategory: ($('fSubCustom').value.trim() || pick('subCategory')).slice(0, 12),
    stage: pick('stage'),
    securityStatus: pick('securityStatus'),
    madeWith: pick('madeWith'),
    tags: splitTags($('fTags').value).join(', '),
    repoName: $('fRepoName').value.trim(),
    repoUrl: $('fRepoUrl').value.trim(),
    note: $('fNote').value.trim(),
  };
  if (form.dataset.id) row.id = form.dataset.id;

  // 입력 확인
  errEl.textContent = '';
  if (!row.name) { errEl.textContent = '앱 이름을 입력해 주세요.'; $('fName').focus(); return; }
  if (!safeUrl(row.url)) { errEl.textContent = '앱 주소는 https:// 로 시작해야 합니다.'; $('fUrl').focus(); return; }
  if (row.repoUrl && !safeUrl(row.repoUrl)) { errEl.textContent = '코드 주소는 https:// 로 시작해야 합니다.'; $('fRepoUrl').focus(); return; }
  const dup = STATE.apps.find(a => a.id !== row.id && a.name.trim() === row.name);
  if (dup) { errEl.textContent = `"${row.name}" 이름의 앱이 이미 있어요${dup.archived ? ' (보관함)' : ''}.`; $('fName').focus(); return; }
  // Gemini 키(AIza…)나 GAS 배포 주소(AKfyc…)처럼 보이는 값은 저장하지 않음
  if (/AIza[0-9A-Za-z_\-]{20,}|AKfyc[0-9A-Za-z_\-]{20,}/.test(row.note)) { errEl.textContent = '메모에 키나 서버 주소처럼 보이는 값이 있어요. 지우고 저장해 주세요.'; $('fNote').focus(); return; }

  await withLoading($('btnSave'), async () => {
    await api('upsertApp', { app: row });
    await loadApps();
    closeModal();
    renderHome();
    showToast(row.id ? '저장했어요.' : '"' + row.name + '"을(를) 서랍에 넣었어요.');
  });
}

// 비밀번호 바꾸기
async function handleChangePw(e) {
  e.preventDefault();
  const p1 = $('newPw1').value, p2 = $('newPw2').value, errEl = $('pwErr');
  errEl.textContent = '';
  if (p1.length < CONFIG.MIN_PASSWORD) { errEl.textContent = CONFIG.MIN_PASSWORD + '자 이상으로 정해 주세요.'; return; }
  if (p1 !== p2) { errEl.textContent = '두 비밀번호가 서로 다릅니다.'; return; }
  await withLoading($('btnChangePw'), async () => {
    const res = await api('changePassword', { newPassword: p1 });
    STATE.token = res.token;
    if (getSetting(CONFIG.TOKEN_KEY)) setSetting(CONFIG.TOKEN_KEY, res.token);
    closeModal();
    showToast('비밀번호를 바꿨어요. 다른 기기는 모두 잠겼으니 새 비밀번호로 열어 주세요.');
  });
}

// 즐겨찾기·보관 등 바로 바뀌는 작업: 화면 먼저 바꾸고, 실패하면 되돌림
async function quickUpdate(id, field, value, action, doneMsg) {
  const app = STATE.apps.find(a => a.id === id);
  if (!app) return;
  const before = app[field];
  app[field] = value;
  STATE.openMenuId = '';
  renderHome();
  try {
    await api(action, { id, [field]: value });
    if (doneMsg) showToast(doneMsg);
  } catch (err) {
    app[field] = before;
    if (err.code !== 'AUTH') renderHome();
    handleError(err);
  }
}

// 화면 전체 클릭을 한곳에서 처리
document.addEventListener('click', e => {
  const t = e.target;

  // 앱 열기 → 마지막으로 연 시각 기록 (실패해도 앱은 열림)
  const open = t.closest('[data-open]');
  if (open) {
    const app = STATE.apps.find(a => a.id === open.dataset.open);
    if (app) { app.lastOpenedAt = new Date().toISOString(); api('markOpened', { id: app.id }).catch(() => {}); setTimeout(renderHome, 300); }
    return;
  }

  // 선택 버튼 묶음
  const segBtn = t.closest('[data-seg] [data-value]');
  if (segBtn) {
    const group = segBtn.parentElement.dataset.seg;
    const wasOn = segBtn.getAttribute('aria-pressed') === 'true';
    segBtn.parentElement.querySelectorAll('[data-value]').forEach(b => b.setAttribute('aria-pressed', String(b === segBtn)));
    // 세부 분류는 다시 누르면 선택 해제
    if (group === 'subCategory' && wasOn) segBtn.setAttribute('aria-pressed', 'false');
    // 대분류를 바꾸면 세부 분류 선택지를 그 분류 것으로 바꿈
    if (group === 'category' && !wasOn) $('subSegBox').innerHTML = subSegHtml(segBtn.dataset.value, '');
    return;
  }

  const cat = t.closest('[data-cat]');
  if (cat) { STATE.category = cat.dataset.cat; STATE.sub = ''; renderHome(); return; }
  const sub = t.closest('[data-sub]');
  if (sub) { STATE.sub = sub.dataset.sub; renderHome(); return; }
  const tag = t.closest('[data-tag]');
  if (tag) { STATE.tag = STATE.tag === tag.dataset.tag ? '' : tag.dataset.tag; renderHome(); return; }

  const el = t.closest('[data-action]');
  const action = el ? el.dataset.action : '';
  // 메뉴 바깥을 누르면 메뉴 닫기
  if (STATE.openMenuId && action !== 'menu' && !t.closest('.menu')) { STATE.openMenuId = ''; renderHome(); }
  if (!el) return;
  const id = el.dataset.id;

  switch (action) {
    case 'close-modal': if (el === t || el.tagName === 'BUTTON') closeModal(); break;
    case 'add': openEditor(); break;
    case 'menu': STATE.openMenuId = STATE.openMenuId === id ? '' : id; renderHome(); break;
    case 'edit': STATE.openMenuId = ''; renderHome(); openEditor(id); break;
    case 'repo': { const a = STATE.apps.find(x => x.id === id); const u = a && safeUrl(a.repoUrl); STATE.openMenuId = ''; renderHome(); if (u) window.open(u, '_blank', 'noopener'); break; }
    case 'fav': { const a = STATE.apps.find(x => x.id === id); if (a) quickUpdate(id, 'favorite', !a.favorite, 'setFavorite'); break; }
    case 'archive': quickUpdate(id, 'archived', true, 'setArchived', '보관함으로 옮겼어요. 보관함에서 되살릴 수 있어요.'); break;
    case 'restore': quickUpdate(id, 'archived', false, 'setArchived', '되살렸어요.'); openArchive(); break;
    case 'issues': STATE.onlyIssues = !STATE.onlyIssues; renderHome(); break;
    case 'clear': STATE.query = ''; STATE.category = '전체'; STATE.sub = ''; STATE.tag = ''; STATE.onlyIssues = false; $('searchInput').value = ''; renderHome(); break;
    case 'bad-url': showToast('이 앱의 주소가 올바르지 않아요. 수정에서 주소를 확인해 주세요.', 'error'); break;
    case 'forget': removeSetting(CONFIG.TOKEN_KEY); closeModal(); showToast('이 기기에서 기억을 지웠어요. 다음부터는 비밀번호를 입력합니다.'); break;
  }
});

// 폼 제출은 한곳에서
document.addEventListener('submit', e => {
  if (e.target.id === 'lockForm') handleUnlock(e);
  else if (e.target.id === 'appForm') handleSave(e);
  else if (e.target.id === 'pwForm') handleChangePw(e);
});

// 오류 화면의 다시 시도
document.addEventListener('click', e => { if (e.target.closest('#btnRetry')) boot(); });

// 상단 버튼
$('btnAdd').addEventListener('click', () => openEditor());
$('btnArchive').addEventListener('click', openArchive);
$('btnSettings').addEventListener('click', openSettings);
$('btnLock').addEventListener('click', () => {
  if (STATE.token) api('logout').catch(() => {}); // 서버에서도 이 입장권을 지움 (실패해도 화면은 잠금)
  STATE.token = ''; STATE.apps = []; closeModal();
  removeSetting(CONFIG.TOKEN_KEY);
  renderLock('login');
});

// 검색: 글자를 칠 때마다 (0.2초 쉬었다가) 다시 그림
let searchTimer;
$('searchInput').addEventListener('input', e => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    STATE.query = e.target.value;
    renderHome();
    $('searchInput').focus();
  }, 200);
});

// 다른 탭·앱에 다녀오면 목록 새로 받기 (다른 기기에서 고친 내용 반영)
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (!STATE.token || $('homeView').hidden || $('modalRoot').innerHTML) return;
  if (Date.now() - STATE.loadedAt < CONFIG.REFRESH_AFTER) return;
  try { await loadApps(); if (!$('modalRoot').innerHTML) renderHome(); }
  catch (err) { if (err.code === 'AUTH') handleError(err); /* 그 밖의 오류는 조용히 넘김: 기존 목록 유지 */ }
});

// 인터넷 연결이 끊기거나 다시 연결될 때 알려 주기
window.addEventListener('offline', () => showToast('인터넷 연결이 끊겼어요. 저장은 연결된 뒤에 해 주세요.', 'error'));
window.addEventListener('online', () => showToast('다시 연결됐어요.'));

// Esc 키로 창·메뉴 닫기
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('modalRoot').innerHTML) closeModal();
  else if (STATE.openMenuId) { STATE.openMenuId = ''; renderHome(); }
});

boot();
