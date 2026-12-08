/* EVO CASINO · 참가자 사이트 (셸 · 검색 · 로비 · 지갑 · 기록 · 계정 · 공지 · 인증) */

import { api, session, store, RECENT_KEY } from './api.js?v=202612340';
import {
  fmt, dt, dtShort, timeAgo, esc, toast, openModal, statusBadge, rankLabel,
  TX_LABEL, describeResult, outcomeKind, emptyState, icons, randKey, shortChips, segmentKo,
} from './ui.js?v=202612340';
import { gameArt, authArt } from './art.js?v=202612340';
import { mountGame, GAME_TAG, GAME_CATEGORY } from './games.js?v=202612340';
import {
  roomsFor, roomById, roomHref, parseGameHash,
} from './rooms.js?v=202612340';
import { sound } from './sound.js?v=202612340';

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
  catChip: 'all',
  historyGame: '',
  favs: (() => { const v = store.get('evo.casino.player.favs.v1', []); return Array.isArray(v) ? v : []; })(),
  heroIndex: 0,
  gamesAt: 0,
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
  sicbo: '주사위 3개 · 슈퍼 배당 5x~888x · 합계·트리플·조합 베팅',
  'dragon-tiger': '카드 한 장으로 겨루는 스피드 테이블',
  slots: '3릴 심볼 매치 · 최대 50배',
  'crazy-time': 'Evolution 54칸 휠 · 보너스 4종 게임쇼',
  'coin-flip': '앞면 아니면 뒷면 · 적중 1.97배',
  'lightning-roulette': '럭키 넘버 1~5개 · 스트레이트 업 최대 500배',
  'lightning-baccarat': '라이트닝 카드 2~8배 · 20% 라이트닝 피',
  'xxxtreme-baccarat': '라이트닝 카드 4~8장 · 최대 10배 · 50% 피',
  'lightning-dragon-tiger': '라이트닝 수트 2~8배 · 20% 피',
  'race-track': '50마리 중 6마리 · 말별 가변 배당 단승',
};
const GAME_KEYWORDS = {
  baccarat: '바카라 baccarat 카드 player banker 뱅커 타이 tie 펠트',
  roulette: '룰렛 roulette 휠 wheel 레드 블랙 red black 숫자 number 제로',
  blackjack: '블랙잭 blackjack 21 카드 딜러 dealer',
  sicbo: '슈퍼 식보 sicbo super 주사위 dice 트리플 triple 합계 슈퍼배당',
  'dragon-tiger': '드래곤타이거 dragon tiger 용 호 카드',
  slots: '슬롯 slot 슬롯머신 릴 reel 잭팟 세븐 체리',
  'crazy-time': '크레이지타임 crazy time 게임쇼 wheel 휠 멀티플라이어',
  'coin-flip': '코인플립 coin flip 동전 앞면 뒷면 heads tails',
  'lightning-roulette': '라이트닝 룰렛 lightning roulette 럭키 넘버 배수 500배',
  'lightning-baccarat': '라이트닝 바카라 lightning baccarat 라이트닝 카드 피 수수료',
  'xxxtreme-baccarat': 'XXX트림 라이트닝 바카라 xxxtreme 10배 50% 피',
  'lightning-dragon-tiger': '라이트닝 드래곤 타이거 수트 수티드 타이 배수',
  'race-track': '레이스 트랙 race track 경마 말 경주 단승',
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
  const chip = document.querySelector('.hdr .chipbadge');
  if (chip) chip.setAttribute('aria-label', `보유 가상 칩 ${fmt(balance())}`);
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
    <span class="search__nm"><b>${esc(title)}</b><span>${esc(sub)} · ${fmt(g.min_bet)} ~ ${fmt((e.room?.max ?? g.max_bet))}</span></span>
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

  /* 로비는 결과를 페이지 안(가로 카드)에 보여 주므로 자동완성 패널을 겹치지 않게 숨긴다 */
  const hasInline = () => !!app.querySelector('[data-lobby-search]');
  const showPanel = (show) => {
    const on = show && !hasInline();
    panel.hidden = !on;
    if (on) panel.innerHTML = searchPanelHTML(input.value);
  };
  const onInput = () => {
    state.query = input.value;
    wrap.classList.toggle('has-q', !!input.value);
    applyLobbySearch();
    showPanel(true);
  };
  input.addEventListener('input', onInput);
  input.addEventListener('focus', () => { if (!input.value) showPanel(true); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const hdr = app.querySelector('[data-hdr]');
      if (!panel.hidden) { showPanel(false); return; }
      if (state.query.trim()) {
        input.value = '';
        state.query = '';
        wrap.classList.remove('has-q');
        applyLobbySearch();
        return;
      }
      input.blur();
      if (hdr?.classList.contains('is-search-open')) {
        hdr.classList.remove('is-search-open');
        app.querySelector('[data-search-open]')?.setAttribute('aria-expanded', 'false');
      }
      return;
    }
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
    applyLobbySearch();
    input.focus();
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-search-go]')) { showPanel(false); input.blur(); }
  });
  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) showPanel(false);
  });
  if (state.query) applyLobbySearch();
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
  const searchBtn = `<button class="hbtn" type="button" data-search-open aria-label="게임 검색" aria-expanded="false" title="검색">${icons.search}</button>`;
  return `
  <header class="hdr${isGame ? ' hdr--game' : ''}" data-hdr>
    <div class="hdr__in">
      <a class="brand" href="#/lobby" aria-label="EVO CASINO 로비">
        <span class="brand__mark"><span>E</span></span>
        <span class="brand__txt"><span class="brand__name">EVO</span><span class="brand__sub">CASINO</span></span>
      </a>
      ${isGame ? gameHTML : searchHTML}
      <div class="hdr__right">
        ${isGame ? '' : searchBtn}
        <button class="hbtn" type="button" data-menu-open aria-label="메뉴 열기" aria-expanded="false" aria-haspopup="dialog">${icons.menu}</button>
        <a class="chipbadge" href="#/wallet" aria-label="보유 가상 칩 ${fmt(balance())}" title="보유 가상 칩">
          <svg class="chipbadge__ico" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#D0A94B" fill-opacity=".2" stroke="#F6E3A3" stroke-width="1.4"/><circle cx="12" cy="12" r="5.4" stroke="#F6E3A3" stroke-width="1.2" stroke-dasharray="2.4 2"/></svg>
          <b class="num" data-balance-pill>${fmt(balance())}</b>
        </a>
      </div>
    </div>
  </header>
  <div class="sdrawer" data-drawer hidden>
    <button class="sdrawer__scrim" type="button" data-drawer-close aria-label="메뉴 닫기"></button>
    <aside class="sdrawer__panel" role="dialog" aria-modal="true" aria-label="메뉴">
      <div class="sdrawer__hd">
        ${avatarHTML('avatar--lg')}
        <div class="sdrawer__who"><b>${esc(nickname())}</b><span>@${esc(state.me?.user?.username || '')}</span></div>
        <button class="icon-btn" type="button" data-drawer-close aria-label="메뉴 닫기">${icons.x}</button>
      </div>
      <a class="sdrawer__bal" href="#/wallet">
        <span>보유 가상 칩</span>
        <b class="num" data-balance-pill>${fmt(balance())}</b>
        <em>지갑 열기 ${icons.arrowRight}</em>
      </a>
      <nav class="sdrawer__nav">
        ${nav.map(([href, label, ico]) => `<a href="${href}" ${active === href ? 'aria-current="page"' : ''}>${ico}<span>${label}</span></a>`).join('')}
      </nav>
      <div class="sdrawer__ft">
        <button type="button" class="sdrawer__row" data-sound aria-pressed="${!sound.muted}">
          ${sound.muted ? icons.soundOff : icons.soundOn}<span>사운드</span><b>${sound.muted ? '꺼짐' : '켜짐'}</b>
        </button>
        <button type="button" class="sdrawer__row sdrawer__row--danger" data-logout>${icons.logout}<span>로그아웃</span></button>
      </div>
      <p class="sdrawer__note">가상 칩 전용 · 현금 환전 없음</p>
    </aside>
  </div>
  <main id="main" class="page">${content}</main>
  <footer class="site-foot">
    <div class="site-foot__in">
      <span>EVO CASINO · 가상 칩 전용 · 현금 환전 및 실제 금액 베팅 없음</span>
      <span>© 2026 EVO CASINO</span>
    </div>
  </footer>`;
}

function bindShell() {
  const hdr = app.querySelector('[data-hdr]');
  const searchBtn = app.querySelector('[data-search-open]');
  const input = () => app.querySelector('[data-search-input]');

  /* 로비(전체)로 돌아가기 — 카테고리 필터·검색어를 초기화한다 */
  const goHome = () => {
    state.filter = 'all';
    state.query = '';
    state.catChip = 'all';
    if (location.hash === '#/lobby') {
      renderLobby();
      window.scrollTo({ top: 0 });
    } else {
      location.hash = '#/lobby';
    }
  };
  app.querySelectorAll('.brand').forEach((brand) => brand.addEventListener('click', (e) => {
    if (!session.token || !state.me) return;
    e.preventDefault();
    goHome();
  }));

  /* 검색 아이콘 → 검색창 토글 */
  if (hdr && searchBtn) {
    searchBtn.addEventListener('click', () => {
      const open = !hdr.classList.contains('is-search-open');
      hdr.classList.toggle('is-search-open', open);
      searchBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        setTimeout(() => input()?.focus(), 30);
      } else if (input()) {
        input().value = '';
        state.query = '';
        app.querySelector('[data-search]')?.classList.remove('has-q');
        applyLobbySearch();
      }
    });
  }

  /* 메뉴 드로어 */
  const drawer = app.querySelector('[data-drawer]');
  const menuBtn = app.querySelector('[data-menu-open]');
  const setDrawer = (open) => {
    if (!drawer) return;
    drawer.hidden = !open;
    drawer.classList.toggle('is-open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('is-locked', open);
  };
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', () => {
      /* 게임 화면에서는 같은 ≡ 메뉴를 바텀 시트로 연다 (v20) */
      const screen = document.querySelector('[data-game-host]')?.__evo;
      if (screen?.openSheet) { screen.openSheet(); return; }
      setDrawer(drawer.hidden);
    });
    /* X · 백드롭 · 메뉴 링크 — 위임 처리(동적 갱신에도 항상 닫힌다) */
    drawer.addEventListener('click', (e) => {
      if (e.target.closest?.('[data-drawer-close]')) { e.preventDefault(); setDrawer(false); }
    });
    drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => {
      setDrawer(false);
      if (a.getAttribute('href') === '#/lobby') goHome();
    }));
    /* 다른 페이지·라우트로 이동하면 열린 메뉴는 자동으로 닫는다 */
    if (!window.__evoDrawerRouteBound) {
      window.__evoDrawerRouteBound = true;
      window.addEventListener('hashchange', () => {
        const d = document.querySelector('[data-drawer]');
        if (d && !d.hidden) {
          d.hidden = true;
          d.classList.remove('is-open');
          document.body.classList.remove('is-locked');
          document.querySelector('[data-menu-open]')?.setAttribute('aria-expanded', 'false');
        }
        document.querySelectorAll('[data-tsheet]').forEach((n) => n.remove());
        document.body.classList.remove('is-locked');
      });
    }
    if (!window.__evoDrawerEscBound) {
      window.__evoDrawerEscBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const d = document.querySelector('[data-drawer]');
        if (d && !d.hidden) {
          d.hidden = true;
          d.classList.remove('is-open');
          document.body.classList.remove('is-locked');
          document.querySelector('[data-menu-open]')?.setAttribute('aria-expanded', 'false');
        }
      });
    }
  }

  app.querySelectorAll('[data-logout],[data-logout2]').forEach((b) => b.addEventListener('click', logout));
  app.querySelectorAll('[data-sound]').forEach((b) => b.addEventListener('click', () => {
    const muted = sound.toggle();
    if (!muted) sound.click();
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
    b.setAttribute('title', muted ? '소리 켜기' : '소리 끄기');
    if (b.classList.contains('sdrawer__row')) {
      b.innerHTML = `${muted ? icons.soundOff : icons.soundOn}<span>사운드</span><b>${muted ? '꺼짐' : '켜짐'}</b>`;
    } else {
      b.innerHTML = muted ? icons.soundOff : icons.soundOn;
    }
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
  /* 게임 화면이면 그 게임에 맞는 BGM(studio / gameshow), 그 외에는 정지 */
  try { sound.setScene(hash.startsWith('#/game/') ? parseGameHash(hash).slug : null); } catch { /* noop */ }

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
    default:
      renderLobby();
      refreshGames().then((changed) => {
        if (changed && (location.hash === '#/lobby' || location.hash === '')) renderLobby();
      });
      break;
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
    state.gamesAt = Date.now();
  }
}

/* 관리자 게임 설정(최소·최대 베팅·활성)이 바뀌면 로비·게임 카드에 그대로 반영한다.
   탭이 살아 있는 동안에도 1분마다 새로 받아오고, 값이 달라졌을 때만 다시 그린다. */
async function refreshGames(maxAge = 60000) {
  if (Date.now() - (state.gamesAt || 0) < maxAge) return false;
  try {
    const games = await api.games();
    const next = (games.games || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    const sig = (list) => JSON.stringify(list.map((g) => [g.slug, g.min_bet, g.max_bet, g.is_active, g.name]));
    const changed = sig(next) !== sig(state.games);
    state.games = next;
    state.gamesAt = Date.now();
    return changed;
  } catch { return false; }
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

/* ---------------- 로비 (Evolution 모바일 스타일) ---------------- */
const FAV_KEY = 'evo.casino.player.favs.v1';

/* 카테고리 스트립 — 아이콘 위 · 이름 아래 1줄 가로 스크롤
   v20: 일반방(스피드)과 배당방(라이트닝·XXXtreme)을 같은 카테고리에 모았다.
         ⚡ 라이트닝 단독 카테고리는 없애고 바카라·드래곤 타이거·룰렛 안에 나란히 보인다. */
const LOBBY_CATS = [
  { key: 'all', title: '전체', icon: 'grid' },
  { key: 'pick', title: '추천게임', icon: 'trophy' },
  { key: 'baccarat', title: '바카라', icon: 'cards' },
  { key: 'blackjack', title: '블랙잭', icon: 'suit' },
  { key: 'roulette', title: '룰렛', icon: 'wheel' },
  { key: 'sicbo', title: '슈퍼 식보', icon: 'dice' },
  { key: 'dragon-tiger', title: '드래곤 타이거', icon: 'bolt' },
  { key: 'slots', title: '슬롯', icon: 'reels' },
  { key: 'crazy-time', title: '크레이지 타임', icon: 'sparkles' },
  { key: 'coin-flip', title: '코인 플립', icon: 'chip' },
  { key: 'race-track', title: '🏇 레이스 트랙', icon: 'trophy' },
];
/* 카테고리 → 게임 slug (배당방 포함). 없는 키는 자기 자신 한 게임 */
const CAT_GAMES = {
  baccarat: ['baccarat', 'lightning-baccarat', 'xxxtreme-baccarat'],
  roulette: ['roulette', 'lightning-roulette'],
  'dragon-tiger': ['dragon-tiger', 'lightning-dragon-tiger'],
};
const catGames = (key) => (CAT_GAMES[key] || [key]).map((slug) => state.games.find((g) => g.slug === slug)).filter(Boolean);
const catTitle = (key) => LOBBY_CATS.find((c) => c.key === key)?.title || key;
const SECTION_TITLE = { slots: '슬롯머신 인기 게임', 'coin-flip': '코인 플립 인기 게임' };
const GAME_EN = {
  baccarat: 'BACCARAT', roulette: 'ROULETTE', blackjack: 'BLACKJACK', sicbo: 'SUPER SIC BO',
  'dragon-tiger': 'DRAGON TIGER', slots: 'SLOTS', 'crazy-time': 'CRAZY TIME', 'coin-flip': 'COIN FLIP',
  'lightning-roulette': 'LIGHTNING ROULETTE', 'lightning-baccarat': 'LIGHTNING BACCARAT',
  'xxxtreme-baccarat': 'XXXTREME LIGHTNING BACCARAT', 'lightning-dragon-tiger': 'LIGHTNING DRAGON TIGER',
  'race-track': 'RACE TRACK',
};
const PICK_GAMES = ['crazy-time', 'baccarat', 'roulette', 'coin-flip'];
const POPULAR_GAMES = ['baccarat', 'blackjack', 'roulette', 'slots'];
const LIVE_SLUGS = ['baccarat', 'roulette', 'sicbo', 'dragon-tiger', 'crazy-time',
  'lightning-roulette', 'lightning-baccarat', 'xxxtreme-baccarat', 'lightning-dragon-tiger', 'race-track'];
/* 서버 배당(ui.js 의 MUL · README)과 동일한 값만 표기 */
const PAY_FACTS = {
  baccarat: [['플레이어', '2.00×'], ['뱅커', '1.95×'], ['타이', '9.00×'], ['플레이어/뱅커 페어', '12.00×'], ['노커미션 뱅커 6', '1.50×']],
  roulette: [['스트레이트', '36×'], ['컬럼 · 더즌', '3×'], ['레드 · 블랙', '2×'], ['홀 · 짝', '2×']],
  blackjack: [['블랙잭', '3:2'], ['일반 승', '2.00×'], ['푸시', '1.00×'], ['8덱 · S17 · HIT/STAND', '']],
  sicbo: [['낮은 수·높은 수·홀·짝', '2×'], ['모든 트리플', '31×'], ['각 트리플', '151×'], ['슈퍼 배당', '10×~1,000×']],
  'dragon-tiger': [['드래곤', '2.00×'], ['타이거', '2.00×'], ['타이', '12.00×'], ['수티드 타이', '51.00×'], ['타이 시 D/T', '절반 반환']],
  slots: [['다이아 3', '40×'], ['세븐 3', '20×'], ['바 3', '12×'], ['체리 3', '3×'], ['다이아 2', '4×']],
  'crazy-time': [['1배', '2×'], ['2배', '3×'], ['5배', '6×'], ['10배', '11×'], ['보너스(코인·캐시·파친코·크레이지타임)', '톱 슬롯 포함 최대 10,000×']],
  'coin-flip': [['앞면', '1.94×'], ['뒷면', '1.94×']],
  'lightning-roulette': [['럭키 스트레이트', '50×~500×'], ['스트레이트', '30×'], ['컬러·더즌', '2~3×']],
  'lightning-baccarat': [['플레이어', '2.00×'], ['뱅커', '1.95×'], ['타이', '6.00×'], ['페어', '10.00×']],
  'xxxtreme-baccarat': [['플레이어', '2.00×'], ['뱅커', '1.97×'], ['타이', '3.85×'], ['페어', '9.00×']],
  'lightning-dragon-tiger': [['드래곤·타이거', '2.00×'], ['타이', '7.50×'], ['수티드 타이', '21.00×']],
  'race-track': [['우승마 단승', '1.05×~89×'], ['RTP', '96%']],
};

const heartIcon = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.4C7.3 17.4 4 14.3 4 10.7A4.35 4.35 0 0 1 12 8a4.35 4.35 0 0 1 8 2.7c0 3.6-3.3 6.7-8 9.7Z"/></svg>`;

const isFav = (key) => state.favs.includes(key);

/* 즐겨찾기 키: 게임 slug 또는 테이블 키(`바카라/table-1`) — 카테고리 그리드의 하트는 테이블 단위 */
function favLabel(key) {
  const e = entryByKey(key);
  return e ? entryLabel(e) : (gameBySlug(key)?.name || key);
}

function toggleFav(key) {
  const name = favLabel(key);
  if (isFav(key)) {
    state.favs = state.favs.filter((s) => s !== key);
    toast(`${name} 즐겨찾기를 해제했습니다.`, { type: 'info', timeout: 1500 });
  } else {
    state.favs = [key, ...state.favs].slice(0, 20);
    toast(`${name} 즐겨찾기에 추가했습니다.`, { type: 'ok', timeout: 1500 });
  }
  store.set(FAV_KEY, state.favs);
  syncFavs();
}

function syncFavs() {
  app.querySelectorAll('[data-fav]').forEach((b) => {
    const on = isFav(b.dataset.fav);
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const sec = app.querySelector('[data-fav-sec]');
  if (sec) {
    const list = favEntries();
    sec.hidden = !list.length;
    const rail = sec.querySelector('[data-rail]');
    if (rail) rail.innerHTML = list.map((e) => tcard(e, { badge: '즐겨찾기' })).join('');
  }
}

const minMaxOf = (e) => {
  const serverMin = Number(e.game.min_bet) || 0;
  const serverMax = Number(e.game.max_bet) || 0;
  const roomMax = Number(e.room?.max) || serverMax;
  const max = serverMax > 0 ? Math.min(serverMax, roomMax || serverMax) : roomMax;
  return { min: serverMin, max: Math.max(serverMin, max) };
};
const entryLabel = (e) => e.room?.name || e.game.name;
const roomLabel = (e) => (e?.room ? `TABLE ${e.room.no}` : 'TABLE 01');
const sectionTitle = (g) => SECTION_TITLE[g.slug] || `${g.name} 인기 테이블`;
const mainEntry = (slug) => {
  const g = gameBySlug(slug);
  if (!g) return null;
  const list = gameEntries(g);
  return list[0] || null;
};
const favEntries = () => state.favs.map(entryByKey).filter(Boolean);

/* 서버 공유 라운드 정보 (캐시 30초 · 로비 전체에서 1회 호출) */
let liveCache = { at: 0, data: null };

async function loadLiveInfo(force = false) {
  if (!force && liveCache.data && Date.now() - liveCache.at < 30000) return liveCache.data;
  const out = {};
  await Promise.all(LIVE_SLUGS.map(async (slug) => {
    try { out[slug] = await api.live(slug, 8); } catch { out[slug] = null; }
  }));
  liveCache = { at: Date.now(), data: out };
  return out;
}

const rpFor = (slug, o) => {
  if (!o) return null;
  if (slug === 'baccarat') return o.winner === 'player' ? ['p', 'P'] : o.winner === 'banker' ? ['b', 'B'] : ['t', 'T'];
  if (slug === 'roulette') return [o.color === 'red' ? 'b' : o.color === 'black' ? 'p' : 't', String(o.number)];
  if (slug === 'sicbo') return [o.triple ? 't' : (Number(o.total) || 0) >= 11 ? 'b' : 'p', String(o.total)];
  if (slug === 'dragon-tiger') return o.winner === 'dragon' ? ['b', 'D'] : o.winner === 'tiger' ? ['p', 'T'] : ['t', 'X'];
  if (slug === 'crazy-time') return [o.segment === 'loss' ? 't' : 'p', segmentKo(o.segment)];
  if (slug === 'lightning-roulette') return [o.color === 'red' ? 'b' : o.color === 'black' ? 'p' : 't', String(o.number)];
  if (slug === 'lightning-baccarat' || slug === 'xxxtreme-baccarat') return o.winner === 'player' ? ['p', 'P'] : o.winner === 'banker' ? ['b', 'B'] : ['t', 'T'];
  if (slug === 'lightning-dragon-tiger') return o.winner === 'dragon' ? ['b', 'D'] : o.winner === 'tiger' ? ['p', 'T'] : ['t', 'X'];
  if (slug === 'race-track') return ['p', String(o.winner_lane || '—')];
  return ['t', '—'];
};

const recentOutcome = (slug) => {
  const st = liveCache.data?.[slug];
  const last = st?.last?.outcome || (st?.round?.phase === 'reveal' ? st.round.outcome : null);
  if (!last) return '<span class="tcard__res-wait">결과 준비 중</span>';
  return `<span>최근</span> ${esc(describeResult(slug, last))}`;
};

/* ---------------- 카드 / 배너 조각 ---------------- */
function tcard(e, { badge = '' } = {}) {
  const { game, room } = e;
  const { min, max } = minMaxOf(e);
  const on = isFav(game.slug);
  const accent = room?.accent || game.accent_color || '#D0A94B';
  const live = LIVE_SLUGS.includes(game.slug);
  return `<article class="tcard" style="--rr:${esc(accent)}">
    <div class="tcard__media">
      <a class="tcard__hit" href="${esc(e.href)}" aria-label="${esc(entryLabel(e))} 플레이">
        ${gameArt(game.slug, room && game.slug === 'baccarat' ? { sub: `EVO LIVE STUDIO · TABLE ${room.no} · ${room.sub}` } : undefined)}
        <span class="tcard__tags">
          ${badge ? `<span class="tcard__badge">${esc(badge)}</span>` : ''}
          <span class="tcard__live">${live ? '<i class="dot dot--live"></i>LIVE' : esc(tagLabel(GAME_TAG[game.slug] || 'GAME'))}</span>
        </span>
        ${game.slug === 'baccarat' ? '<span class="tcard__road" data-road-preview></span>' : ''}
        <span class="tcard__enter">${icons.play}<span>플레이</span></span>
      </a>
      <button class="tcard__fav${on ? ' is-on' : ''}" type="button" data-fav="${esc(game.slug)}" aria-pressed="${on}" aria-label="${esc(game.name)} 즐겨찾기">${heartIcon}</button>
    </div>
    <a class="tcard__body" href="${esc(e.href)}">
      <span class="tcard__name">${esc(entryLabel(e))}</span>
      <span class="tcard__meta">${esc(game.name)} · ${esc(roomLabel(e))}</span>
      <span class="tcard__res" data-live-res="${esc(game.slug)}">${live ? recentOutcome(game.slug) : '상시 플레이 · 결과 즉시 지급'}</span>
      <span class="tcard__bet"><b class="num">${fmt(min)}</b> ~ <b class="num">${fmt(max)}</b></span>
    </a>
  </article>`;
}

function icard({ hd, rows = [], ft = '', live = '' }) {
  return `<div class="icard"${live ? ` data-live-card="${esc(live)}"` : ''}>
    <span class="icard__hd">${esc(hd)}</span>
    ${live ? `<div class="icard__cells" data-live-cells="${esc(live)}"><span class="icard__wait">불러오는 중…</span></div>` : ''}
    ${rows.map(([k, v]) => `<div class="icard__row"><span>${esc(k)}</span>${v ? `<b>${esc(v)}</b>` : ''}</div>`).join('')}
    ${ft ? `<span class="icard__ft">${esc(ft)}</span>` : ''}
  </div>`;
}

const histCard = (g) => icard({ hd: '최근 결과', live: g.slug, ft: '같은 서버 라운드 기록' });
const roundCard = (g) => `<div class="icard">
    <span class="icard__hd">라운드</span>
    <div class="icard__row"><span>최근 라운드</span><b data-live-no="${esc(g.slug)}">—</b></div>
    <div class="icard__row"><span>베팅 마감</span><b data-live-bet="${esc(g.slug)}">—</b></div>
    <span class="icard__ft">결과 · 지급은 서버가 계산합니다</span>
  </div>`;
const payoutCard = (g) => icard({ hd: '배당', rows: PAY_FACTS[g.slug] || [], ft: '서버 정산 기준' });

/* ---------------- 섹션 ---------------- */
function catStripHTML() {
  return `<nav class="lcat" data-lcat aria-label="게임 카테고리">
    ${LOBBY_CATS.map((c) => `<button type="button" class="lcat__item" data-cat="${c.key}" aria-pressed="${state.filter === c.key}">
      <span class="lcat__ico">${icons[c.icon] || icons.sparkles}</span>
      <span class="lcat__tx">${esc(c.title)}</span>
    </button>`).join('')}
  </nav>`;
}

function heroHTML() {
  const games = state.games;
  if (!games.length) return '';
  return `<section class="lhero" data-hero aria-roledescription="carousel" aria-label="메인 게임 배너">
    <div class="lhero__track" data-hero-track>
      ${games.map((g, i) => {
    const e = mainEntry(g.slug);
    const { min } = e ? minMaxOf(e) : { min: Number(g.min_bet) || 0 };
    const href = e?.href || `#/game/${g.slug}`;
    const on = isFav(g.slug);
    const live = LIVE_SLUGS.includes(g.slug);
    return `<article class="lhero__slide" data-slide="${i}" aria-label="${esc(g.name)} 배너">
          <div class="lhero__art">${gameArt(g.slug)}</div>
          <span class="lhero__shade"></span>
          <div class="lhero__top">
            <span class="lhero__kicker">${live ? '<i class="dot dot--live"></i>' : ''}${live ? 'LIVE' : esc(tagLabel(GAME_TAG[g.slug] || 'TABLE'))} · ${esc(roomLabel(e))}</span>
            <button class="lhero__fav${on ? ' is-on' : ''}" type="button" data-fav="${esc(g.slug)}" aria-pressed="${on}" aria-label="${esc(g.name)} 즐겨찾기">${heartIcon}</button>
          </div>
          <div class="lhero__body">
            <span class="lhero__en">${esc(GAME_EN[g.slug] || '')}</span>
            <h2 class="lhero__name">${esc(g.name)}</h2>
            <p class="lhero__desc">${esc(GAME_DESC[g.slug] || g.description || '')}</p>
            <div class="lhero__bar">
              <span class="lhero__cell"><small>최소 베팅</small><b class="num">${fmt(min)}</b></span>
              <a class="lhero__play" href="${esc(href)}">${icons.play}<span>플레이</span></a>
              <span class="lhero__cell lhero__cell--r"><small>${esc(roomLabel(e))} · ${esc(e?.room?.sub || g.name)}</small><b data-live-meta="${esc(g.slug)}">${live ? '자동 라운드' : '상시 오픈'}</b></span>
            </div>
          </div>
        </article>`;
  }).join('')}
    </div>
    <button class="lhero__nav lhero__nav--prev" type="button" data-hero-prev aria-label="이전 배너">${icons.arrowLeft}</button>
    <button class="lhero__nav lhero__nav--next" type="button" data-hero-next aria-label="다음 배너">${icons.arrowRight}</button>
    <div class="lhero__dots" data-hero-dots>
      ${games.map((g, i) => `<button type="button" class="lhero__dot${i === state.heroIndex ? ' is-on' : ''}" data-go="${i}" aria-label="${esc(g.name)} 배너 보기"></button>`).join('')}
    </div>
  </section>`;
}

function rowSection({ id, title, entries: list, more = null, badge = '', cardBadge = '' }) {
  if (!list.length) return '';
  return `<section class="lrow" data-row="${esc(id)}"${id === 'fav' ? ' data-fav-sec' : ''}>
    <header class="lrow__hd">
      <h2>${esc(title)}${badge ? `<span class="lrow__badge">${esc(badge)}</span>` : ''}</h2>
      ${more ? `<a class="lrow__more" href="${more.href}">${esc(more.label)}${icons.arrowRight}</a>` : ''}
    </header>
    <div class="lrail" data-rail>${list.map((e, i) => tcard(e, { badge: cardBadge === 'rank' ? `TOP ${i + 1}` : cardBadge })).join('')}</div>
  </section>`;
}

/* 카테고리 한 줄 — 배당방(라이트닝)과 일반방 카드가 같은 레일에 나란히 놓인다 (v20) */
function categorySection(key) {
  const games = catGames(key);
  if (!games.length) return '';
  const list = games.flatMap((g) => gameEntries(g));
  if (!list.length) return '';
  const first = games[0];
  const live = LIVE_SLUGS.includes(first.slug);
  const extras = live ? `${histCard(first)}${roundCard(first)}` : (list.length < 3 ? payoutCard(first) : '');
  const title = games.length > 1
    ? `${catTitle(key)} 인기 테이블`
    : sectionTitle(first);
  return `<section class="lgsec" data-gsec="${esc(key)}">
    <header class="lrow__hd">
      <h2>${esc(title)}${games.length > 1 ? `<span class="lrow__badge">${games.length}종</span>` : ''}</h2>
      <a class="lrow__more" href="#/game/${esc(first.slug)}">입장${icons.arrowRight}</a>
    </header>
    <div class="lrail" data-rail>${list.map((e) => tcard(e)).join('')}${extras}</div>
  </section>`;
}

function gameSection(g) {
  const list = gameEntries(g);
  const live = LIVE_SLUGS.includes(g.slug);
  const extras = live ? `${histCard(g)}${roundCard(g)}` : (list.length < 3 ? payoutCard(g) : '');
  return `<section class="lgsec" data-gsec="${esc(g.slug)}">
    <header class="lrow__hd">
      <h2>${esc(sectionTitle(g))}</h2>
      <a class="lrow__more" href="#/game/${esc(g.slug)}">입장${icons.arrowRight}</a>
    </header>
    <div class="lrail" data-rail>${list.map((e) => tcard(e)).join('')}${extras}</div>
  </section>`;
}

/* 바카라 카드 위 최근 결과 스트립 (같은 서버 공유 라운드) */
async function fillRoadPreviews() {
  const hosts = [...app.querySelectorAll('[data-road-preview]')];
  if (!hosts.length) return;
  try {
    const st = await api.live('baccarat', 24);
    const hist = (st.history || []).slice(-6);
    if (!hist.length) return;
    const cells = hist.map((h) => {
      const w = h.outcome?.winner;
      const k = w === 'player' ? 'p' : w === 'banker' ? 'b' : 't';
      return `<i class="rp rp--${k}">${k === 'p' ? 'P' : k === 'b' ? 'B' : 'T'}</i>`;
    }).join('');
    hosts.forEach((host) => {
      host.innerHTML = `<span class="rp__cells">${cells}</span>`;
    });
  } catch {
    hosts.forEach((host) => { host.hidden = true; });
  }
}

/* ---------------- 카테고리 뷰 · 2열 그리드 (v7) ---------------- */
/* 필터 칩: 실제 룸 속성(스피드 · VIP · 프라이빗)으로만 거릅니다. */
const HOT_TABLES = {
  baccarat: ['table-1', 'table-2', 'table-4'],
  blackjack: ['table-1', 'table-3'],
  slots: ['table-1', 'table-2', 'table-4'],
};
const HOT = (slug) => HOT_TABLES[slug] || [];
const CAT_CHIPS = {
  baccarat: [
    { key: 'all', label: '전체', test: () => true },
    { key: 'speed', label: '스피드', test: (r) => r.pace === 'fast' },
    { key: 'hot', label: '핫 테이블', test: (r) => HOT('baccarat').includes(r.id) },
    { key: 'grand', label: '그랜드', test: (r) => r.sub === 'GRAND' },
    { key: 'vip', label: 'VIP', test: (r) => r.vip === true },
    { key: 'private', label: '프라이빗', test: (r) => r.sub === 'SALON' },
  ],
  blackjack: [
    { key: 'all', label: '전체', test: () => true },
    { key: 'speed', label: '스피드', test: (r) => r.pace === 'fast' },
    { key: 'hot', label: '핫 테이블', test: (r) => HOT('blackjack').includes(r.id) },
    { key: 'vip', label: 'VIP', test: (r) => r.vip === true },
    { key: 'private', label: '프라이빗', test: (r) => r.sub === 'SALON' },
  ],
  slots: [
    { key: 'all', label: '전체', test: () => true },
    { key: 'hot', label: '핫 테이블', test: (r) => HOT('slots').includes(r.id) },
    { key: 'low', label: '100 칩', test: (r) => Number(r.min) <= 100 },
    { key: 'premium', label: '프리미엄', test: (r) => Number(r.min) >= 1000 },
  ],
};
const catChipsFor = (slug) => CAT_CHIPS[slug] || [];

function catEntries(game) {
  const chips = catChipsFor(game.slug);
  const chip = chips.find((c) => c.key === state.catChip) || chips[0];
  return gameEntries(game).filter((e) => !e.room || !chip || chip.test(e.room));
}

function gridBadge(e) {
  if (!e.room) return '';
  if (e.room.vip) return 'VIP';
  if (HOT(e.game.slug).includes(e.room.id)) return '인기';
  return '';
}

/* 카드: 썸네일 + 좌상단 배지 + 우상단 하트 + 썸네일 하단 흰색 미니 빅로드(바카라) + 이름/최소 베팅 */
function gridCard(e) {
  const { game, room } = e;
  const { min, max } = minMaxOf(e);
  const on = isFav(e.key);
  const accent = room?.accent || game.accent_color || '#D0A94B';
  const live = LIVE_SLUGS.includes(game.slug);
  const badge = gridBadge(e);
  const art = gameArt(game.slug, room && game.slug === 'baccarat'
    ? { sub: `EVO LIVE STUDIO · TABLE ${room.no} · ${room.sub}` } : undefined);
  return `<article class="gcard2" style="--rr:${esc(accent)}">
    <div class="gcard2__media">
      <a class="gcard2__hit" href="${esc(e.href)}" aria-label="${esc(entryLabel(e))} 입장">
        ${art}
        ${game.slug === 'baccarat' ? '<span class="gcard2__road" data-grid-road aria-hidden="true"></span>' : ''}
      </a>
      <span class="gcard2__tags">
        ${badge ? `<span class="gcard2__badge">${esc(badge)}</span>` : ''}
        ${live ? '<span class="gcard2__live"><i class="dot dot--live"></i>LIVE</span>' : ''}
      </span>
      <button class="gcard2__fav${on ? ' is-on' : ''}" type="button" data-fav="${esc(e.key)}" aria-pressed="${on}" aria-label="${esc(entryLabel(e))} 즐겨찾기">${heartIcon}</button>
    </div>
    <a class="gcard2__body" href="${esc(e.href)}">
      <span class="gcard2__name">${esc(entryLabel(e))}</span>
      <span class="gcard2__row">
        <b class="gcard2__min num">${fmt(min)}</b>
        <span class="gcard2__tbl">${esc(room ? `TABLE ${room.no}` : catLabel(game.category))}</span>
      </span>
      <span class="gcard2__foot">
        <span>최대 ${fmt(max)}</span>
        <span${live ? ` data-live-meta="${esc(game.slug)}"` : ''}>${live ? '자동 라운드' : '상시 플레이'}</span>
      </span>
    </a>
  </article>`;
}

/* 게임 상세 보기(그리드) — 배당방(라이트닝 계열)은 원작 카테고리 안에 함께 놓는다 (v20) */
function catViewHTML(key) {
  const games = catGames(key);
  const single = games.length === 1 ? games[0] : null;
  const chips = single ? catChipsFor(single.slug) : [];
  const list = games.flatMap((g) => catEntries(g));
  const title = single ? single.name : catTitle(key);
  return `<section class="lcatv" data-catv="${esc(key)}">
    <header class="lcatv__hd">
      <h1 class="lcatv__title">${esc(title)}</h1>
      <span class="lcatv__cnt"><b class="num" data-cat-count>${list.length}</b> 테이블</span>
    </header>
    ${chips.length > 1 ? `<div class="lchips" data-chips role="group" aria-label="${esc(title)} 필터">
      ${chips.map((c) => `<button type="button" class="lchip" data-chip="${esc(c.key)}" aria-pressed="${state.catChip === c.key}">${esc(c.label)}</button>`).join('')}
    </div>` : ''}
    <div class="lgrid" data-cat-grid>${list.length ? list.map(gridCard).join('') : catEmpty()}</div>
  </section>`;
}

const catEmpty = () => `<div class="lgrid__empty">${emptyState({ title: '해당 테이블이 없습니다', desc: '다른 필터를 선택해 주세요.', icon: 'grid' })}</div>`;

function paintCatGrid() {
  const grid = app.querySelector('[data-cat-grid]');
  if (!grid) return;
  const list = catGames(state.filter).flatMap((g) => catEntries(g));
  grid.innerHTML = list.length ? list.map(gridCard).join('') : catEmpty();
  app.querySelectorAll('[data-chip]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.chip === state.catChip)));
  const cnt = app.querySelector('[data-cat-count]');
  if (cnt) cnt.textContent = String(list.length);
  fillGridRoads();
  fillLiveBadges();
}

/* ---------------- 미니 빅로드 (실제 서버 기록) ---------------- */
let roadCache = { at: 0, hist: [] };

/* 표준 빅로드: 같은 결과는 한 열에 아래로, 바닥에서는 오른쪽으로 꺾이고,
   다른 결과는 직전 장줄이 시작된 열의 바로 다음 빈 열 첫 행으로(빈칸 0). 타이는 직전 칩에 표시. */
function bigRoadCells(winners, rows = 6) {
  const out = [];
  const grid = [];
  let col = -1;
  let row = -1;
  let startCol = -1;
  let last = '';
  let cur = null;
  const occ = (c, r) => !!grid[c]?.[r];
  winners.forEach((w) => {
    const k = w === 'player' ? 'p' : w === 'banker' ? 'b' : w === 'tie' ? 't' : '';
    if (!k) return;
    if (k === 't') { if (cur) cur.ties += 1; return; }
    if (k === last && cur) {
      if (row + 1 < rows && !occ(col, row + 1)) row += 1;
      else { let c = col + 1; while (occ(c, rows - 1)) c += 1; col = c; row = rows - 1; }
    } else {
      let c = startCol + 1;
      while (occ(c, 0)) c += 1;
      col = c;
      row = 0;
      startCol = c;
    }
    last = k;
    cur = { r: row, c: col, k, ties: 0 };
    if (!grid[col]) grid[col] = [];
    grid[col][row] = 1;
    out.push(cur);
  });
  return out;
}

function miniRoadHTML(hist, cols = 24) {
  const cells = bigRoadCells((hist || []).map((h) => h?.outcome?.winner), 6);
  if (!cells.length) return '';
  const shift = Math.max(0, cells[cells.length - 1].c + 1 - cols);
  const body = cells.map((c) => {
    const col = c.c - shift;
    if (col < 0) return '';
    const g = `grid-row:${c.r + 1};grid-column:${col + 1}`;
    return `<i class="mroad__c mroad__c--${c.k}" style="${g}"></i>${c.ties ? `<i class="mroad__c mroad__c--t" style="${g}"></i>` : ''}`;
  }).join('');
  return `<span class="mroad">${body}</span>`;
}

/* 카드 폭에 맞춰 보여 줄 빅로드 열 수 (칸 크기는 CSS --cell) */
function roadColsFor(host) {
  const cell = parseFloat(getComputedStyle(host).getPropertyValue('--cell')) || 6;
  const w = host.clientWidth - 10;
  if (w < 40) return 24;
  return Math.max(8, Math.floor(w / cell));
}

async function fillGridRoads() {
  const hosts = [...app.querySelectorAll('[data-grid-road]')];
  if (!hosts.length) return;
  if (!roadCache.hist.length || Date.now() - roadCache.at > 30000) {
    try {
      const st = await api.live('baccarat', 120);
      roadCache = { at: Date.now(), hist: st.history || [] };
    } catch { roadCache = { at: Date.now(), hist: [] }; }
  }
  if (!roadCache.hist.length) return;
  hosts.forEach((host) => { host.innerHTML = miniRoadHTML(roadCache.hist, roadColsFor(host)); });
}

/* ---------------- 로비 렌더 ---------------- */
function renderLobby() {
  clearHeroTimer();
  document.title = 'EVO CASINO — 프리미엄 가상 카지노';
  const cfg = state.config || {};
  const mainte = cfg.maintenance === true;
  const filter = state.filter;
  const isAll = filter === 'all';
  const isPick = filter === 'pick';
  const focus = !isAll && !isPick ? catGames(filter) : null;
  const focusKey = focus ? filter : null;
  const recent = recentEntries().slice(0, 6);
  const favList = favEntries();
  const pickList = PICK_GAMES.map(mainEntry).filter(Boolean);
  const popList = POPULAR_GAMES.map(mainEntry).filter(Boolean);

  const sections = [];
  if (isAll) {
    if (favList.length) sections.push(rowSection({ id: 'fav', title: '즐겨찾기', entries: favList, cardBadge: '즐겨찾기' }));
    if (recent.length) sections.push(rowSection({ id: 'recent', title: '최근 게임', entries: recent, more: { href: '#/history', label: '기록 전체' } }));
    sections.push(rowSection({ id: 'popular', title: '인기 게임', entries: popList, badge: 'TOP 4', cardBadge: 'rank' }));
    sections.push(rowSection({ id: 'pick', title: '추천 게임', entries: pickList, cardBadge: '추천' }));
    /* 카테고리 단위로 한 줄씩 — 바카라 줄에 스피드·라이트닝·XXXtreme 이 함께 */
    sections.push(...LOBBY_CATS.filter((c) => c.key !== 'all' && c.key !== 'pick').map((c) => categorySection(c.key)));
  } else if (isPick) {
    sections.push(rowSection({ id: 'pick', title: '추천 게임', entries: pickList, cardBadge: '추천' }));
    sections.push(rowSection({ id: 'popular', title: '인기 게임', entries: popList, badge: 'TOP 4', cardBadge: 'rank' }));
  }

  const content = `
    <div class="wrap lobby-wrap">
      ${mainte ? `<div class="banner banner--warn">${icons.info}<span class="grow"><b>MAINTENANCE</b>${esc(cfg.maintenance_message || '현재 점검 중입니다.')}</span></div>` : ''}
      ${cfg.notice_banner ? `<div class="banner">${icons.bell}<span class="grow"><b>NOTICE</b>${esc(cfg.notice_banner)}</span><a href="#/notices" class="badge badge--gold">공지 보기</a></div>` : ''}
      ${catStripHTML()}
      <div class="lobby" data-lobby-main>
        ${focus && focus.length ? catViewHTML(focusKey) : `${heroHTML()}${sections.join('')}`}
        ${focus ? '' : `<section class="lgsec lgsec--notice">
          <header class="lrow__hd"><h2>공지사항</h2><a class="lrow__more" href="#/notices">전체 보기${icons.arrowRight}</a></header>
          <div class="card card--pad"><div class="notice-list" data-notices>
            <div class="row" style="gap:10px"><span class="spinner"></span><span class="hint">공지사항을 불러오는 중…</span></div>
          </div></div>
        </section>`}
        <div class="legal">
          <strong>안내</strong>
          <p>EVO CASINO는 실제 금액을 사용하지 않는 가상 칩 전용 엔터테인먼트 플랫폼입니다. 가상 칩은 현금으로 환전되지 않으며, 어떤 형태의 실제 베팅·도박도 제공하지 않습니다.</p>
        </div>
      </div>
      <div class="lobby" data-lobby-search hidden>
        <section class="lgsec">
          <header class="lrow__hd"><h2>검색 결과 <span class="lrow__cnt" data-search-count>0</span></h2>
            <button class="lrow__more" type="button" data-search-reset>검색 지우기 ${icons.x}</button>
          </header>
          <div class="lrail" data-search-rail></div>
          <div class="lempty" data-search-empty hidden>${icons.search}<b>검색 결과가 없습니다</b><span>게임 이름이나 테이블 이름(바카라 · VIP · 잭팟)으로 다시 검색해 보세요.</span></div>
        </section>
      </div>
    </div>`;

  app.innerHTML = shell('#/lobby', content);
  document.getElementById('main')?.classList.add('page--lobby');
  bindShell();

  app.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.cat;
    if (state.filter === key) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const cat = app.querySelector('[data-lcat]');
    const sx = cat ? cat.scrollLeft : 0;
    state.query = '';
    state.filter = key;
    state.catChip = 'all';
    const first = (CAT_GAMES[key] || [key])[0];
    state.heroIndex = (key === 'all' || key === 'pick') ? 0 : Math.max(0, state.games.findIndex((g) => g.slug === first));
    renderLobby();
    const nextCat = app.querySelector('[data-lcat]');
    if (nextCat) nextCat.scrollLeft = sx;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  if (!app.dataset.lobbyClickBound) {
    app.dataset.lobbyClickBound = '1';
    app.addEventListener('click', (e) => {
      const fav = e.target.closest('[data-fav]');
      if (fav) { e.preventDefault(); e.stopPropagation(); toggleFav(fav.dataset.fav); return; }
      if (e.target.closest('[data-search-reset]')) {
        state.query = '';
        const input = app.querySelector('[data-search-input]');
        if (input) input.value = '';
        app.querySelector('[data-search]')?.classList.remove('has-q');
        applyLobbySearch();
      }
    });
  }

  bindHero();
  bindDrag(app.querySelector('[data-lcat]'));
  app.querySelectorAll('.lrail').forEach(bindDrag);
  app.querySelectorAll('[data-chip]').forEach((b) => b.addEventListener('click', () => {
    if (state.catChip === b.dataset.chip) return;
    state.catChip = b.dataset.chip;
    paintCatGrid();
  }));
  bindDrag(app.querySelector('[data-chips]'));
  applyLobbySearch();
  fillRoadPreviews();
  fillGridRoads();
  fillLiveBadges();

  loadAnnouncements().then(() => {
    const host = app.querySelector('[data-notices]');
    if (!host) return;
    host.innerHTML = state.announcements.length
      ? state.announcements.slice(0, 3).map(noticeHTML).join('')
      : emptyState({ title: '등록된 공지가 없습니다', desc: '새 공지가 등록되면 이곳에 표시됩니다.', icon: 'bell' });
  });
}

/* ---------------- 로비 상호작용 ---------------- */
function applyLobbySearch() {
  const main = app.querySelector('[data-lobby-main]');
  const box = app.querySelector('[data-lobby-search]');
  if (!main || !box) return;
  const q = state.query.trim();
  main.hidden = !!q;
  box.hidden = !q;
  if (!q) return;
  const hits = searchEntries(q);
  const rail = box.querySelector('[data-search-rail]');
  const cnt = box.querySelector('[data-search-count]');
  const empty = box.querySelector('[data-search-empty]');
  rail.innerHTML = hits.map((e) => tcard(e)).join('');
  cnt.textContent = String(hits.length);
  empty.hidden = hits.length > 0;
  rail.hidden = hits.length === 0;
  bindDrag(rail);
  fillRoadPreviews();
}

function bindDrag(el) {
  if (!el || el.dataset.dragBound) return;
  el.dataset.dragBound = '1';
  let down = false;
  let startX = 0;
  let startLeft = 0;
  let moved = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    down = true; startX = e.clientX; startLeft = el.scrollLeft; moved = 0;
  });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) < 5) return;
    moved = Math.abs(dx);
    el.classList.add('is-drag');
    el.scrollLeft = startLeft - dx;
    e.preventDefault();
  });
  const end = () => { down = false; el.classList.remove('is-drag'); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
  el.addEventListener('click', (e) => {
    if (moved > 6) { e.preventDefault(); e.stopPropagation(); moved = 0; }
  }, true);
  el.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    if (el.scrollWidth <= el.clientWidth + 2) return;
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
}

function bindHero() {
  const hero = app.querySelector('[data-hero]');
  if (!hero) return;
  const track = hero.querySelector('[data-hero-track]');
  const slides = [...track.children];
  const dots = [...hero.querySelectorAll('[data-go]')];
  if (!slides.length) return;

  let idx = Math.min(Math.max(0, state.heroIndex || 0), slides.length - 1);
  let pausedAt = 0;

  const paint = () => dots.forEach((d, i) => {
    d.classList.toggle('is-on', i === idx);
    d.setAttribute('aria-current', i === idx ? 'true' : 'false');
  });
  const goTo = (i, smooth = true) => {
    idx = (i + slides.length) % slides.length;
    state.heroIndex = idx;
    const left = slides[idx].offsetLeft - track.offsetLeft;
    track.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
    paint();
  };
  const onScroll = () => {
    const x = track.scrollLeft;
    let best = 0;
    let dist = Infinity;
    slides.forEach((s, i) => {
      const d = Math.abs(s.offsetLeft - track.offsetLeft - x);
      if (d < dist) { dist = d; best = i; }
    });
    if (best !== idx) { idx = best; state.heroIndex = best; paint(); }
  };

  track.addEventListener('scroll', onScroll, { passive: true });
  hero.querySelectorAll('[data-hero-prev]').forEach((b) => b.addEventListener('click', () => { pausedAt = Date.now(); goTo(idx - 1); }));
  hero.querySelectorAll('[data-hero-next]').forEach((b) => b.addEventListener('click', () => { pausedAt = Date.now(); goTo(idx + 1); }));
  dots.forEach((d) => d.addEventListener('click', () => { pausedAt = Date.now(); goTo(Number(d.dataset.go)); }));
  bindDrag(track);
  track.addEventListener('pointerdown', () => { pausedAt = Date.now(); });
  track.addEventListener('wheel', () => { pausedAt = Date.now(); }, { passive: true });

  requestAnimationFrame(() => {
    track.scrollLeft = slides[idx].offsetLeft - track.offsetLeft;
    paint();
  });

  heroTimer = setInterval(() => {
    if (document.hidden || Date.now() - pausedAt < 9000) return;
    goTo(idx + 1);
  }, 6200);
}

let heroTimer = null;
function clearHeroTimer() { if (heroTimer) { clearInterval(heroTimer); heroTimer = null; } }

async function fillLiveBadges() {
  if (!app.querySelector('[data-live-res]') && !app.querySelector('[data-live-meta]')) return;
  const data = await loadLiveInfo();
  LIVE_SLUGS.forEach((slug) => {
    const st = data?.[slug];
    if (!st?.ok) return;
    const secs = Math.round((Number(st.period_ms) || 0) / 1000);
    const bet = Math.round((Number(st.bet_ms) || 0) / 1000);
    app.querySelectorAll(`[data-live-meta="${slug}"]`).forEach((el) => { el.textContent = secs ? `${secs}초 라운드` : '자동 라운드'; });
    app.querySelectorAll(`[data-live-no="${slug}"]`).forEach((el) => { el.textContent = st.round?.no ? `#${String(st.round.no).slice(-6)}` : '—'; });
    app.querySelectorAll(`[data-live-bet="${slug}"]`).forEach((el) => { el.textContent = bet ? `${bet}초` : '—'; });
    const last = st.last?.outcome || (st.round?.phase === 'reveal' ? st.round.outcome : null);
    app.querySelectorAll(`[data-live-res="${slug}"]`).forEach((el) => {
      el.innerHTML = last
        ? `<span>최근</span> ${esc(describeResult(slug, last))}`
        : '<span class="tcard__res-wait">결과 준비 중</span>';
    });
    const cells = (st.history || []).slice(-6).map((h) => {
      const rp = rpFor(slug, h.outcome);
      return rp ? `<i class="rp rp--${rp[0]}">${esc(rp[1])}</i>` : '';
    }).join('');
    app.querySelectorAll(`[data-live-cells="${slug}"]`).forEach((el) => {
      el.innerHTML = cells || '<span class="icard__wait">기록 없음</span>';
      el.hidden = false;
    });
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

  /* 바카라는 Evolution 실화면처럼 헤더·푸터 없이 화면 전체를 쓴다 */
  document.body.classList.toggle('is-evo-table', ['baccarat', 'blackjack', 'lightning-baccarat', 'xxxtreme-baccarat', 'dragon-tiger', 'lightning-dragon-tiger', 'race-track'].includes(slug));
  document.body.classList.add('is-game');
  app.innerHTML = shell(`#/game/${slug}${room ? `/${room.id}` : ''}`, '<div class="wrap" data-game-host></div>');
  bindShell();

  const host = app.querySelector('[data-game-host]');
  const inner = mountGame(host, {
    game,
    room,
    user: () => state.me?.user || null,
    balance,
    go: (h) => { location.hash = h; },
    onBalance,
    onAuthError,
  });
  pageCleanup = {
    destroy: () => {
      document.body.classList.remove('is-evo-table');
      document.body.classList.remove('is-game');
      inner?.destroy?.();
    },
  };
}

/* ---------------- 지갑 ---------------- */
function rollState(w) {
  const target = Number(w?.rolling_target || 0);
  const wagered = Number(w?.rolling_wagered || 0);
  const remaining = Math.max(Number(w?.rolling_remaining ?? (target - wagered)) || 0, 0);
  const done = target > 0 ? Math.min(wagered, target) : 0;
  const pct = target > 0 ? Math.min(100, Math.floor((done / target) * 100)) : 100;
  return { target, wagered, remaining, done, pct, met: target <= 0 || remaining <= 0 };
}
function rollHTML(w) {
  const r = rollState(w);
  if (r.target <= 0) {
    return `<div class="roll" data-roll><div class="roll__hd"><span>롤링</span><b class="green">조건 없음 · 정산 가능</b></div></div>`;
  }
  return `<div class="roll" data-roll>
    <div class="roll__hd"><span>롤링 달성</span><b>${fmt(r.done)} / ${fmt(r.target)} <small>${r.pct}%</small></b></div>
    <div class="roll__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${r.pct}"><i style="width:${r.pct}%"></i></div>
    <div class="roll__ft ${r.met ? 'is-met' : ''}">${r.met ? '조건 달성 · 정산 가능' : `남은 필요 배팅 <b>${fmt(r.remaining)}</b> 칩`}</div>
  </div>`;
}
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
          ${rollHTML(w)}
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
  const roll = rollState(state.me?.wallet);
  if (!roll.met) {
    toast(`롤링 조건이 남아 있어 정산할 수 없습니다. 남은 필요 배팅 ${fmt(roll.remaining)} 칩.`, { type: 'err', title: '롤링 미달', timeout: 6000 });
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
      if (e.code === 'rolling_required') {
        const rem = Number(e.body?.remaining || 0);
        err.textContent = `롤링 조건이 남아 있습니다. 남은 필요 배팅 ${fmt(rem)} 칩.`;
      } else {
        err.textContent = e.message;
      }
      btn.disabled = false; btn.textContent = '신청하기';
    }
  });
}

/* ---------------- 게임 기록 상세 (Evolution '게임 기록 - 바카라' 스타일) ---------------- */
const SUIT_CHAR = ['♠', '♥', '♦', '♣'];
const ZONE_LABEL = {
  player: '플레이어', banker: '뱅커', tie: '타이',
  player_pair: '플레이어 페어', banker_pair: '뱅커 페어', perfect_pair: '퍼펙트 페어', either_pair: '이더 페어',
  player_bonus: '플레이어 보너스', banker_bonus: '뱅커 보너스', super_six: '극상의 6',
  dragon: '드래곤', tiger: '타이거',
  color: '색상', parity: '홀짝', half: '하프', dozen: '구간', column: '컬럼', number: '넘버',
  big: '빅', small: '스몰', odd: '홀', even: '짝', any_triple: '애니 트리플',
  specific_triple: '스페시픽 트리플', sum: '합계', single: '싱글',
  '1x': '1배', '2x': '2배', '5x': '5배', '10x': '10배',
  cash_hunt: '캐시 헌트', coin_flip: '코인 플립', pachinko: '파친코', heads: '앞면', tails: '뒷면',
};
const VALUE_LABEL = { red: '레드', black: '블랙', odd: '홀', even: '짝', low: '1–18', high: '19–36' };
function zoneLabel(type, value) {
  const base = ZONE_LABEL[type] || type;
  if (!value) return base;
  if (['color', 'parity', 'half'].includes(type)) return `${base} · ${VALUE_LABEL[value] || value}`;
  return `${base} ${value}`;
}
function ghCard(card, suit) {
  const s = SUIT_CHAR[(Number(suit) || 0) % 4];
  const red = s === '♥' || s === '♦';
  return `<span class="gh-card${red ? ' is-red' : ''}"><b>${esc(rankLabel(card))}</b><i>${s}</i></span>`;
}
function histHand(cards, suits, total, label) {
  const list = cards || [];
  return `<div class="gh-hand">
    <span class="gh-hand__label">${esc(label)}</span>
    <div class="gh-hand__cards">${list.length ? list.map((c, i) => ghCard(c, suits?.[i])).join('') : '<span class="hint">카드 정보 없음</span>'}</div>
    <b class="gh-hand__score">${total === undefined || total === null ? '—' : esc(String(total))}</b>
  </div>`;
}

async function openHistoryDetail(id) {
  const m = openModal({ title: '게임 기록', size: '620px', body: '<div class="row" style="justify-content:center;padding:30px"><span class="spinner"></span></div>', footer: '<span class="hint">불러오는 중…</span>' });
  const bd = m.modal.querySelector('.modal-bd');

  const paint = (rec) => {
    const r = rec.result || {};
    const isBac = rec.slug === 'baccarat';
    const ttl = m.modal.querySelector('.modal-hd h2');
    if (ttl) ttl.textContent = `게임 기록 - ${rec.game_name || '게임'}`;
    const winnerKo = { player: '플레이어', banker: '뱅커', tie: '타이', dragon: '드래곤', tiger: '타이거' }[r.winner];
    const settledAt = dt(rec.played_at);
    const startedAt = rec.round_started_at ? dt(rec.round_started_at) : null;
    const zones = Array.isArray(r.bets) ? r.bets : [];
    const rows = zones.map((z) => {
      const bet = Number(z.bet) || 0;
      const pay = Number(z.payout) || 0;
      const net = pay - bet;
      const ratio = bet > 0 && pay > 0 ? (pay / bet).toFixed(2) : null;
      const state = pay === 0 ? 'lose' : pay === bet ? 'push' : 'win';
      return `<div class="gh-row gh-row--${state}" role="row">
        <span role="cell">${esc(zoneLabel(z.bet_type, z.value))}</span>
        <span class="t-right num" role="cell">${fmt(bet)}</span>
        <span class="t-center" role="cell">${state === 'win' ? '승' : state === 'push' ? '반환' : '패'}</span>
        <span class="t-right num" role="cell">${ratio ? `×${ratio}` : '—'}</span>
        <span class="t-right num" role="cell">${fmt(pay)}</span>
        <span class="t-right num ${net > 0 ? 'pos' : net < 0 ? 'neg' : 'dim'}" role="cell">${net > 0 ? '+' : ''}${fmt(net)}</span>
      </div>`;
    }).join('');

    bd.innerHTML = `
      <div class="gh">
        <div class="gh-head">
          <div class="gh-head__top">
            <div><span class="gh-k">테이블</span><b>${esc(rec.game_name)}</b></div>
            <div class="t-right"><span class="gh-k">게임 해결됨</span><b>${esc(settledAt)}</b></div>
          </div>
          <div class="gh-head__top gh-head__top--sub">
            <div><span class="gh-k">게임 번호</span><b class="num">${rec.round_no ? `#${esc(String(rec.round_no))}` : `#${esc(String(rec.id).slice(0, 8))}`}</b></div>
            <div class="t-right"><span class="gh-k">${startedAt ? '게임 시작' : '기록 번호'}</span><b class="num">${esc(startedAt || String(rec.id).slice(0, 8))}</b></div>
          </div>
        </div>

        ${isBac ? `
        <div class="gh-hands">
          ${histHand(r.player_cards, r.player_suits, r.player_total, '플레이어')}
          <div class="gh-hand gh-hand--result">
            <span class="gh-k">결과</span>
            <b class="gh-winner">${esc(winnerKo || '—')}</b>
            ${r.player_pair || r.banker_pair ? `<span class="gh-pair">${[r.player_pair ? 'P페어' : '', r.banker_pair ? 'B페어' : ''].filter(Boolean).join(' · ')}</span>` : ''}
          </div>
          ${histHand(r.banker_cards, r.banker_suits, r.banker_total, '뱅커')}
        </div>` : `
        <div class="gh-plain"><span class="gh-k">결과</span><b>${esc(describeResult(rec.slug, r))}</b></div>`}

        <div class="gh-table">
          <div class="gh-table__hd"><span>베팅 유형</span><span class="t-right">베팅</span><span class="t-center">결과</span><span class="t-right">배당</span><span class="t-right">지급</span><span class="t-right">순손익</span></div>
          ${rows || '<div class="gh-table__empty">구역별 베팅 기록이 없습니다.</div>'}
          <div class="gh-table__sum">
            <span>합계</span><span class="t-right num">${fmt(rec.bet_amount)}</span><span></span><span></span>
            <span class="t-right num">${fmt(rec.payout_amount)}</span>
            <span class="t-right num ${rec.net_delta > 0 ? 'pos' : rec.net_delta < 0 ? 'neg' : 'dim'}">${rec.net_delta > 0 ? '+' : ''}${fmt(rec.net_delta)}</span>
          </div>
        </div>

        <div class="gh-foot">
          <div><span>총 베팅</span><b class="num">${fmt(rec.bet_amount)}</b></div>
          <div><span>총 지급</span><b class="num">${fmt(rec.payout_amount)}</b></div>
          <div><span>순손익</span><b class="num ${rec.net_delta > 0 ? 'pos' : rec.net_delta < 0 ? 'neg' : ''}">${rec.net_delta > 0 ? '+' : ''}${fmt(rec.net_delta)}</b></div>
          <div><span>최종 잔액</span><b class="num">${fmt(rec.balance_after)}</b></div>
        </div>
      </div>`;

    const ft = m.modal.querySelector('.modal-ft');
    if (ft) {
      ft.innerHTML = `
        <button class="btn btn--ghost" data-prev ${rec.prev_id ? '' : 'disabled'}>‹ 이전 게임</button>
        <button class="btn btn--gold" data-back>게임 기록으로 돌아가기</button>
        <button class="btn btn--ghost" data-next ${rec.next_id ? '' : 'disabled'}>다음 게임 ›</button>`;
      ft.querySelector('[data-back]').addEventListener('click', m.close);
      ft.querySelector('[data-prev]')?.addEventListener('click', () => rec.prev_id && load(rec.prev_id));
      ft.querySelector('[data-next]')?.addEventListener('click', () => rec.next_id && load(rec.next_id));
    }
  };

  const load = async (rid) => {
    bd.innerHTML = '<div class="row" style="justify-content:center;padding:30px"><span class="spinner"></span></div>';
    try {
      const res = await api.historyDetail(rid);
      paint(res.record);
    } catch (e) {
      if (e.isAuth) { m.close(); return onAuthError(); }
      bd.innerHTML = emptyState({ title: '기록을 불러오지 못했습니다', desc: e.message, icon: 'history' });
    }
  };
  load(id);
}

/* ---------------- 게임 기록 ---------------- */
async function renderHistory() {
  document.title = '게임 기록 — EVO CASINO';
  const filters = [{ slug: '', name: '전체' }, ...state.games.map((g) => ({ slug: g.slug, name: g.name }))];
  app.innerHTML = shell('#/history', `
    <div class="wrap">
      <div class="page-hd">
        <div><span class="eyebrow">History</span><h1>게임 기록</h1><p>내가 플레이한 모든 게임의 베팅·결과·지급·잔액을 확인하세요. 행을 누르면 라운드 상세가 열립니다.</p></div>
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
        const rn = h.result_summary?.round_no;
        return `<tr class="clickable" data-hist="${esc(h.id)}" title="라운드 상세 보기">
          <td data-label="게임"><b>${esc(h.game_name)}</b><div class="hint" style="font-family:var(--font-num);font-size:9.5px">${rn ? `#${esc(String(rn))}` : `#${esc(String(h.id || '').slice(0, 8))}`}</div></td>
          <td data-label="결과"><div class="res-cell"><span class="result-tag ${kind}">${kind === 'win' ? '승' : kind === 'push' ? '푸시' : '패'}</span><span>${esc(describeResult(h.slug, h.result_summary))}</span></div></td>
          <td data-label="베팅" class="t-right num">${fmt(h.bet_amount)}</td>
          <td data-label="지급" class="t-right num">${fmt(h.payout_amount)}</td>
          <td data-label="순손익" class="t-right num tone-${kind === 'win' ? 'green' : kind === 'lose' ? 'red' : 'muted'}">${h.net_delta > 0 ? '+' : ''}${fmt(h.net_delta)}</td>
          <td data-label="잔액" class="t-right num muted">${fmt(h.balance_after)}</td>
          <td data-label="플레이 시간" class="t-right muted">${dt(h.played_at)} ${icons.arrowRight}</td>
        </tr>`;
      }).join('') : `<tr><td colspan="7">${emptyState({ title: '게임 기록이 없습니다', desc: '로비에서 게임을 시작하면 기록이 쌓입니다.', icon: 'history' })}</td></tr>`;
      body.querySelectorAll('[data-hist]').forEach((tr) => tr.addEventListener('click', () => openHistoryDetail(tr.dataset.hist)));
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
  if (!host) return;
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
  window.addEventListener('hashchange', () => {
    clearHeroTimer();
    pageCleanup?.destroy?.();
    pageCleanup = null;
    state.query = '';
    document.body.classList.remove('is-locked');
    route();
  });
  /* 첫 사용자 조작에서 오디오 컨텍스트를 깨운다(브라우저 정책) */
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => sound.unlock(), { once: true }));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) {
      const hdr = app.querySelector('[data-hdr]');
      const input = app.querySelector('[data-search-input]');
      if (!input) return;
      e.preventDefault();
      hdr?.classList.add('is-search-open');
      app.querySelector('[data-search-open]')?.setAttribute('aria-expanded', 'true');
      input.focus();
      input.select();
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
