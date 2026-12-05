/* EVO CASINO · 참가자 사이트 (셸 · 검색 · 로비 · 지갑 · 기록 · 계정 · 공지 · 인증) */

import { api, session, store, RECENT_KEY } from './api.js?v=20261206e';
import {
  fmt, dt, dtShort, timeAgo, esc, toast, openModal, statusBadge,
  TX_LABEL, describeResult, outcomeKind, emptyState, icons, randKey, shortChips,
} from './ui.js?v=20261206e';
import { gameArt, heroArt, authArt } from './art.js?v=20261206e';
import { mountGame, GAME_TAG, GAME_CATEGORY } from './games.js?v=20261206e';
import {
  ROOM_CATEGORIES, roomsFor, roomById, roomHref, roomCrowd, categoryOf, parseGameHash,
} from './rooms.js?v=20261206e';
import { sound } from './sound.js?v=20261206e';

const app = document.getElementById('app');

const state = {
  me: null,
  config: null,
  games: [],
  announcements: [],
  recent: store.get(RECENT_KEY, []),
  route: '',
  filter: 'all',
  query: '',
  historyGame: '',
};

/* ---------------- 공용 ---------------- */
const balance = () => Number(state.me?.wallet?.balance ?? 0);
const nickname = () => state.me?.profile?.nickname || state.me?.user?.username || '';
const avatarColor = () => state.me?.profile?.avatar_color || '#6B7280';
const initial = () => (nickname() || '?').slice(0, 1).toUpperCase();
const avatarHTML = (cls = '') => `<span class="avatar ${cls}" style="background:${esc(avatarColor())}">${esc(initial())}</span>`;

const gameBySlug = (slug) => state.games.find((g) => g.slug === slug);
const catLabel = (c) => GAME_CATEGORY[c] || c;
const CAT_SHORT = { table: '테이블', slot: '슬롯', live: '게임쇼', arcade: '아케이드' };
const tagLabel = (t) => ({ LIVE: 'LIVE', TABLE: 'TABLE', DICE: 'DICE', SLOT: 'SLOT', 'GAME SHOW': 'GAME SHOW', ARCADE: 'ARCADE' }[t] || t);

/* 카드/검색에 쓰는 자체 소개 문구 (서버 배당 문구와 무관하게 정확히 표기) */
const GAME_DESC = {
  baccarat: '플레이어와 뱅커, 카드 합계 9에 가까운 쪽이 승리',
  roulette: '유러피언 싱글제로 휠 · 숫자·컬러·구간 베팅',
  blackjack: '딜러와 21을 겨루는 클래식 테이블',
  sicbo: '주사위 3개의 합·트리플·싱글에 베팅',
  'dragon-tiger': '카드 한 장으로 겨루는 스피드 테이블',
  slots: '3릴 심볼 매치 · 최대 50배',
  'crazy-time': '멀티 컬러 휠 게임쇼 · 최대 25배',
  'coin-flip': '앞면 아니면 뒷면 · 적중 1.97배',
};
const GAME_KEYWORDS = {
  baccarat: '바카라 baccarat 카드 player banker 뱅커 타이 tie 펠트',
  roulette: '룰렛 roulette 휠 wheel 레드 블랙 red black 숫자 number 제로',
  blackjack: '블랙잭 blackjack 21 카드 딜러 dealer',
  sicbo: '식보 sicbo 주사위 dice 트리플 triple 합계',
  'dragon-tiger': '드래곤타이거 dragon tiger 용 호 카드',
  slots: '슬롯 slot 슬롯머신 릴 reel 잭팟 세븐 체리',
  'crazy-time': '크레이지타임 crazy time 게임쇼 wheel 휠 멀티플라이어',
  'coin-flip': '코인플립 coin flip 동전 앞면 뒷면 heads tails',
};

let pageCleanup = null;

function guardAuth() {
  if (!session.token) { location.hash = '#/login'; return false; }
  return true;
}

async function refreshMe() {
  const me = await api.me();
  state.me = me;
  paintBalance();
  return me;
}

function paintBalance() {
  document.querySelectorAll('[data-balance-pill]').forEach((el) => { el.textContent = fmt(balance()); });
  const chips = document.querySelector('.hdr .chips');
  if (chips) chips.setAttribute('aria-label', `보유 가상 칩 ${fmt(balance())}`);
}

function onBalance(next) {
  if (!state.me) return;
  state.me.wallet.balance = next;
  paintBalance();
}

function onAuthError() {
  session.clear();
  state.me = null;
  toast('로그인이 만료되었습니다. 다시 로그인해 주세요.', { type: 'err' });
  location.hash = '#/login';
}

function rememberRecent(key) {
  state.recent = [key, ...state.recent.filter((s) => s !== key)].slice(0, 6);
  store.set(RECENT_KEY, state.recent);
}

/* ---------------- 테이블(룸) 엔트리 ---------------- */
const entryKey = (game, room) => (room ? `${game.slug}/${room.id}` : game.slug);

function gameEntries(game) {
  const rooms = roomsFor(game.slug);
  if (!rooms.length) return [{ game, room: null, key: game.slug, href: roomHref(game.slug) }];
  return rooms.map((room) => ({ game, room, key: entryKey(game, room), href: roomHref(game.slug, room.id) }));
}

function allEntries() { return state.games.flatMap(gameEntries); }

function entriesForFilter(filter) {
  const all = allEntries();
  if (filter === 'all') return all;
  return all.filter((e) => categoryOf(e.game.slug) === filter);
}

function entryByKey(key) {
  if (!key) return null;
  const [slug, roomId] = String(key).split('/');
  const game = gameBySlug(slug);
  if (!game) return null;
  const room = roomId ? roomById(slug, roomId) : null;
  return { game, room, key: entryKey(game, room), href: roomHref(slug, room?.id) };
}

function recentEntries() {
  return state.recent.map(entryByKey).filter(Boolean);
}

/* ---------------- 검색 ---------------- */
const searchText = (g) => `${g.name} ${g.slug} ${catLabel(g.category)} ${GAME_DESC[g.slug] || g.description || ''} ${GAME_KEYWORDS[g.slug] || ''}`.toLowerCase();
const entryText = (e) => `${searchText(e.game)} ${e.room ? `${e.room.name} ${e.room.sub || ''} table ${e.room.no}` : ''}`.toLowerCase();

function searchEntries(q) {
  const query = q.trim().toLowerCase();
  if (!query) return [];
  const tokens = query.split(/\s+/).filter(Boolean);
  return allEntries().filter((e) => {
    const hay = entryText(e);
    return tokens.every((t) => hay.includes(t));
  });
}

function searchPanelHTML(q) {
  const list = searchEntries(q);
  if (!q.trim()) {
    return `<div class="search__hd"><span>빠른 검색</span><span>게임 · 테이블 이름</span></div>
      ${allEntries().slice(0, 4).map(searchRow).join('')}`;
  }
  if (!list.length) return `<div class="search__empty">‘${esc(q)}’에 해당하는 테이블이 없습니다.<br><span class="dim">바카라 · VIP · 스피드 · 슬롯처럼 검색해 보세요.</span></div>`;
  return `<div class="search__hd"><span>검색 결과 ${list.length}개</span><span>ENTER 로 첫 테이블 입장</span></div>${list.slice(0, 6).map(searchRow).join('')}`;
}
function searchRow(e) {
  const g = e.game;
  const title = e.room ? e.room.name : g.name;
  const sub = e.room ? `${g.name} · TABLE ${e.room.no}` : catLabel(g.category);
  return `<a class="search__row" href="${esc(e.href)}" data-search-go>
    <span class="search__thumb">${gameArt(g.slug)}</span>
    <span class="search__nm"><b>${esc(title)}</b><span>${esc(sub)} · ${fmt((e.room?.min ?? g.min_bet))} ~ ${fmt((e.room?.max ?? g.max_bet))}</span></span>
    <span class="search__go">입장 →</span>
  </a>`;
}

function bindSearch() {
  const wrap = app.querySelector('[data-search]');
  if (!wrap) return;
  const input = wrap.querySelector('[data-search-input]');
  const panel = wrap.querySelector('[data-search-panel]');
  const clear = wrap.querySelector('[data-search-clear]');
  if (state.query) { input.value = state.query; wrap.classList.add('has-q'); }

  const showPanel = (show) => {
    panel.hidden = !show;
    if (show) panel.innerHTML = searchPanelHTML(input.value);
  };
  const onInput = () => {
    state.query = input.value;
    wrap.classList.toggle('has-q', !!input.value);
    applyGridFilter();
    showPanel(true);
  };
  input.addEventListener('input', onInput);
  input.addEventListener('focus', () => { if (!input.value) showPanel(true); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { input.blur(); showPanel(false); return; }
    if (e.key === 'Enter') {
      const first = searchEntries(input.value)[0];
      if (first) { showPanel(false); input.blur(); location.hash = first.href; }
    }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    state.query = '';
    wrap.classList.remove('has-q');
    showPanel(false);
    applyGridFilter();
    input.focus();
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-search-go]')) { showPanel(false); input.blur(); }
  });
  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) showPanel(false);
  });
  if (state.query) applyGridFilter();
}

function applyGridFilter() {
  const grid = app.querySelector('[data-grid]');
  if (!grid) return;
  const q = state.query.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  let visible = 0;
  [...grid.querySelectorAll('.gcard')].forEach((card) => {
    const hay = card.dataset.search || '';
    const hit = !tokens.length || tokens.every((t) => hay.includes(t));
    card.hidden = !hit;
    if (hit) visible += 1;
  });
  const cnt = app.querySelector('[data-grid-count]');
  if (cnt) cnt.textContent = String(visible);
  const empty = app.querySelector('[data-noresult]');
  if (empty) empty.hidden = visible !== 0;
  const hd = app.querySelector('[data-games-title]');
  if (hd) hd.textContent = q ? `‘${state.query.trim()}’ 검색 결과` : (ROOM_CATEGORIES.find((c) => c.key === state.filter)?.title || '전체');
}

/* ---------------- 셸 ---------------- */
function shell(active, content) {
  const nav = [
    ['#/lobby', '로비', icons.home],
    ['#/wallet', '지갑', icons.wallet],
    ['#/history', '기록', icons.history],
    ['#/notices', '공지', icons.bell],
    ['#/account', '내 정보', icons.user],
  ];
  /* 게임 화면: 상단 검색창 대신 로고 · 게임 정보 · 잔액만 */
  const isGame = String(active).startsWith('#/game/');
  const { slug: gameSlug, roomId } = isGame ? parseGameHash(active) : { slug: '', roomId: '' };
  const game = gameSlug ? gameBySlug(gameSlug) : null;
  const room = game ? roomById(game.slug, roomId) : null;
  const searchHTML = `
      <div class="search" data-search>
        <div class="search__box">
          ${icons.search}
          <input data-search-input type="text" placeholder="게임 검색 — 바카라, 룰렛, 슬롯…" aria-label="게임 검색" autocomplete="off">
          <span class="search__kbd">/</span>
          <button class="search__clear" data-search-clear type="button" aria-label="검색어 지우기">✕</button>
        </div>
        <div class="search__panel" data-search-panel hidden></div>
      </div>`;
  const gameHTML = `<div class="hdr__game">
        <span class="hdr__game-live"><i class="dot dot--live"></i>LIVE</span>
        <b>${esc(room?.name || game?.name || '')}</b>
        <span class="hdr__game-cat">${esc(game?.name || '')}${room ? ` · TABLE ${esc(room.no)}` : ` · ${esc(catLabel(game?.category || ''))}`}</span>
      </div>`;
  return `
  <header class="hdr${isGame ? ' hdr--game' : ''}">
    <div class="hdr__in">
      <a class="brand" href="#/lobby" aria-label="EVO CASINO 로비">
        <span class="brand__mark"><span>E</span></span>
        <span class="brand__txt"><span class="brand__name">EVO</span><span class="brand__sub">CASINO</span></span>
      </a>
      ${isGame ? gameHTML : searchHTML}
      <div class="hdr__right">
        <a class="chips" href="#/wallet" aria-label="보유 가상 칩 ${fmt(balance())}">
          <svg class="chip-ico" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#D0A94B" fill-opacity=".18" stroke="#F6E3A3" stroke-width="1.4"/><circle cx="12" cy="12" r="5.4" stroke="#F6E3A3" stroke-width="1.2" stroke-dasharray="2.4 2"/></svg>
          <span><span class="lbl">CHIPS</span><span class="amt num" data-balance-pill>${fmt(balance())}</span></span>
        </a>
        <a class="hdr__ico" href="#/wallet" ${active === '#/wallet' ? 'aria-current="page"' : ''}>${icons.wallet}<span>지갑</span></a>
        <a class="hdr__ico" href="#/history" ${active === '#/history' ? 'aria-current="page"' : ''}>${icons.history}<span>기록</span></a>
        <a class="hdr__ico" href="#/notices" ${active === '#/notices' ? 'aria-current="page"' : ''}>${icons.bell}<span>공지</span></a>
        <button class="icon-btn sound-btn" data-sound aria-pressed="${!sound.muted}" aria-label="${sound.muted ? '소리 켜기' : '소리 끄기'}" title="${sound.muted ? '소리 켜기' : '소리 끄기'}">${sound.muted ? icons.soundOff : icons.soundOn}</button>
        <button class="icon-btn" data-logout aria-label="로그아웃" title="로그아웃">${icons.logout}</button>
        <div class="user-menu" data-user-menu>
          <button class="user-btn" data-user-btn aria-haspopup="menu" aria-expanded="false">
            ${avatarHTML()}<span class="nm">${esc(nickname())}</span>
            <svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9.5 12 15l6-5.5"/></svg>
          </button>
          <div class="user-dd" data-user-dd hidden>
            <div class="user-dd__hd"><b>${esc(nickname())}</b><span>@${esc(state.me?.user?.username || '')}</span></div>
            <a href="#/account">${icons.user} 내 계정</a>
            <a href="#/wallet">${icons.wallet} 칩 지갑</a>
            <a href="#/history">${icons.history} 게임 기록</a>
            <a href="#/notices">${icons.bell} 공지사항</a>
            <div class="sep"></div>
            <button class="danger" data-logout2>${icons.logout} 로그아웃</button>
          </div>
        </div>
      </div>
    </div>
  </header>
  <main id="main" class="page">${content}</main>
  <footer class="site-foot">
    <div class="site-foot__in">
      <span>EVO CASINO · 가상 칩 전용 · 현금 환전 및 실제 금액 베팅 없음</span>
      <span>© 2026 EVO CASINO</span>
    </div>
  </footer>
  <nav class="tabbar" aria-label="모바일 메뉴">
    ${nav.map(([href, label, ico]) => `<a href="${href}" ${active === href ? 'aria-current="page"' : ''}>${ico}<span>${label}</span></a>`).join('')}
  </nav>`;
}

function bindShell() {
  const menu = app.querySelector('[data-user-menu]');
  const btn = app.querySelector('[data-user-btn]');
  const dd = app.querySelector('[data-user-dd]');
  if (btn && dd) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = dd.hasAttribute('hidden');
      if (open) dd.removeAttribute('hidden'); else dd.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (e) => {
      if (!menu.contains(e.target)) { dd.setAttribute('hidden', ''); btn.setAttribute('aria-expanded', 'false'); }
    });
  }
  app.querySelectorAll('[data-logout],[data-logout2]').forEach((b) => b.addEventListener('click', logout));
  app.querySelectorAll('[data-sound]').forEach((b) => b.addEventListener('click', () => {
    const muted = sound.toggle();
    if (!muted) sound.click();
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
    b.setAttribute('title', muted ? '소리 켜기' : '소리 끄기');
    b.innerHTML = muted ? icons.soundOff : icons.soundOn;
    toast(muted ? '사운드를 꺼습니다.' : '사운드를 켰습니다.', { type: 'info', timeout: 1400 });
  }));
  bindSearch();
}

function logout() {
  session.clear();
  state.me = null;
  state.recent = [];
  state.query = '';
  toast('로그아웃되었습니다.', { type: 'ok' });
  location.hash = '#/login';
}

/* ---------------- 라우터 ---------------- */
async function route() {
  const hash = location.hash || '#/lobby';
  state.route = hash;

  if (!session.token) {
    if (state.config) {
      if (hash === '#/register') renderRegister();
      else renderLogin();
    }
    return;
  }

  if (!state.me) {
    try {
      await bootstrapSession();
    } catch (err) {
      session.clear();
      if (!state.config) return;
      renderLogin(err.message);
      return;
    }
  }

  if (hash === '#/login' || hash === '#/register') { location.hash = '#/lobby'; return; }

  if (hash.startsWith('#/game/')) {
    const { slug, roomId } = parseGameHash(hash);
    renderGamePage(slug, roomId);
    return;
  }
  switch (hash) {
    case '#/wallet': renderWallet(); break;
    case '#/history': renderHistory(); break;
    case '#/account': renderAccount(); break;
    case '#/notices': renderNotices(); break;
    case '#/lobby':
    default: renderLobby(); break;
  }
}

async function bootstrapSession() {
  const [me] = await Promise.all([api.me(), ensurePublic()]);
  state.me = me;
}

async function ensurePublic() {
  if (!state.config) {
    const [cfg, games] = await Promise.all([api.config(), api.games()]);
    state.config = cfg.settings || {};
    state.games = (games.games || []).slice().sort((a, b) => a.sort_order - b.sort_order);
  }
}

async function loadAnnouncements() {
  try {
    const { announcements } = await api.announcements();
    state.announcements = announcements || [];
  } catch { state.announcements = []; }
  return state.announcements;
}

/* ---------------- 인증 화면 ---------------- */
function authShell(formHtml, { title, sub, foot }) {
  return `<div class="auth">
    <aside class="auth__art">
      <a class="brand" href="#/login"><span class="brand__mark"><span>E</span></span><span class="brand__txt"><span class="brand__name">EVO</span><span class="brand__sub">CASINO</span></span></a>
      <div>
        <h2>라이브 스튜디오의<br>테이블로 바로 입장하세요</h2>
        <p>바카라부터 게임쇼까지 8개의 라이브 테이블. 가상 칩으로 즐기며, 실제 현금 베팅과 환전은 없습니다.</p>
        <div class="art">${authArt()}</div>
        <ul>
          <li>${icons.check} 가입 즉시 10,000 가상 칩 지급</li>
          <li>${icons.check} 모든 결과는 서버에서 공정하게 생성</li>
          <li>${icons.check} 무현금 · 가상 칩 전용 플랫폼</li>
        </ul>
      </div>
      <p style="position:relative;z-index:2;font-size:10.5px;color:var(--muted-2)">© 2026 EVO CASINO · 가상 칩 전용 · 현금 환전 없음</p>
    </aside>
    <section class="auth__panel">
      <div class="auth__card">
        <div class="auth__logo"><span class="brand__mark" style="width:44px;height:44px"><span style="font-size:20px">E</span></span></div>
        <h1>${title}</h1>
        <p class="sub">${sub}</p>
        ${formHtml}
        <div class="auth__foot">${foot}</div>
      </div>
    </section>
  </div>`;
}

function renderLogin(errorMsg = '') {
  document.title = '로그인 — EVO CASINO';
  app.innerHTML = authShell(`
    <form data-login novalidate>
      <div class="field">
        <label for="lg-id">아이디</label>
        <input class="input" id="lg-id" name="username" autocomplete="username" placeholder="영문·숫자·밑줄 3~24자" required>
      </div>
      <div class="field">
        <label for="lg-pw">비밀번호</label>
        <input class="input" id="lg-pw" name="password" type="password" autocomplete="current-password" placeholder="비밀번호" required>
      </div>
      <div class="field-err" data-err>${errorMsg ? esc(errorMsg) : ''}</div>
      <button class="btn btn--gold btn--lg btn--block" type="submit">로그인</button>
      <div class="divider-note">처음이신가요?</div>
      <a class="btn btn--outline btn--block" href="#/register">회원가입</a>
      <p class="hint center" style="margin-top:6px">가상 칩 전용 플랫폼입니다. 현금 베팅·환전 기능이 없습니다.</p>
    </form>`, {
    title: '로그인', sub: '보유하신 가상 칩으로 테이블에 바로 앉으세요.',
    foot: '아이디나 비밀번호를 잊으셨다면 운영진에 문의해 주세요.',
  });

  const form = app.querySelector('[data-login]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const err = form.querySelector('[data-err]');
    const username = form.username.value.trim();
    const password = form.password.value;
    if (!username || !password) { err.textContent = '아이디와 비밀번호를 입력해 주세요.'; return; }
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 로그인 중';
    err.textContent = '';
    try {
      const res = await api.login(username, password);
      session.set(res.token);
      state.me = { user: res.user, profile: res.profile, wallet: res.wallet, pending_settlements: 0 };
      await ensurePublic().catch(() => {});
      toast(`${res.profile?.nickname || username}님, 환영합니다!`, { type: 'ok' });
      location.hash = '#/lobby';
      route();
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false; btn.textContent = '로그인';
    }
  });
}

function renderRegister() {
  document.title = '회원가입 — EVO CASINO';
  app.innerHTML = authShell(`
    <form data-reg novalidate>
      <div class="field">
        <label for="rg-id">아이디</label>
        <div class="input-row">
          <input class="input" id="rg-id" name="username" autocomplete="username" placeholder="영문·숫자·밑줄 3~24자" required>
          <button class="btn btn--ghost" type="button" data-check style="flex:none">중복 확인</button>
        </div>
        <div class="field-err" data-id-msg></div>
      </div>
      <div class="field">
        <label for="rg-nick">닉네임</label>
        <input class="input" id="rg-nick" name="nickname" maxlength="16" placeholder="게임에서 표시될 이름 (1~16자)" required>
      </div>
      <div class="field">
        <label for="rg-pw">비밀번호</label>
        <input class="input" id="rg-pw" name="password" type="password" autocomplete="new-password" placeholder="8자 이상" required>
      </div>
      <div class="field">
        <label for="rg-pw2">비밀번호 확인</label>
        <input class="input" id="rg-pw2" name="password2" type="password" autocomplete="new-password" placeholder="비밀번호를 한 번 더 입력" required>
      </div>
      <div class="field-err" data-err></div>
      <button class="btn btn--gold btn--lg btn--block" type="submit">가입하고 10,000 칩 받기</button>
      <button class="btn btn--ghost btn--block" type="button" data-login-link>이미 계정이 있어요</button>
      <p class="hint center">가입 시 프로필은 기본 회색으로 자동 설정됩니다.</p>
    </form>`, {
    title: '회원가입', sub: '가입 즉시 10,000 가상 칩이 지급됩니다.',
    foot: 'EVO CASINO는 가상 칩 전용이며 현금 환전을 제공하지 않습니다.',
  });

  const form = app.querySelector('[data-reg]');
  const idInput = form.querySelector('[name=username]');
  const msg = form.querySelector('[data-id-msg]');
  const err = form.querySelector('[data-err]');
  let checkedFor = '';

  app.querySelector('[data-login-link]').addEventListener('click', () => { location.hash = '#/login'; });

  form.querySelector('[data-check]').addEventListener('click', async () => {
    const v = idInput.value.trim();
    if (!/^[A-Za-z0-9_]{3,24}$/.test(v)) { msg.className = 'field-err'; msg.textContent = '영문·숫자·밑줄 3~24자로 입력해 주세요.'; return; }
    msg.className = 'field-err'; msg.textContent = '확인 중…';
    try {
      const res = await api.checkUsername(v);
      if (res.available) { msg.className = 'field-ok'; msg.textContent = '사용할 수 있는 아이디입니다.'; checkedFor = v; }
      else { msg.className = 'field-err'; msg.textContent = '이미 사용 중인 아이디입니다.'; checkedFor = ''; }
    } catch (e) { msg.className = 'field-err'; msg.textContent = e.message; }
  });

  idInput.addEventListener('input', () => {
    if (checkedFor && idInput.value.trim() !== checkedFor) { msg.textContent = ''; checkedFor = ''; }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const username = idInput.value.trim();
    const nick = form.querySelector('[name=nickname]').value.trim();
    const pw = form.querySelector('[name=password]').value;
    const pw2 = form.querySelector('[name=password2]').value;
    err.textContent = '';
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) { err.textContent = '아이디는 영문·숫자·밑줄 3~24자로 입력해 주세요.'; idInput.focus(); return; }
    if (!nick) { err.textContent = '닉네임을 입력해 주세요.'; return; }
    if (pw.length < 8) { err.textContent = '비밀번호는 8자 이상이어야 합니다.'; return; }
    if (pw !== pw2) { err.textContent = '비밀번호 확인이 일치하지 않습니다.'; return; }

    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 가입 중';
    try {
      const res = await api.register({ username, password: pw, nickname: nick });
      session.set(res.token);
      state.me = { user: res.user, profile: res.profile, wallet: res.wallet, pending_settlements: 0 };
      await ensurePublic().catch(() => {});
      toast(`${nick}님, 가입을 환영합니다. ${fmt(res.signup_bonus || 0)} 칩이 지급되었습니다.`, { type: 'ok', title: '가입 완료', timeout: 6000 });
      location.hash = '#/lobby';
      route();
    } catch (ex) {
      err.textContent = ex.message;
      if (ex.code === 'username_taken') { msg.className = 'field-err'; msg.textContent = '이미 사용 중인 아이디입니다.'; idInput.focus(); }
      btn.disabled = false; btn.textContent = '가입하고 10,000 칩 받기';
    }
  });
}

/* ---------------- 로비 ---------------- */
const crowdBadge = (room) => (room
  ? `<span class="crowd" title="테이블 분위기 표시(연출)">${icons.seats}<b>${roomCrowd(room, Math.floor(Date.now() / 32000))}</b></span>`
  : '');

function roomCard(e, { rank = 0 } = {}) {
  const { game, room } = e;
  const tag = GAME_TAG[game.slug] || 'GAME';
  const min = room?.min ?? game.min_bet;
  const max = room?.max ?? game.max_bet;
  const desc = room?.hero || GAME_DESC[game.slug] || game.description || '';
  const title = room ? room.name : game.name;
  const sub = room ? `${game.name} · TABLE ${room.no}` : catLabel(game.category);
  const accent = room?.accent ? ` style="--rr:${room.accent}"` : '';
  return `<a class="gcard gcard--room" href="${esc(e.href)}" data-search="${esc(entryText(e))}" aria-label="${esc(title)} 입장"${accent}>
    <div class="gcard__media">
      ${room && game.slug === 'baccarat' ? gameArt(game.slug, { sub: `EVO LIVE STUDIO · TABLE ${room.no} · ${room.sub}` }) : gameArt(game.slug)}
      <div class="gcard__tags">
        <span class="tag ${tag === 'LIVE' ? 'tag--live' : tag === 'GAME SHOW' ? 'tag--show' : ''}">${tag === 'LIVE' ? '<i class="dot dot--live"></i>' : ''}${tagLabel(tag)}</span>
        <span class="tag">${room ? `TABLE ${esc(room.no)}` : esc(CAT_SHORT[game.category] || '')}</span>
      </div>
      <span class="gcard__glow" aria-hidden="true"></span>
      ${game.slug === 'baccarat' ? '<span class="gcard__road" data-road-preview></span>' : ''}
      <span class="gcard__enter">${icons.play} 지금 입장</span>
    </div>
    <div class="gcard__body">
      <div class="gcard__name"><b>${esc(title)}</b>${rank ? `<span class="hot">TOP ${rank}</span>` : (crowdBadge(room) || `<span class="gcard__sub">${esc(sub)}</span>`)}</div>
      <p class="gcard__desc">${esc(desc)}</p>
      <div class="gcard__foot">
        <span class="gcard__bet">${fmt(min)} ~ ${fmt(max)}</span>
        <span class="gcard__play">입장 ${icons.arrowRight}</span>
      </div>
    </div>
  </a>`;
}

async function fillRoadPreviews() {
  const hosts = [...app.querySelectorAll('[data-road-preview]')];
  if (!hosts.length) return;
  try {
    const st = await api.live('baccarat', 24);
    const hist = (st.history || []).slice(-14);
    if (!hist.length) return;
    const cells = hist.map((h) => {
      const w = h.outcome?.winner;
      const k = w === 'player' ? 'p' : w === 'banker' ? 'b' : 't';
      const label = k === 'p' ? 'P' : k === 'b' ? 'B' : 'T';
      return `<i class="rp rp--${k}">${label}</i>`;
    }).join('');
    hosts.forEach((host) => {
      host.innerHTML = `<span class="rp__hd">최근 ${hist.length}수</span><span class="rp__cells">${cells}</span>`;
    });
  } catch {
    hosts.forEach((host) => { host.hidden = true; });
  }
}

function renderLobby() {
  document.title = 'EVO CASINO — 프리미엄 가상 카지노';
  const cfg = state.config || {};
  const mainte = cfg.maintenance === true;
  const recentGames = recentEntries().slice(0, 5);
  const list = entriesForFilter(state.filter);
  const totalTables = allEntries().length;
  const catMeta = ROOM_CATEGORIES.find((c) => c.key === state.filter) || ROOM_CATEGORIES[0];

  const content = `
    <div class="wrap">
      ${mainte ? `<div class="banner banner--warn">${icons.info}<span class="grow"><b>MAINTENANCE</b>${esc(cfg.maintenance_message || '현재 점검 중입니다.')}</span></div>` : ''}
      ${cfg.notice_banner ? `<div class="banner">${icons.bell}<span class="grow"><b>NOTICE</b>${esc(cfg.notice_banner)}</span><a href="#/notices" class="badge badge--gold">공지 보기</a></div>` : ''}

      <section class="hero">
        <div class="hero__copy">
          <span class="hero__tag"><i class="dot dot--live"></i> LIVE NOW · ${totalTables} TABLES</span>
          <h1>지금 열려 있는<br><em>라이브 테이블</em></h1>
          <p>바카라·블랙잭·슬롯을 테이블별로 골라 앉고, 룰렛·식보·게임쇼까지. 모든 결과는 서버에서 생성되고, 가상 칩으로만 플레이합니다.</p>
          <div class="hero__cta">
            <a class="btn btn--gold" href="#games">${icons.play} 게임 시작</a>
            <a class="btn btn--ghost" href="#/wallet">${icons.wallet} 칩 지갑</a>
          </div>
          <div class="hero__stats">
            <div><b data-balance-pill>${fmt(balance())}</b><span>보유 칩</span></div>
            <div><b>${totalTables}</b><span>테이블</span></div>
            <div><b>${fmt(Math.min(...allEntries().map((e) => Number(e.room?.min ?? e.game.min_bet) || 0)) || 100)}</b><span>최소 베팅</span></div>
            <div><b>24/7</b><span>상시 오픈</span></div>
          </div>
        </div>
        <div class="hero__art">${heroArt()}</div>
      </section>

      ${recentGames.length ? `
      <section class="sec">
        <div class="sec-hd">
          <h2>최근 플레이한 테이블</h2>
          <a class="more" href="#/history">기록 전체 보기 ${icons.arrowRight}</a>
        </div>
        <div class="rail-x">
          ${recentGames.map((e) => {
    const min = e.room?.min ?? e.game.min_bet;
    const max = e.room?.max ?? e.game.max_bet;
    return `<a class="mini" href="${esc(e.href)}">
            <span class="mini__thumb">${gameArt(e.game.slug)}</span>
            <span class="grow"><b>${esc(e.room?.name || e.game.name)}</b><span>${fmt(min)} ~ ${fmt(max)}</span></span>
            ${icons.arrowRight}
          </a>`;
  }).join('')}
        </div>
      </section>` : ''}

      <section class="sec" id="games">
        <div class="sec-hd">
          <h2 data-games-title>${esc(catMeta.title)} <span class="cnt" data-grid-count>${list.length}</span></h2>
          <div class="cats" role="group" aria-label="게임 카테고리">
            ${ROOM_CATEGORIES.map((c) => `<button type="button" class="cat" data-cat="${c.key}" aria-pressed="${state.filter === c.key}">${icons[c.icon] || ''}${esc(c.title)}</button>`).join('')}
          </div>
        </div>
        <div class="grid grid--rooms" data-grid>
          ${list.map((e) => roomCard(e)).join('')}
        </div>
        <div class="empty" data-noresult hidden>
          ${icons.search}<strong>검색 결과가 없습니다</strong><p>테이블 이름이나 게임 종류(바카라 · 블랙잭 · 슬롯 · VIP)로 다시 검색해 보세요.</p>
        </div>
      </section>

      <section class="sec">
        <div class="sec-hd"><h2>공지사항</h2><a class="more" href="#/notices">전체 보기 ${icons.arrowRight}</a></div>
        <div class="card card--pad">
          <div class="notice-list" data-notices>
            <div class="row" style="gap:10px"><span class="spinner"></span><span class="hint">공지사항을 불러오는 중…</span></div>
          </div>
        </div>
      </section>

      <div class="legal">
        <strong>안내</strong>
        <p>EVO CASINO는 실제 금액을 사용하지 않는 가상 칩 전용 엔터테인먼트 플랫폼입니다. 가상 칩은 현금으로 환전되지 않으며, 어떤 형태의 실제 베팅·도박도 제공하지 않습니다.</p>
        <p>같은 게임의 여러 테이블(바카라 · 블랙잭 · 슬롯)은 <b>같은 서버 라운드</b>에 참여하며, 테이블마다 베팅 한도와 연출 테마만 다릅니다.</p>
      </div>
    </div>`;

  app.innerHTML = shell('#/lobby', content);
  bindShell();

  app.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    state.filter = b.dataset.cat;
    renderLobby();
    const y = document.getElementById('games')?.offsetTop || 0;
    window.scrollTo({ top: Math.max(0, y - 80), behavior: 'smooth' });
  }));
  applyGridFilter();
  if (state.filter === 'all' || state.filter === 'baccarat') fillRoadPreviews();

  loadAnnouncements().then(() => {
    const host = app.querySelector('[data-notices]');
    if (!host) return;
    host.innerHTML = state.announcements.length
      ? state.announcements.slice(0, 3).map(noticeHTML).join('')
      : emptyState({ title: '등록된 공지가 없습니다', desc: '새 공지가 등록되면 이곳에 표시됩니다.', icon: 'bell' });
  });
}

function noticeHTML(a) {
  return `<article class="notice">
    <div class="notice__ico">${icons.bell}</div>
    <div class="notice__body">
      <b>${a.is_pinned ? '<span class="badge badge--gold">고정</span>' : ''}${esc(a.title)}</b>
      <p>${esc(a.content)}</p>
    </div>
    <span class="notice__date">${dtShort(a.created_at)}</span>
  </article>`;
}

/* ---------------- 게임 화면 ---------------- */
function renderGamePage(slug, roomId = '') {
  const game = gameBySlug(slug);
  if (!game) {
    app.innerHTML = shell('#/lobby', `<div class="wrap">${emptyState({ title: '게임을 찾을 수 없습니다', desc: '로비에서 다시 선택해 주세요.' })}</div>`);
    bindShell();
    return;
  }
  const room = roomById(slug, roomId);
  const key = entryKey(game, room);
  document.title = `${room?.name || game.name} — EVO CASINO`;
  rememberRecent(key);

  app.innerHTML = shell(`#/game/${slug}${room ? `/${room.id}` : ''}`, '<div class="wrap" data-game-host></div>');
  bindShell();

  const host = app.querySelector('[data-game-host]');
  pageCleanup = mountGame(host, {
    game,
    room,
    balance,
    go: (h) => { location.hash = h; },
    onBalance,
    onAuthError,
  });
}

/* ---------------- 지갑 ---------------- */
async function renderWallet() {
  document.title = '가상 칩 지갑 — EVO CASINO';
  try { await refreshMe(); } catch (e) { if (e.isAuth) return onAuthError(); }
  const cfg = state.config || {};
  const w = state.me.wallet;
  const net = Number(w.total_won) - Number(w.total_wagered);
  const content = `
    <div class="wrap">
      <div class="page-hd">
        <div><span class="eyebrow">Wallet</span><h1>가상 칩 지갑</h1><p>보유 칩과 모든 변동 내역, 정산 신청을 확인하세요.</p></div>
        <div class="row">
          <button class="btn btn--ghost" data-refresh>${icons.refresh} 새로고침</button>
          <a class="btn btn--gold" href="#/lobby">게임하러 가기</a>
        </div>
      </div>

      <section class="wallet-hero">
        <div>
          <span class="bp-label">보유 가상 칩</span>
          <div class="big"><span data-balance-pill>${fmt(w.balance)}</span><small>CHIPS</small></div>
          <div class="wallet-hero__sub">
            <span>정산 보류 <b data-pending>${fmt(w.pending_settlement)}</b></span>
            <span>대기 신청 <b data-pending-count>${state.me.pending_settlements || 0}</b>건</span>
          </div>
        </div>
        <div class="wallet-hero__cta">
          <button class="btn btn--gold btn--lg" data-settle>${icons.chip} 정산 신청</button>
          <span class="hint center">최소 ${fmt(cfg.min_settlement ?? 1000)} · 최대 ${fmt(cfg.max_settlement ?? 50000000)} 칩</span>
        </div>
      </section>

      <div class="stat-grid">
        <div class="stat"><span>총 지급 칩</span><b class="num">${fmt(w.total_granted)}</b></div>
        <div class="stat"><span>총 베팅</span><b class="num">${fmt(w.total_wagered)}</b></div>
        <div class="stat"><span>총 획득</span><b class="num">${fmt(w.total_won)}</b></div>
        <div class="stat"><span>게임 변동</span><b class="num ${net >= 0 ? 'green' : 'red'}">${net > 0 ? '+' : ''}${fmt(net)}</b></div>
      </div>

      <section class="sec" style="margin-top:26px">
        <div class="sec-hd"><h2>정산 신청 내역</h2><span class="hint">신청 즉시 보유 칩에서 보류로 이동합니다</span></div>
        <div class="card">
          <div class="table-wrap"><table class="tbl tbl--cards" data-settlements>
            <thead><tr><th>신청 번호</th><th>수량</th><th>상태</th><th>신청일</th><th>처리일</th><th>메모</th></tr></thead>
            <tbody><tr><td colspan="6"><div class="row" style="justify-content:center;padding:16px"><span class="spinner"></span></div></td></tr></tbody>
          </table></div>
        </div>
      </section>

      <section class="sec">
        <div class="sec-hd"><h2>칩 변동 기록</h2><span class="hint">최근 50건</span></div>
        <div class="card card--pad"><div class="tx-list" data-tx>
          <div class="row" style="justify-content:center;padding:16px"><span class="spinner"></span></div>
        </div></div>
      </section>

      <div class="legal"><strong>안내</strong><p>정산 신청은 가상 칩을 보류 상태로 전환하는 절차이며, 실제 금액 지급이나 현금 환전과 무관합니다.</p></div>
    </div>`;
  app.innerHTML = shell('#/wallet', content);
  bindShell();

  app.querySelector('[data-refresh]').addEventListener('click', async () => {
    try { await refreshMe(); await loadWalletData(); toast('최신 상태로 갱신했습니다.', { type: 'ok' }); }
    catch (e) { toast(e.message, { type: 'err' }); }
  });
  app.querySelector('[data-settle]').addEventListener('click', openSettlementModal);

  loadWalletData();
}

async function loadWalletData() {
  const hostS = app.querySelector('[data-settlements] tbody');
  const hostT = app.querySelector('[data-tx]');
  try {
    const [tx, st] = await Promise.all([api.transactions(50), api.settlements(30)]);
    const txs = tx.transactions || [];
    const sts = st.settlements || [];
    if (hostS) {
      hostS.innerHTML = sts.length ? sts.map((s) => `<tr>
        <td data-label="신청 번호"><b class="num" style="font-size:11.5px">${esc(s.request_no)}</b></td>
        <td data-label="수량" class="num">${fmt(s.amount)}</td>
        <td data-label="상태">${statusBadge(s.status)}</td>
        <td data-label="신청일" class="muted">${dt(s.created_at)}</td>
        <td data-label="처리일" class="muted">${s.processed_at ? dt(s.processed_at) : '—'}</td>
        <td data-label="메모" class="muted">${esc(s.admin_note || '—')}</td>
      </tr>`).join('') : `<tr><td colspan="6">${emptyState({ title: '정산 신청 내역이 없습니다', desc: '지갑에서 정산을 신청하면 이곳에 표시됩니다.', icon: 'wallet' })}</td></tr>`;
    }
    if (hostT) {
      hostT.innerHTML = txs.length ? txs.map((t) => {
        const plus = t.amount > 0;
        return `<div class="tx">
          <div class="tx__ico ${plus ? 'plus' : t.amount < 0 ? 'minus' : ''}">${plus ? icons.plus : t.amount < 0 ? icons.minus : icons.chip}</div>
          <div class="tx__main"><b>${esc(TX_LABEL[t.type] || t.type)}</b><span>${dt(t.created_at)}${t.reason ? ` · ${esc(t.reason)}` : ''}</span></div>
          <div class="tx__amt ${plus ? 'plus' : t.amount < 0 ? 'minus' : ''}">${plus ? '+' : ''}${fmt(t.amount)}<small>잔액 ${fmt(t.balance_after)}</small></div>
        </div>`;
      }).join('') : emptyState({ title: '변동 기록이 없습니다', desc: '게임을 플레이하면 베팅·지급 내역이 기록됩니다.', icon: 'history' });
    }
    const pend = sts.filter((s) => s.status === 'pending' || s.status === 'approved').length;
    const pc = app.querySelector('[data-pending-count]');
    if (pc) pc.textContent = String(pend);
  } catch (e) {
    if (e.isAuth) return onAuthError();
    if (hostS) hostS.innerHTML = `<tr><td colspan="6"><div class="empty"><strong>${esc(e.message)}</strong></div></td></tr>`;
  }
}

function openSettlementModal() {
  const cfg = state.config || {};
  const min = Number(cfg.min_settlement ?? 1000);
  const max = Number(cfg.max_settlement ?? 50000000);
  if (cfg.settlement_enabled === false) {
    toast('현재 정산 신청을 받지 않고 있습니다.', { type: 'err' });
    return;
  }
  const avail = balance();
  if (avail < min) {
    toast(`정산은 최소 ${fmt(min)} 칩 이상 신청할 수 있습니다.`, { type: 'err' });
    return;
  }
  const m = openModal({
    title: '가상 칩 정산 신청',
    body: `
      <div class="col" style="gap:14px">
        <div class="bp-result"><span class="muted">신청 가능</span><b class="num">${fmt(avail)} 칩</b></div>
        <div class="field">
          <label for="st-amt">신청 수량</label>
          <input class="input num" id="st-amt" inputmode="numeric" value="${Math.min(avail, min * 10)}">
          <span class="hint">최소 ${fmt(min)} · 최대 ${fmt(max)} 칩</span>
        </div>
        <div class="amount-quick">
          ${[10, 25, 50, 100].map((p) => `<button type="button" class="btn btn--ghost btn--sm" data-q="${p}">${p === 100 ? '전액' : `${p}%`}</button>`).join('')}
        </div>
        <div class="auth__note">${icons.info}<span>신청하면 해당 수량이 즉시 보유 칩에서 차감되어 <b>보류</b> 상태로 이동합니다. 관리자 승인·거절 결과는 신청 내역에서 확인할 수 있으며, 거절되면 잔액으로 복구됩니다.</span></div>
        <div class="field-err" data-err></div>
      </div>`,
    footer: '<button class="btn btn--ghost" data-cancel>취소</button><button class="btn btn--gold" data-ok>신청하기</button>',
  });
  const input = m.el.querySelector('#st-amt');
  const err = m.el.querySelector('[data-err]');
  m.el.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    const p = Number(b.dataset.q);
    input.value = String(Math.max(min, Math.min(max, Math.floor(avail * p / 100))));
  }));
  m.el.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.el.querySelector('[data-ok]').addEventListener('click', async () => {
    const amount = Number(String(input.value).replace(/[^\d]/g, ''));
    if (!amount || amount < min) { err.textContent = `최소 ${fmt(min)} 칩 이상 신청할 수 있습니다.`; return; }
    if (amount > avail) { err.textContent = '보유 칩보다 많이 신청할 수 없습니다.'; return; }
    const btn = m.el.querySelector('[data-ok]');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 신청 중';
    try {
      const res = await api.requestSettlement(amount, randKey('evo-settle'));
      await refreshMe();
      m.close();
      toast(`신청 번호 ${res.request_no} · ${fmt(res.amount)} 칩이 보류 처리되었습니다.`, { type: 'ok', title: '정산 신청 완료', timeout: 6000 });
      renderWallet();
    } catch (e) {
      if (e.isAuth) return onAuthError();
      err.textContent = e.message;
      btn.disabled = false; btn.textContent = '신청하기';
    }
  });
}

/* ---------------- 게임 기록 ---------------- */
async function renderHistory() {
  document.title = '게임 기록 — EVO CASINO';
  const filters = [{ slug: '', name: '전체' }, ...state.games.map((g) => ({ slug: g.slug, name: g.name }))];
  app.innerHTML = shell('#/history', `
    <div class="wrap">
      <div class="page-hd">
        <div><span class="eyebrow">History</span><h1>게임 기록</h1><p>내가 플레이한 모든 게임의 베팅·결과·지급·잔액을 확인하세요.</p></div>
        <a class="btn btn--ghost" href="#/lobby">${icons.arrowLeft} 로비로</a>
      </div>
      <div class="filter-row" data-filters>
        ${filters.map((f) => `<button type="button" class="filter-chip" data-game="${f.slug}" aria-pressed="${state.historyGame === f.slug}">${esc(f.name)}</button>`).join('')}
      </div>
      <div class="card mt-16">
        <div class="table-wrap"><table class="tbl tbl--cards">
          <thead><tr><th>게임</th><th>결과</th><th class="t-right">베팅</th><th class="t-right">지급</th><th class="t-right">순손익</th><th class="t-right">잔액</th><th class="t-right">플레이 시간</th></tr></thead>
          <tbody data-rows><tr><td colspan="7"><div class="row" style="justify-content:center;padding:18px"><span class="spinner"></span></div></td></tr></tbody>
        </table></div>
      </div>
      <div class="row-between mt-12"><span class="hint" data-count></span><button class="btn btn--ghost btn--sm" data-more hidden>더 보기</button></div>
    </div>`);
  bindShell();

  let limit = 30;
  const load = async () => {
    const body = app.querySelector('[data-rows]');
    try {
      const { history } = await api.history(limit, state.historyGame);
      const rows = history || [];
      body.innerHTML = rows.length ? rows.map((h) => {
        const kind = outcomeKind(h.payout_amount, h.bet_amount);
        return `<tr>
          <td data-label="게임"><b>${esc(h.game_name)}</b><div class="hint" style="font-family:var(--font-num);font-size:9.5px">#${esc(String(h.id || '').slice(0, 8))}</div></td>
          <td data-label="결과"><div class="res-cell"><span class="result-tag ${kind}">${kind === 'win' ? '승' : kind === 'push' ? '푸시' : '패'}</span><span>${esc(describeResult(h.slug, h.result_summary))}</span></div></td>
          <td data-label="베팅" class="t-right num">${fmt(h.bet_amount)}</td>
          <td data-label="지급" class="t-right num">${fmt(h.payout_amount)}</td>
          <td data-label="순손익" class="t-right num tone-${kind === 'win' ? 'green' : kind === 'lose' ? 'red' : 'muted'}">${h.net_delta > 0 ? '+' : ''}${fmt(h.net_delta)}</td>
          <td data-label="잔액" class="t-right num muted">${fmt(h.balance_after)}</td>
          <td data-label="플레이 시간" class="t-right muted">${dt(h.played_at)}</td>
        </tr>`;
      }).join('') : `<tr><td colspan="7">${emptyState({ title: '게임 기록이 없습니다', desc: '로비에서 게임을 시작하면 기록이 쌓입니다.', icon: 'history' })}</td></tr>`;
      app.querySelector('[data-count]').textContent = `총 ${rows.length}건 표시`;
      app.querySelector('[data-more]').hidden = rows.length < limit;
    } catch (e) {
      if (e.isAuth) return onAuthError();
      body.innerHTML = `<tr><td colspan="7">${emptyState({ title: '기록을 불러오지 못했습니다', desc: e.message })}</td></tr>`;
    }
  };
  app.querySelectorAll('[data-filters] [data-game]').forEach((b) => b.addEventListener('click', () => {
    state.historyGame = b.dataset.game;
    app.querySelectorAll('[data-filters] [data-game]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    load();
  }));
  app.querySelector('[data-more]').addEventListener('click', () => { limit = Math.min(100, limit + 30); load(); });
  load();
}

/* ---------------- 공지사항 ---------------- */
async function renderNotices() {
  document.title = '공지사항 — EVO CASINO';
  app.innerHTML = shell('#/notices', `
    <div class="wrap">
      <div class="page-hd">
        <div><span class="eyebrow">Notice</span><h1>공지사항</h1><p>운영 공지와 이벤트 안내를 확인하세요.</p></div>
      </div>
      <div class="card card--pad"><div class="notice-list" data-list>
        <div class="row" style="justify-content:center;padding:20px"><span class="spinner"></span></div>
      </div></div>
    </div>`);
  bindShell();
  await loadAnnouncements();
  const host = app.querySelector('[data-list]');
  host.innerHTML = state.announcements.length
    ? state.announcements.map(noticeHTML).join('')
    : emptyState({ title: '등록된 공지가 없습니다', desc: '새 공지가 등록되면 이곳에 표시됩니다.', icon: 'bell' });
}

/* ---------------- 계정 ---------------- */
async function renderAccount() {
  document.title = '내 계정 — EVO CASINO';
  try { await refreshMe(); } catch (e) { if (e.isAuth) return onAuthError(); }
  const u = state.me.user;
  const w = state.me.wallet;
  const p = state.me.profile;
  app.innerHTML = shell('#/account', `
    <div class="wrap">
      <div class="page-hd">
        <div><span class="eyebrow">Account</span><h1>내 계정</h1><p>프로필과 계정 정보를 확인하세요.</p></div>
      </div>
      <div class="account-grid">
        <div class="card profile-card">
          ${avatarHTML('avatar--xl')}
          <div>
            <h2>${esc(p.nickname)}</h2>
            <div class="uid">@${esc(u.username)}</div>
          </div>
          <span class="badge badge--gold">가상 칩 회원</span>
          <div class="profile-stats">
            <div><span>보유 칩</span><b>${fmt(w.balance)}</b></div>
            <div><span>정산 보류</span><b>${fmt(w.pending_settlement)}</b></div>
            <div><span>총 베팅</span><b>${fmt(w.total_wagered)}</b></div>
            <div><span>총 획득</span><b>${fmt(w.total_won)}</b></div>
          </div>
          <button class="btn btn--ghost btn--block" data-logout2>${icons.logout} 로그아웃</button>
        </div>

        <div class="col" style="gap:16px">
          <div class="card">
            <div class="card-hd"><h2>계정 정보</h2></div>
            <div class="card-bd">
              <dl class="kv">
                <dt>아이디</dt><dd class="num">${esc(u.username)}</dd>
                <dt>닉네임</dt><dd>${esc(p.nickname)}</dd>
                <dt>프로필</dt><dd>${esc(p.avatar_type)} · <span style="color:${esc(p.avatar_color)}">${esc(p.avatar_color)}</span></dd>
                <dt>가입일</dt><dd>${dt(u.created_at)}</dd>
                <dt>최근 로그인</dt><dd>${u.last_login_at ? timeAgo(u.last_login_at) : '—'}</dd>
                <dt>계정 상태</dt><dd>${u.status === 'active' ? '<span class="badge badge--green">정상</span>' : '<span class="badge badge--red">정지</span>'}</dd>
              </dl>
            </div>
          </div>

          <div class="card">
            <div class="card-hd"><h2>계정 설정</h2></div>
            <div class="card-bd">
              <div class="settings-list">
                <div class="setting-row">
                  <div><b>닉네임 변경</b><span>게임 화면에 표시되는 이름</span></div>
                  <div class="locked-note">${icons.ban} 현재 API 미지원</div>
                </div>
                <div class="setting-row">
                  <div><b>비밀번호 변경</b><span>주기적인 변경을 권장합니다</span></div>
                  <div class="locked-note">${icons.ban} 현재 API 미지원</div>
                </div>
                <div class="setting-row">
                  <div><b>가상 칩 지갑</b><span>잔액·변동 내역·정산 신청</span></div>
                  <a class="btn btn--sm btn--ghost" href="#/wallet">지갑 열기</a>
                </div>
              </div>
              <div class="auth__note mt-12">${icons.info}<span>닉네임·비밀번호 변경 API는 아직 백엔드에 제공되지 않아 현재 화면에서 변경할 수 없습니다. 변경이 필요하면 운영진(관리자)에게 요청해 주세요.</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>`);
  bindShell();
}

/* ---------------- 부팅 ---------------- */
async function boot() {
  window.addEventListener('hashchange', () => { pageCleanup?.destroy?.(); pageCleanup = null; state.query = ''; route(); });
  /* 첫 사용자 조작에서 오디오 컨텍스트를 깨운다(브라우저 정책) */
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => sound.unlock(), { once: true }));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) {
      const input = app.querySelector('[data-search-input]');
      if (input) { e.preventDefault(); input.focus(); input.select(); }
    }
  });
  try {
    await ensurePublic();
  } catch (e) {
    app.innerHTML = `<div class="auth"><section class="auth__panel"><div class="auth__card">
      <h1>서버에 연결할 수 없습니다</h1>
      <p class="sub">${esc(e.message)}</p>
      <button class="btn btn--gold btn--lg btn--block mt-16" onclick="location.reload()">다시 시도</button>
    </div></section></div>`;
    return;
  }
  route();
}

boot();
