/* EVO CASINO · 참가자 사이트 (라우터 · 로비 · 지갑 · 기록 · 계정 · 공지 · 인증) */

import { api, session, store, RECENT_KEY } from './api.js';
import {
  fmt, signed, dt, dtShort, timeAgo, esc, toast, openModal, confirmModal, statusBadge, SETTLE_STATUS,
  TX_LABEL, describeResult, outcomeKind, emptyState, icons, randKey,
} from './ui.js';
import { gameArt, heroArt, authArt } from './art.js';
import { mountGame, GAME_TAG, GAME_CATEGORY } from './games.js';

const app = document.getElementById('app');

const state = {
  me: null,          // { user, profile, wallet, pending_settlements }
  config: null,
  games: [],
  announcements: [],
  recent: store.get(RECENT_KEY, []),
  route: '',
  filter: 'all',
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
  document.querySelectorAll('[data-bp-balance]').forEach((el) => { el.textContent = fmt(balance()); });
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

function rememberRecent(slug) {
  state.recent = [slug, ...state.recent.filter((s) => s !== slug)].slice(0, 6);
  store.set(RECENT_KEY, state.recent);
}

/* ---------------- 셸 ---------------- */
function shell(active, content) {
  const nav = [
    ['#/lobby', '로비', icons.home],
    ['#/wallet', '지갑', icons.wallet],
    ['#/history', '게임 기록', icons.history],
    ['#/notices', '공지사항', icons.bell],
    ['#/account', '내 정보', icons.user],
  ];
  return `
  <header class="topbar">
    <div class="topbar__in">
      <a class="brand" href="#/lobby" aria-label="EVO CASINO 홈">
        <span class="brand__mark"><span>E</span></span>
        <span class="brand__txt"><span class="brand__name">EVO</span><span class="brand__sub">CASINO</span></span>
      </a>
      <nav class="topnav" aria-label="주 메뉴">
        ${nav.slice(0, 4).map(([href, label]) => `<a href="${href}" ${active === href ? 'aria-current="page"' : ''}>${label}</a>`).join('')}
      </nav>
      <div class="topbar__right">
        <a class="balance-pill" href="#/wallet" aria-label="보유 칩 ${fmt(balance())}">
          <svg class="chip-ico" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#D4AF37" fill-opacity=".18" stroke="#F5D061" stroke-width="1.4"/><circle cx="12" cy="12" r="5.4" stroke="#F5D061" stroke-width="1.2" stroke-dasharray="2.4 2"/></svg>
          <span><span class="lbl">CHIPS</span><span class="amt num" data-balance-pill>${fmt(balance())}</span></span>
        </a>
        <div class="user-menu" data-user-menu>
          <button class="user-btn" data-user-btn aria-haspopup="menu" aria-expanded="false">
            ${avatarHTML()}<span class="nm">${esc(nickname())}</span>
          </button>
          <div class="user-dd" data-user-dd hidden>
            <div class="user-dd__hd"><b>${esc(nickname())}</b><span>@${esc(state.me?.user?.username || '')}</span></div>
            <a href="#/account">${icons.user} 내 계정</a>
            <a href="#/wallet">${icons.wallet} 가상 칩 지갑</a>
            <a href="#/history">${icons.history} 게임 기록</a>
            <div class="sep"></div>
            <button class="danger" data-logout>${icons.logout} 로그아웃</button>
          </div>
        </div>
      </div>
    </div>
  </header>
  <main id="main" class="page">${content}</main>
  <footer class="site-foot">
    <div class="site-foot__in">
      <span>EVO CASINO · 가상 칩 전용 플랫폼 · 현금 환전 및 실제 금액 베팅 없음</span>
      <span>© 2026 EVO CASINO</span>
    </div>
  </footer>
  <nav class="tabbar" aria-label="모바일 메뉴">
    ${nav.map(([href, label, ico]) => `<a href="${href}" ${active === href ? 'aria-current="page"' : ''}>${ico}<span>${label === '게임 기록' ? '기록' : label}</span></a>`).join('')}
  </nav>`;
}

function bindShell() {
  const menu = app.querySelector('[data-user-menu]');
  const btn = app.querySelector('[data-user-btn]');
  const dd = app.querySelector('[data-user-dd]');
  if (btn) {
    btn.addEventListener('click', () => {
      const open = dd.hasAttribute('hidden');
      if (open) dd.removeAttribute('hidden'); else dd.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (e) => {
      if (!menu.contains(e.target)) { dd.setAttribute('hidden', ''); btn.setAttribute('aria-expanded', 'false'); }
    }, { once: false });
  }
  app.querySelector('[data-logout]')?.addEventListener('click', logout);
}

function logout() {
  session.clear();
  state.me = null;
  state.recent = [];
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
    const slug = hash.split('/')[2];
    renderGamePage(slug);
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
function authShell(formHtml, { title, sub, foot, showBrand = true }) {
  return `<div class="auth">
    <aside class="auth__art">
      ${showBrand ? `<a class="brand" href="#/login"><span class="brand__mark"><span>E</span></span><span class="brand__txt"><span class="brand__name">EVO</span><span class="brand__sub">CASINO</span></span></a>` : ''}
      <div>
        <h2>프리미엄 가상 카지노,<br>테이블 위의 긴장감 그대로</h2>
        <p>바카라부터 게임쇼까지 8개의 라이브 테이블을 가상 칩으로 즐기세요. 실제 현금 베팅과 환전은 없습니다.</p>
        <div class="art">${authArt()}</div>
        <ul>
          <li>${icons.check} 가입 즉시 10,000 가상 칩 지급</li>
          <li>${icons.check} 모든 결과는 서버에서 공정하게 생성</li>
          <li>${icons.check} 무현금 · 가상 칩 전용 플랫폼</li>
        </ul>
      </div>
      <p style="position:relative;z-index:2;font-size:11px;color:var(--muted-2)">© 2026 EVO CASINO · 가상 칩 전용 · 현금 환전 없음 · 실제 도박 아님</p>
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
    title: '로그인', sub: '보유하신 가상 칩으로 바로 이어서 플레이하세요.',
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
      toast(`${esc(nick)}님, 가입을 환영합니다. ${fmt(res.signup_bonus || 0)} 칩이 지급되었습니다.`, { type: 'ok', title: '가입 완료', timeout: 6000 });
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
function gameCard(g) {
  const tag = GAME_TAG[g.slug] || 'GAME';
  return `<button class="gcard" data-slug="${esc(g.slug)}" style="--accent:${esc(g.accent_color)}" aria-label="${esc(g.name)} 시작">
    <div class="gcard__art">
      ${gameArt(g.slug)}
      <div class="gcard__glow"></div>
      <div class="gcard__tags">
        <span class="badge ${tag === 'LIVE' ? 'badge--green' : tag === 'GAME SHOW' ? 'badge--gold' : ''}">${tag === 'LIVE' ? '<i class="dot dot--live"></i>' : ''}${tag}</span>
        <span class="badge badge--mute">${catLabel(g.category)}</span>
      </div>
    </div>
    <div class="gcard__body">
      <div class="gcard__name"><b>${esc(g.name)}</b>${icons.arrowRight}</div>
      <p class="gcard__desc">${esc(g.description)}</p>
      <div class="gcard__foot">
        <span class="gcard__bet">${fmt(g.min_bet)} ~ ${fmt(g.max_bet)}</span>
        <span class="gcard__play">플레이</span>
      </div>
    </div>
  </button>`;
}

function renderLobby() {
  document.title = 'EVO CASINO — 프리미엄 가상 카지노';
  const cfg = state.config || {};
  const cats = ['all', 'table', 'slot', 'live', 'arcade'];
  const catName = { all: '전체', table: '테이블', slot: '슬롯', live: '라이브', arcade: '아케이드' };
  const list = state.filter === 'all' ? state.games : state.games.filter((g) => g.category === state.filter);
  const recentGames = state.recent.map(gameBySlug).filter(Boolean).slice(0, 4);
  const mainte = cfg.maintenance === true;

  const content = `
    <div class="wrap">
    ${mainte ? `<div class="banner" style="border-color:rgba(248,113,113,.35);background:rgba(248,113,113,.08);color:#FCA5A5">${icons.info}<span><b>점검 중</b>${esc(cfg.maintenance_message || '현재 점검 중입니다.')}</span></div>` : ''}
    <section class="hero">
      <div class="hero__copy">
        <span class="hero__kicker">Premium Virtual Casino</span>
        <h1>테이블 위의 <em>긴장감</em>을<br>가상 칩으로 즐기세요</h1>
        <p>바카라·룰렛·블랙잭부터 게임쇼까지 8개 라이브 테이블. 모든 결과는 서버에서 생성되며, 실제 현금 베팅은 없습니다.</p>
        <div class="hero__cta">
          <a class="btn btn--gold btn--lg" href="#games">게임 시작 ${icons.arrowRight}</a>
          <a class="btn btn--ghost btn--lg" href="#/wallet">${icons.wallet} 칩 지갑</a>
        </div>
        <div class="hero__meta">
          <div><b>${fmt(balance())}</b><span>보유 칩</span></div>
          <div><b>8</b><span>라이브 게임</span></div>
          <div><b>24/7</b><span>언제나 오픈</span></div>
          <div><b>100%</b><span>가상 칩</span></div>
        </div>
      </div>
      <div class="hero__art">${heroArt()}</div>
    </section>

    ${cfg.notice_banner ? `<div class="banner">${icons.bell}<span class="grow"><b>NOTICE</b>${esc(cfg.notice_banner)}</span><a href="#/notices" class="badge badge--gold">공지 보기</a></div>` : ''}

    ${recentGames.length ? `
    <section class="sect">
      <div class="sect-hd"><h2>최근 이용한 게임</h2><a class="hint" href="#/history">기록 전체 보기 →</a></div>
      <div class="recent-row">
        ${recentGames.map((g) => `<a class="recent-item" href="#/game/${esc(g.slug)}">
          <span class="thumb">${gameArt(g.slug)}</span>
          <span class="grow"><b>${esc(g.name)}</b><span>${fmt(g.min_bet)} ~ ${fmt(g.max_bet)}</span></span>
          ${icons.arrowRight}
        </a>`).join('')}
      </div>
    </section>` : ''}

    <section class="sect" id="games">
      <div class="sect-hd">
        <h2>게임 로비</h2>
        <div class="segmented" role="group" aria-label="게임 분류">
          ${cats.map((c) => `<button data-cat="${c}" aria-pressed="${state.filter === c}">${catName[c]}</button>`).join('')}
        </div>
      </div>
      <div class="game-grid">
        ${list.map(gameCard).join('')}
        ${list.length === 0 ? emptyState({ title: '해당 분류의 게임이 없습니다', icon: 'cards' }) : ''}
      </div>
    </section>

    <section class="sect">
      <div class="sect-hd"><h2>공지사항</h2><a class="hint" href="#/notices">전체 보기 →</a></div>
      <div class="card card--pad">
        <div class="notice-list" data-notices>
          <div class="row" style="gap:10px"><span class="spinner"></span><span class="hint">공지사항을 불러오는 중…</span></div>
        </div>
      </div>
    </section>

    <div class="legal">
      <strong>안내</strong>
      <p>EVO CASINO는 실제 금액을 사용하지 않는 가상 칩 전용 엔터테인먼트 플랫폼입니다. 가상 칩은 현금으로 환전되지 않으며, 어떤 형태의 실제 베팅·도박도 제공하지 않습니다. 만 19세 미만도 이용할 수 있으나 실제 금전 거래는 불가능합니다.</p>
    </div>
    </div>`;

  app.innerHTML = shell('#/lobby', content);
  bindShell();

  app.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    state.filter = b.dataset.cat;
    const y = window.scrollY;
    renderLobby();
    window.scrollTo(0, y);
  }));
  app.querySelectorAll('[data-slug]').forEach((b) => b.addEventListener('click', () => {
    location.hash = `#/game/${b.dataset.slug}`;
  }));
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
function renderGamePage(slug) {
  const game = gameBySlug(slug);
  if (!game) {
    app.innerHTML = shell('#/lobby', `<div class="wrap">${emptyState({ title: '게임을 찾을 수 없습니다', desc: '로비에서 다시 선택해 주세요.' })}</div>`);
    bindShell();
    return;
  }
  document.title = `${game.name} — EVO CASINO`;
  rememberRecent(slug);

  app.innerHTML = shell('#/lobby', `
    <div class="wrap game-page">
      <div class="crumb"><a href="#/lobby">로비</a> ${icons.arrowRight} <span>${catLabel(game.category)}</span> ${icons.arrowRight} <span class="gold">${esc(game.name)}</span></div>
      <div class="game-top">
        <div class="game-top__left">
          <a class="back-btn" href="#/lobby" aria-label="로비로">${icons.arrowLeft}</a>
          <div class="game-title">
            <h1>${esc(game.name)} <span class="badge ${GAME_TAG[game.slug] === 'LIVE' ? 'badge--green' : 'badge--gold'}">${GAME_TAG[game.slug] || 'GAME'}</span></h1>
            <span>${esc(game.description)}</span>
          </div>
        </div>
        <div class="game-top__right">
          <span class="limit-chip">최소 <b>${fmt(game.min_bet)}</b></span>
          <span class="limit-chip">최대 <b>${fmt(game.max_bet)}</b></span>
          <span class="limit-chip">보유 <b data-balance-pill>${fmt(balance())}</b></span>
        </div>
      </div>
      <div data-game-host></div>
    </div>`);
  bindShell();

  const host = app.querySelector('[data-game-host]');
  pageCleanup = mountGame(host, {
    game,
    state,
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

      <section class="sect" style="margin-top:30px">
        <div class="sect-hd"><h2>정산 신청 내역</h2><span class="hint">신청 즉시 보유 칩에서 보류로 이동합니다</span></div>
        <div class="card">
          <div class="table-wrap"><table class="tbl tbl--cards" data-settlements>
            <thead><tr><th>신청 번호</th><th>수량</th><th>상태</th><th>신청일</th><th>처리일</th><th>메모</th></tr></thead>
            <tbody><tr><td colspan="6"><div class="row" style="justify-content:center;padding:16px"><span class="spinner"></span></div></td></tr></tbody>
          </table></div>
        </div>
      </section>

      <section class="sect">
        <div class="sect-hd"><h2>칩 변동 기록</h2><span class="hint">최근 50건</span></div>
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
        <td data-label="신청 번호"><b class="num" style="font-size:12px">${esc(s.request_no)}</b></td>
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
        <div class="bp-result" style="padding:14px 16px">
          <span class="muted">신청 가능</span><b class="num">${fmt(avail)} 칩</b>
        </div>
        <div class="field">
          <label for="st-amt">신청 수량</label>
          <input class="input num" id="st-amt" inputmode="numeric" value="${Math.min(avail, min * 10)}">
          <span class="hint">최소 ${fmt(min)} · 최대 ${fmt(max)} 칩</span>
        </div>
        <div class="amount-quick">
          ${[10, 25, 50, 100].map((p) => `<button class="btn btn--ghost btn--sm" data-q="${p}">${p === 100 ? '전액' : `${p}%`}</button>`).join('')}
        </div>
        <div class="auth__note">${icons.info}<span>신청하면 해당 수량이 즉시 보유 칩에서 차감되어 <b>보류</b> 상태로 이동합니다. 관리자 승인·거절 결과는 신청 내역에서 확인할 수 있으며, 거절되면 잔액으로 복구됩니다.</span></div>
        <div class="field-err" data-err></div>
      </div>`,
    footer: `<button class="btn btn--ghost" data-cancel>취소</button><button class="btn btn--gold" data-ok>신청하기</button>`,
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
      paintBalance();
      m.close();
      toast(`신청 번호 ${res.request_no} · ${fmt(res.amount)} 칩이 보류 처리되었습니다.`, { type: 'ok', title: '정산 신청 완료', timeout: 6000 });
      loadWalletData();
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
        ${filters.map((f) => `<button class="filter-chip" data-game="${f.slug}" aria-pressed="${state.historyGame === f.slug}">${esc(f.name)}</button>`).join('')}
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
          <td data-label="게임"><b>${esc(h.game_name)}</b><div class="hint" style="font-family:var(--font-num);font-size:10px">#${esc(String(h.id || '').slice(0, 8))}</div></td>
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

        <div class="col" style="gap:18px">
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
            <div class="card-bd"><div class="settings-list">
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
  app.querySelector('[data-logout2]')?.addEventListener('click', logout);
}

/* ---------------- 부팅 ---------------- */
async function boot() {
  window.addEventListener('hashchange', () => { pageCleanup = null; route(); });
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
