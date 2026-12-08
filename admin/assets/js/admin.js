/* EVO CASINO · 관리자 콘솔 (v1.4.0)
   - 게임 기록 삭제 / 활동 기록 삭제 / 홈 버튼 / 다크·골드 대시보드 UI
   - 참가자 사이트와 완전히 분리된 관리자 전용 SPA */

import { adminApi, adminSession, AdminApiError } from './admin-api.js?v=202612360';
import {
  fmt, dt, timeAgo, esc, toast, openModal, confirmModal, statusBadge, icons, emptyState,
  describeResult, outcomeKind, TX_LABEL, randKey,
} from '../../../assets/js/ui.js?v=202612360';
import { historyDetailHTML, bindHistoryDetail } from '../../../assets/js/history-detail.js?v=202612360';

const app = document.getElementById('app');
const S = {
  route: '#/dashboard',
  games: [],
  memberQuery: '',
  memberPage: 1,
  memberStatus: '',
  includeAdmins: false,
  chipQuery: '',
  settleStatus: '',
  histQuery: '',
  histGame: '',
  histPage: 1,
  histSel: new Set(),
  logPage: 1,
  logType: '',
  logQuery: '',
  logSel: new Set(),
  balanceCache: new Map(),
  pending: 0,
};

const NAV = [
  { group: '개요', items: [
    ['#/dashboard', '홈 · 대시보드', icons.home],
  ] },
  { group: '회원', items: [
    ['#/members', '회원 관리 · 상세', icons.users],
    ['#/chips', '칩 지급 / 회수', icons.chip],
  ] },
  { group: '운영', items: [
    ['#/settlements', '정산 처리', icons.wallet],
    ['#/history', '게임 기록', icons.history],
    ['#/logs', '관리자 활동 기록', icons.doc],
  ] },
  { group: '설정', items: [
    ['#/games', '게임 설정 (최소 베팅)', icons.dice],
    ['#/notices', '공지사항', icons.bell],
    ['#/settings', '사이트 설정', icons.settings],
  ] },
];

const TITLES = {
  '#/dashboard': ['운영 대시보드', '실시간 회원 · 칩 · 정산 · 게임 현황'],
  '#/members': ['회원 관리', '카드를 누르면 상세 · 칩 · 롤링 · 누적 초기화'],
  '#/chips': ['칩 지급 / 회수', '회원을 골라 가상 칩을 지급하거나 회수합니다'],
  '#/settlements': ['정산 처리', '가상 칩 정산 신청 승인 · 거절 · 완료'],
  '#/history': ['게임 기록', '모든 참가자의 베팅 · 결과 · 지급 기록'],
  '#/logs': ['관리자 활동 기록', '관리자 계정의 모든 운영 활동 이력'],
  '#/games': ['게임 설정', '게임별 최소·최대 베팅 한도 (참가자 로보·게임에 바로 적용)'],
  '#/notices': ['공지사항 관리', '참가자 사이트에 노출되는 공지'],
  '#/settings': ['사이트 설정', '가입 칩 · 정산 한도 · 점검 모드'],
};

const ACTION = {
  admin_login: ['로그인', 'blue'], admin_logout: ['로그아웃', 'mute'],
  admin_grant: ['칩 지급', 'green'], admin_revoke: ['칩 회수', 'red'],
  user_status: ['회원 정지/해제', 'blue'], user_role: ['권한 변경', 'blue'],
  settlement_approve: ['정산 승인', 'gold'], settlement_reject: ['정산 거절', 'red'],
  settlement_complete: ['정산 완료', 'green'],
  announcement_create: ['공지 등록', 'gold'], announcement_update: ['공지 수정', 'gold'],
  announcement_delete: ['공지 삭제', 'red'],
  setting_update: ['사이트 설정 변경', 'blue'], game_update: ['게임 설정 변경', 'blue'],
  user_delete: ['회원 삭제', 'red'], participants_reset: ['참가자 초기화', 'red'],
  history_delete: ['게임 기록 삭제', 'red'], logs_delete: ['활동 기록 삭제', 'red'],
  rolling_reset: ['롤링 면제', 'blue'], totals_reset: ['누적 초기화', 'amber'],
};

const LOG_TYPES = Object.keys(ACTION);

const view = () => document.getElementById('view');

/* ================= 세션 ================= */
function guard() {
  if (!adminSession.token) { renderLogin(); return false; }
  return true;
}

function onAuthLost(msg = '관리자 인증이 만료되었습니다. 다시 로그인해 주세요.') {
  adminSession.clear();
  toast(msg, { type: 'err' });
  renderLogin();
}

function handleError(e) {
  if (e instanceof AdminApiError && e.isAuth) { onAuthLost(); return true; }
  toast(e.message, { type: 'err' });
  return false;
}

/* ================= 로그인 ================= */
function renderLogin(message = '') {
  document.title = '관리자 로그인 · EVO CASINO';
  app.innerHTML = `<div class="admin-login">
    <div class="login-card">
      <span class="badge-top">${icons.shield} ADMIN CONSOLE</span>
      <h1>EVO CASINO 운영자</h1>
      <p class="sub">관리자 전용 콘솔입니다. 참가자 계정으로는 로그인할 수 없습니다.</p>
      <form data-login novalidate>
        <div class="field">
          <label for="ad-id">관리자 아이디</label>
          <input class="input" id="ad-id" name="username" autocomplete="username" placeholder="관리자 아이디">
        </div>
        <div class="field">
          <label for="ad-pw">비밀번호</label>
          <input class="input" id="ad-pw" name="password" type="password" autocomplete="current-password" placeholder="비밀번호">
        </div>
        <div class="field-err" data-err>${esc(message)}</div>
        <button class="btn btn--gold btn--block btn--lg" type="submit">콘솔 접속</button>
      </form>
      <div class="note">${icons.info}<span>관리자 세션은 이 브라우저 탭에만 보관되며(sessionStorage), 참가자 사이트의 로그인 정보와 완전히 분리되어 있습니다.</span></div>
      <div class="note" style="margin-top:10px">${icons.arrowLeft}<span><a href="../index.html" style="color:var(--gold-2)">참가자 사이트로 이동</a></span></div>
    </div>
  </div>`;

  const form = app.querySelector('[data-login]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const err = form.querySelector('[data-err]');
    const username = form.username.value.trim();
    const password = form.password.value;
    if (!username || !password) { err.textContent = '아이디와 비밀번호를 입력해 주세요.'; return; }
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 확인 중';
    err.textContent = '';
    try {
      const res = await adminApi.login(username, password);
      adminSession.set({ admin_token: res.admin_token, admin: res.admin, issued_at: Date.now() });
      toast(`${res.admin?.username || username} 관리자로 접속했습니다.`, { type: 'ok' });
      await bootShell();
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false; btn.textContent = '콘솔 접속';
    }
  });
}

/* ================= 셸 ================= */
function shell() {
  return `<div class="admin">
    <aside class="side" data-side>
      <a class="side-brand" href="#/dashboard" data-home-brand aria-label="대시보드 홈으로">
        <span class="brand__mark"><span>E</span></span>
        <span class="t"><b>EVO ADMIN</b><span>CONTROL ROOM</span></span>
      </a>
      ${NAV.map((g) => `<div class="side-section">${g.group}</div>
        <nav class="side-nav" aria-label="${g.group}">
          ${g.items.map(([href, label, ico]) => `<a href="${href}" data-nav="${href}">${ico}<span>${label}</span>${href === '#/settlements' ? `<span class="n" data-pending-badge hidden>0</span>` : ''}</a>`).join('')}
        </nav>`).join('')}
      <div class="side-foot">
        <div class="side-user">
          <span class="a">${esc((adminSession.admin?.username || 'A').slice(0, 1).toUpperCase())}</span>
          <div class="grow"><b>${esc(adminSession.admin?.username || 'admin')}</b><span>SUPER ADMIN</span></div>
        </div>
        <div class="side-actions">
          <a href="../index.html" target="_blank" rel="noopener">사이트</a>
          <button data-logout>로그아웃</button>
        </div>
      </div>
    </aside>
    <div class="main">
      <header class="admin-bar">
        <button class="icon-btn menu-btn" data-menu aria-label="메뉴 열기">${icons.menu}</button>
        <a class="home-btn" href="#/dashboard" data-home aria-label="대시보드 홈으로 이동" title="홈 · 대시보드">${icons.home}<span>홈</span></a>
        <div class="bar-title"><h1 data-title>대시보드</h1><div class="sub" data-sub></div></div>
        <div class="right">
          <span class="clock" data-clock></span>
          <button class="btn btn--sm btn--ghost" data-refresh title="현재 화면 새로고침">${icons.refresh} <span class="lbl">새로고침</span></button>
        </div>
      </header>
      <div class="content" id="view"></div>
    </div>
  </div>`;
}

function bindShell() {
  app.querySelector('[data-logout]').addEventListener('click', async () => {
    await adminApi.logout();
    adminSession.clear();
    toast('관리자 세션을 종료했습니다.', { type: 'ok' });
    location.hash = '';
    renderLogin();
  });
  app.querySelector('[data-menu]')?.addEventListener('click', () => app.querySelector('[data-side]').classList.toggle('open'));
  app.querySelectorAll('[data-nav], [data-home], [data-home-brand]').forEach((a) => a.addEventListener('click', () => {
    app.querySelector('[data-side]')?.classList.remove('open');
  }));
  app.querySelector('[data-refresh]').addEventListener('click', () => render(S.route));
  const clock = app.querySelector('[data-clock]');
  const tick = () => {
    const d = new Date();
    clock.textContent = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  tick();
  clearInterval(window.__evoClock);
  window.__evoClock = setInterval(tick, 20000);
}

function setBar(route) {
  const [title, sub] = TITLES[route] || ['관리자', ''];
  document.title = `${title} · EVO CASINO 관리자`;
  app.querySelector('[data-title]').textContent = title;
  app.querySelector('[data-sub]').textContent = sub;
  app.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const home = app.querySelector('[data-home]');
  if (home) home.classList.toggle('is-current', route === '#/dashboard');
}

async function bootShell() {
  app.innerHTML = shell();
  bindShell();
  if (!S.games.length) {
    try { S.games = (await adminApi.games()).games || []; } catch { /* noop */ }
  }
  refreshPending();
  render(location.hash || '#/dashboard');
}

async function refreshPending() {
  try {
    const d = await adminApi.dashboard();
    S.pending = (d.stats?.pending_requests || 0) + (d.stats?.approved_requests || 0);
    const badge = app.querySelector('[data-pending-badge]');
    if (badge) {
      badge.textContent = String(S.pending);
      badge.hidden = S.pending === 0;
    }
    S.lastStats = d.stats;
  } catch (e) { if (e instanceof AdminApiError && e.isAuth) onAuthLost(); }
}

/* ================= 라우터 ================= */
const ROUTES = {
  '#/dashboard': viewDashboard,
  '#/members': viewMembers,
  '#/chips': viewChips,
  '#/settlements': viewSettlements,
  '#/history': viewHistory,
  '#/logs': viewLogs,
  '#/games': viewGames,
  '#/notices': viewNotices,
  '#/settings': viewSettings,
};

async function render(route) {
  if (!guard()) return;
  if (!app.querySelector('.admin')) { app.innerHTML = shell(); bindShell(); }
  const hash = route || '#/dashboard';
  if (hash === '#/login' || hash === '') { location.hash = '#/dashboard'; return; }
  S.route = hash;
  const fn = ROUTES[hash] || viewDashboard;
  setBar(hash in ROUTES ? hash : '#/dashboard');
  window.scrollTo(0, 0);
  try { await fn(); } catch (e) { handleError(e); }
}

function loading(rows = 4) {
  return `<div class="panel"><div class="panel-bd">
    <div class="col" style="gap:10px">${Array.from({ length: rows }, () => '<div class="skeleton" style="height:42px"></div>').join('')}</div>
  </div></div>`;
}

/* ================= 대시보드 ================= */
async function viewDashboard() {
  view().innerHTML = loading(6);
  const [d, logs, recent] = await Promise.all([adminApi.dashboard(), adminApi.logs(1, 7), adminApi.history('', '', 1, 7)]);
  const s = d.stats || {};
  const maxWager = Math.max(1, ...(s.top_games || []).map((g) => Number(g.wagered) || 0));
  S.pending = (s.pending_requests || 0) + (s.approved_requests || 0);
  const badge = app.querySelector('[data-pending-badge]');
  if (badge) { badge.textContent = String(S.pending); badge.hidden = S.pending === 0; }

  view().innerHTML = `
    <div class="stat-cards">
      ${statCard('전체 회원', fmt(s.players), `가입 오늘 ${fmt(s.players_today)} · 7일 ${fmt(s.new_players_7d)}`, '', 'users')}
      ${statCard('활성 회원', fmt(s.active_players), '정상 이용 중', 'green', 'user')}
      ${statCard('정지 회원', fmt(s.suspended_players), '이용 제한', s.suspended_players ? 'red' : 'mute', 'ban')}
      ${statCard('전체 보유 칩', fmt(s.total_balance), '참가자 지갑 합계', 'gold', 'wallet')}
      ${statCard('오늘 베팅', fmt(s.wagered_today), `${fmt(s.bets_today)} 라운드 · 지급 ${fmt(s.payout_today)}`, 'blue', 'dice')}
      ${statCard('정산 대기', fmt(S.pending), `보류 칩 ${fmt(s.pending_chips)}`, S.pending ? 'amber' : 'mute', 'chip')}
    </div>

    <div class="dash-grid">
      <div class="dash-col">
        <div class="panel">
          <div class="panel-hd"><h2>${icons.chip} 칩 지급 현황</h2><span class="hint">누적·보류·롤링</span></div>
          <div class="panel-bd">
            <div class="kpi-grid">
              <div><span>누적 지급</span><b class="gold">${fmt(s.total_granted)}</b></div>
              <div><span>누적 획득</span><b>${fmt(s.total_won)}</b></div>
              <div><span>누적 베팅</span><b>${fmt(s.total_wagered)}</b></div>
              <div><span>정산 보류</span><b>${fmt(s.pending_chips)}</b></div>
              <div><span>롤링 조건 회원</span><b>${fmt(s.rolling_players)}명</b></div>
              <div><span>남은 필요 배팅</span><b class="gold">${fmt(s.rolling_remaining_total)}</b></div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-hd"><h2>${icons.trend} 인기 게임 (누적 베팅)</h2><span class="hint">상위 ${Math.min(5, (s.top_games || []).length)}개</span></div>
          <div class="panel-bd">
            ${(s.top_games || []).length ? `<div class="chart">${s.top_games.map((g) => `
              <div class="chart-row">
                <span class="nm">${esc(g.game_name)}</span>
                <span class="chart-bar"><i style="width:${Math.max(3, Math.round((Number(g.wagered) / maxWager) * 100))}%"></i></span>
                <span class="v">${fmt(g.wagered)}</span>
              </div>`).join('')}</div>` : emptyState({ title: '아직 게임 기록이 없습니다', icon: 'cards' })}
          </div>
        </div>

        <div class="panel">
          <div class="panel-hd"><h2>${icons.history} 최근 게임 기록</h2><button class="btn btn--sm btn--ghost" data-go="#/history">전체 보기</button></div>
          <div class="panel-bd flush">
            ${(recent.rows || []).length ? `<div class="table-wrap"><table class="tbl"><tbody>
              ${recent.rows.map((h) => `<tr>
                <td><b style="font-size:12.5px">${esc(h.game_name)}</b><div class="hint">${esc(h.nickname || h.username)} · ${esc(describeResult(h.slug, h.result_summary))}</div></td>
                <td class="right money ${h.net_delta > 0 ? 'pos' : h.net_delta < 0 ? 'neg' : ''}">${h.net_delta > 0 ? '+' : ''}${fmt(h.net_delta)}</td>
                <td class="right muted" style="white-space:nowrap">${timeAgo(h.played_at)}</td>
              </tr>`).join('')}
            </tbody></table></div>` : `<div class="panel-bd">${emptyState({ title: '아직 게임 기록이 없습니다', icon: 'cards' })}</div>`}
          </div>
        </div>

        <div class="panel">
          <div class="panel-hd"><h2>${icons.clock} 최근 관리자 활동</h2><button class="btn btn--sm btn--ghost" data-go="#/logs">전체 보기</button></div>
          <div class="panel-bd">
            ${(logs.rows || []).length ? `<div class="list-simple">
              ${logs.rows.map((l) => {
                const [label, tone] = ACTION[l.action_type] || [l.action_type, ''];
                return `<div><span class="badge badge--${tone}">${esc(label)}</span><span class="grow">${esc(l.target_username || l.admin_username || '—')}</span><span class="dim">${timeAgo(l.created_at)}</span></div>`;
              }).join('')}
            </div>` : emptyState({ title: '활동 기록이 없습니다', icon: 'doc' })}
          </div>
        </div>
      </div>

      <div class="dash-col">
        <div class="panel">
          <div class="panel-hd"><h2>${icons.wallet} 정산 신청 현황</h2><button class="btn btn--sm btn--ghost" data-go="#/settlements">관리</button></div>
          <div class="panel-bd">
            <div class="kpi-grid two">
              <div><span>처리 대기</span><b style="color:#FCD34D">${fmt(s.pending_requests)}</b></div>
              <div><span>승인 대기</span><b style="color:#93C5FD">${fmt(s.approved_requests)}</b></div>
              <div><span>완료</span><b>${fmt(s.completed_requests)}</b></div>
              <div><span>오늘 신청</span><b>${fmt(s.settlements_today)}</b></div>
            </div>
            <div class="hint mt-12">승인된 신청은 실제 정산 처리 후 ‘완료’로 마감해 주세요.</div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-hd"><h2>${icons.grid} 바로가기</h2><span class="hint">주요 관리 기능</span></div>
          <div class="panel-bd">
            <div class="quick-grid">
              ${[['#/members', '회원 관리', icons.users], ['#/chips', '칩 지급/회수', icons.chip], ['#/settlements', '정산 관리', icons.wallet],
                 ['#/history', '게임 기록', icons.history], ['#/logs', '활동 기록', icons.doc], ['#/notices', '공지사항', icons.bell]]
                .map(([href, label, ico]) => `<button class="quick" data-go="${href}">${ico}<span>${label}</span></button>`).join('')}
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-hd"><h2>${icons.users} 최근 가입 회원</h2><button class="btn btn--sm btn--ghost" data-go="#/members">전체 보기</button></div>
          <div class="panel-bd flush">
            ${(s.recent_signups || []).length ? `<div class="table-wrap"><table class="tbl"><tbody>
              ${s.recent_signups.map((u) => `<tr class="clickable" data-user="${esc(u.id)}">
                <td><div class="who"><span class="a" style="background:#6B7280">${esc((u.nickname || u.username || '?').slice(0, 1))}</span><div><b>${esc(u.nickname || '—')}</b><span>@${esc(u.username)}</span></div></div></td>
                <td class="right muted">${timeAgo(u.created_at)}</td>
              </tr>`).join('')}
            </tbody></table></div>` : `<div class="panel-bd">${emptyState({ title: '가입한 회원이 없습니다', icon: 'users' })}</div>`}
          </div>
        </div>
      </div>
    </div>`;

  view().querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.go; }));
  view().querySelectorAll('[data-user]').forEach((tr) => tr.addEventListener('click', () => openMember(tr.dataset.user)));
}

function statCard(label, value, sub, tone = '', ico = null) {
  return `<div class="stat-card ${tone}"><div class="lbl">${ico ? icons[ico] : ''}${esc(label)}</div><div class="val">${value}</div><div class="sub">${esc(sub)}</div></div>`;
}

/* ================= 회원 관리 ================= */
async function viewMembers() {
  view().innerHTML = `
    <div class="toolbar">
      <div class="searchbox">${icons.search}<input class="input" data-q placeholder="아이디 또는 닉네임 검색" value="${esc(S.memberQuery)}">
        <button type="button" class="xclear" data-qclear aria-label="검색어 지우기" title="검색어 지우기" hidden>${icons.x}</button></div>
      <select class="select" data-status style="width:150px">
        <option value="">전체 상태</option>
        <option value="active">활성</option>
        <option value="suspended">정지</option>
      </select>
      <label class="switch" style="margin-left:4px"><input type="checkbox" data-admins ${S.includeAdmins ? 'checked' : ''}><span class="track"></span><span class="hint">관리자 포함</span></label>
      <button class="btn btn--gold" data-search>검색</button>
      <span class="spacer"></span>
      <span class="hint" data-total></span>
    </div>
    <p class="member-hint">${icons.info} 카드를 누르면 <b>상세</b>(잔액 · 누적 · 롤링 · 기록 · 칩 · 초기화)가 열립니다. 목록은 <b>최근 변동이 있는 회원</b>이 위로 올라옵니다.</p>
    <div class="tbl-wrap" data-table>${loading(5)}</div>
    <div class="pager" data-pager hidden></div>`;

  const q = view().querySelector('[data-q]');
  const qc = view().querySelector('[data-qclear]');
  const syncClear = () => { if (qc) qc.hidden = !q.value; };
  syncClear();
  q.addEventListener('input', (e) => { S.memberQuery = e.target.value; syncClear(); });
  qc?.addEventListener('click', () => {
    q.value = ''; S.memberQuery = ''; S.memberPage = 1; syncClear();
    loadMembers(); q.focus();
  });
  const st = view().querySelector('[data-status]');
  st.value = S.memberStatus;
  view().querySelector('[data-search]').addEventListener('click', () => { S.memberPage = 1; loadMembers(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { S.memberPage = 1; loadMembers(); } });
  st.addEventListener('change', () => { S.memberStatus = st.value; S.memberPage = 1; loadMembers(); });
  view().querySelector('[data-admins]').addEventListener('change', (e) => { S.includeAdmins = e.target.checked; S.memberPage = 1; loadMembers(); });
  loadMembers();
}

function rollCell(w) {
  const target = Number(w.rolling_target || 0);
  const wagered = Number(w.rolling_wagered || 0);
  if (target <= 0) return '<span class="dim">조건 없음</span>';
  const done = Math.min(wagered, target);
  const pct = Math.min(100, Math.floor((done / target) * 100));
  const met = done >= target;
  return `<div class="rollmini ${met ? 'is-met' : ''}"><b>${fmt(done)} / ${fmt(target)}</b><span>${pct}%</span><i><em style="width:${pct}%"></em></i></div>`;
}

async function loadMembers() {
  const host = view().querySelector('[data-table]');
  const pager = view().querySelector('[data-pager]');
  host.innerHTML = loading(4);
  try {
    const res = await adminApi.users(S.memberQuery, S.memberPage, 30, S.memberStatus, S.includeAdmins ? '' : 'player');
    const rows = res.rows || [];
    view().querySelector('[data-total]').textContent = `총 ${fmt(res.total)}명 · 최근 변동 순`;
    host.innerHTML = rows.length ? `<div class="mem-grid">${rows.map(memberCard).join('')}</div>`
      : emptyState({ title: '조건에 맞는 회원이 없습니다', desc: '참가자가 가입하면 이곳에 표시됩니다. 관리자 계정은 “관리자 포함”을 켜면 볼 수 있습니다.', icon: 'users' });

    host.querySelectorAll('[data-card]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-open]') || e.target.closest('[data-del]') || e.target.closest('[data-quick]')) return;
        openMember(card.dataset.card);
      });
    });
    host.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openMember(b.dataset.open)));
    host.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const row = rows.find((r) => r.id === b.dataset.quick);
      if (!row) return;
      try {
        const d = await adminApi.user(row.id);
        openChips(d.user, d, b.dataset.mode);
      } catch (err) { handleError(err); }
    }));
    host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmModal({
        title: '참가자 계정 삭제',
        message: `<b>${esc(b.dataset.name)}</b> (@${esc(b.dataset.user)}) 계정을 완전히 삭제합니다.`,
        detail: '계정·프로필·칩 잔액·원장·베팅/게임 기록·정산 신청·세션이 모두 삭제되며 <b>되돌릴 수 없습니다</b>.<br>관리자 계정과 사이트 설정, 다른 회원의 데이터는 그대로 유지됩니다.',
        confirmLabel: '계정 삭제', tone: 'danger',
      });
      if (!ok) return;
      try {
        const r = await adminApi.userDelete(b.dataset.del);
        const d = r.deleted || {};
        toast(`@${esc(r.username || b.dataset.user)} 계정을 삭제했습니다. (기록 ${fmt(d.game_history || 0)}건 · 원장 ${fmt(d.wallet_transactions || 0)}건)`, { type: 'ok', timeout: 4500 });
        loadMembers();
      } catch (err) { handleError(err); }
    }));

    pager.hidden = res.total <= 30;
    pager.innerHTML = `<span>${S.memberPage} 페이지 · 총 ${fmt(res.total)}명</span>
      <div class="btns"><button class="btn btn--sm btn--ghost" data-prev ${S.memberPage <= 1 ? 'disabled' : ''}>이전</button>
      <button class="btn btn--sm btn--ghost" data-next ${S.memberPage * 30 >= res.total ? 'disabled' : ''}>다음</button></div>`;
    pager.querySelector('[data-prev]')?.addEventListener('click', () => { S.memberPage = Math.max(1, S.memberPage - 1); loadMembers(); });
    pager.querySelector('[data-next]')?.addEventListener('click', () => { S.memberPage += 1; loadMembers(); });
  } catch (e) {
    host.innerHTML = emptyState({ title: '회원 목록을 불러오지 못했습니다', desc: e.message, icon: 'users' });
  }
}

/* 회원 카드 — 한 눈에: 프로필 · 아이디/닉네임 · 잔액 · 누적 지급/획득 · 롤링 · 상태 · 최근 활동 */
function memberCard(u) {
  const name = u.nickname || u.username || '—';
  const active = u.status === 'active';
  const rt = Number(u.rolling_target || 0);
  const rw = Number(u.rolling_wagered || 0);
  const roll = rt > 0
    ? rollCell(u)
    : '<span class="dim">조건 없음</span>';
  return `<article class="mem-card${active ? '' : ' is-off'}" data-card="${esc(u.id)}" tabindex="0" role="button" aria-label="${esc(name)} 회원 상세">
    <div class="mem-card__hd">
      <span class="a" style="background:${esc(u.avatar_color || '#6B7280')}">${esc(name.slice(0, 1))}</span>
      <div class="mem-card__who">
        <b>${esc(name)}${u.role === 'admin' ? ' <em class="tag-admin">ADMIN</em>' : ''}</b>
        <span>@${esc(u.username)}</span>
      </div>
      <span class="badge ${active ? 'badge--green' : 'badge--red'}">${active ? '활성' : '정지'}</span>
    </div>
    <div class="mem-card__money">
      <div><span>현재 잔액</span><b class="gold">${fmt(u.balance)}</b></div>
      <div><span>누적 지급</span><b>${fmt(u.total_granted)}</b></div>
      <div><span>누적 획득</span><b>${fmt(u.total_won)}</b></div>
    </div>
    <div class="mem-card__roll"><span>현재 롤링</span>${roll}</div>
    <div class="mem-card__ft">
      <span class="mem-card__when">${icons.clock}${u.last_activity_at ? timeAgo(u.last_activity_at) : '—'}</span>
      <div class="row" style="gap:5px">
        <button class="btn btn--sm btn--ghost" data-quick="${esc(u.id)}" data-mode="revoke">회수</button>
        <button class="btn btn--sm btn--gold" data-quick="${esc(u.id)}" data-mode="grant">지급</button>
        <button class="btn btn--sm btn--ghost" data-open="${esc(u.id)}">상세</button>
      </div>
    </div>
  </article>`;
}

/* ================= 칩 지급 / 회수 전용 화면 ================= */
async function viewChips() {
  view().innerHTML = `
    <div class="toolbar">
      <div class="searchbox">${icons.search}<input class="input" data-q placeholder="아이디 또는 닉네임 검색" value="${esc(S.chipQuery)}">
        <button type="button" class="xclear" data-qclear aria-label="검색어 지우기" title="검색어 지우기" hidden>${icons.x}</button></div>
      <button class="btn btn--gold" data-search>검색</button>
      <span class="spacer"></span>
      <span class="hint">회원을 고르면 지급/회수 창이 열립니다 · 지급 시 롤링 %를 함께 설정합니다</span>
    </div>
    <div class="tbl-wrap" data-table>${loading(5)}</div>`;

  const q = view().querySelector('[data-q]');
  const qc = view().querySelector('[data-qclear]');
  const syncClear = () => { if (qc) qc.hidden = !q.value; };
  syncClear();
  q.addEventListener('input', (e) => { S.chipQuery = e.target.value; syncClear(); });
  qc?.addEventListener('click', () => { q.value = ''; S.chipQuery = ''; syncClear(); loadChips(); q.focus(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadChips(); });
  view().querySelector('[data-search]').addEventListener('click', loadChips);
  loadChips();
}

async function loadChips() {
  const host = view().querySelector('[data-table]');
  host.innerHTML = loading(5);
  try {
    const res = await adminApi.users(S.chipQuery, 1, 50, '', 'player');
    const rows = res.rows || [];
    host.innerHTML = rows.length ? `<div class="table-wrap"><table class="tbl tbl--cards">
      <thead><tr><th>회원</th><th class="t-right">보유 칩</th><th class="t-right">롤링</th><th class="t-right">보류</th><th>상태</th><th class="t-right">칩 처리</th></tr></thead>
      <tbody>${rows.map((u) => `<tr data-user="${esc(u.id)}">
        <td data-label="회원"><div class="who"><span class="a" style="background:${esc(u.avatar_color || '#6B7280')}">${esc((u.nickname || u.username || '?').slice(0, 1))}</span>
          <div><b>${esc(u.nickname || '—')}</b><span>@${esc(u.username)}</span></div></div></td>
        <td data-label="보유 칩" class="t-right money gold">${fmt(u.balance)}</td>
        <td data-label="롤링" class="t-right money">${rollCell(u)}</td>
        <td data-label="보류" class="t-right money dim">${fmt(u.pending_settlement)}</td>
        <td data-label="상태">${u.status === 'active' ? '<span class="badge badge--green">활성</span>' : '<span class="badge badge--red">정지</span>'}</td>
        <td data-label="칩 처리" class="t-right"><div class="row" style="gap:6px;justify-content:flex-end">
          <button class="btn btn--sm btn--ghost" data-revoke>${icons.minus} 회수</button>
          <button class="btn btn--sm btn--gold" data-grant>${icons.plus} 지급</button>
        </div></td>
      </tr>`).join('')}</tbody></table></div>`
      : emptyState({ title: '회원이 없습니다', desc: '아이디/닉네임을 바꿔 검색해 보세요.', icon: 'users' });

    host.querySelectorAll('tr[data-user]').forEach((tr) => {
      const row = rows.find((r) => r.id === tr.dataset.user);
      const act = async (mode) => {
        try {
          const d = await adminApi.user(row.id);
          openChips(d.user, d, mode);
        } catch (e) { handleError(e); }
      };
      tr.querySelector('[data-grant]')?.addEventListener('click', () => act('grant'));
      tr.querySelector('[data-revoke]')?.addEventListener('click', () => act('revoke'));
    });
  } catch (e) {
    host.innerHTML = emptyState({ title: '회원 목록을 불러오지 못했습니다', desc: e.message, icon: 'users' });
  }
}

/* ================= 회원 상세 ================= */
async function openMember(id) {
  const m = openModal({ title: '회원 상세', size: '960px', body: `<div class="row" style="justify-content:center;padding:30px"><span class="spinner"></span></div>`, footer: `<button class="btn btn--ghost" data-close2>닫기</button>` });
  m.el.querySelector('[data-close2]').addEventListener('click', m.close);
  try {
    const d = await adminApi.user(id);
    renderMemberModal(m, d);
  } catch (e) {
    handleError(e);
    m.modal.querySelector('.modal-bd').innerHTML = emptyState({ title: '회원 정보를 불러오지 못했습니다', desc: e.message });
  }
}

function renderMemberModal(m, d) {
  const u = d.user; const p = d.profile || {}; const w = d.wallet || {}; const st = d.stats || {};
  const name = p.nickname || u.username;
  S.balanceCache.set(u.id, Number(w.balance || 0));
  const history = d.history || []; const txs = d.transactions || []; const sets = d.settlements || [];
  const tabs = [['요약', 'sum'], [`게임 기록 ${history.length}`, 'hist'], [`원장 ${txs.length}`, 'tx'], [`정산 ${sets.length}`, 'set']];

  m.modal.querySelector('.modal-hd h2').textContent = `${name} · 회원 상세`;
  const bd = m.modal.querySelector('.modal-bd');
  bd.innerHTML = `
    <div class="detail-head">
      <span class="a" style="background:${esc(p.avatar_color || '#6B7280')}">${esc(name.slice(0, 1))}</span>
      <div class="grow">
        <div style="font-size:17px;font-weight:800">${esc(name)}${u.role === 'admin' ? ' <em class="tag-admin">ADMIN</em>' : ''}</div>
        <div class="hint">@${esc(u.username)} · 가입 ${dt(u.created_at)} · 최근 활동 ${w.last_activity_at ? timeAgo(w.last_activity_at) : (u.last_login_at ? timeAgo(u.last_login_at) : '—')}</div>
      </div>
      ${u.status === 'active' ? '<span class="badge badge--green">활성</span>' : '<span class="badge badge--red">정지</span>'}
      ${u.locked_until && new Date(u.locked_until) > new Date() ? '<span class="badge badge--amber">로그인 잠금</span>' : `<span class="badge badge--mute">로그인 실패 ${u.failed_attempts}회</span>`}
    </div>
    <div class="mem-summary">
      <div class="is-balance"><span>현재 잔액</span><b class="gold">${fmt(w.balance)}</b></div>
      <div><span>정산 보류</span><b>${fmt(w.pending_settlement)}</b></div>
      <div><span>누적 지급</span><b>${fmt(w.total_granted)}</b>${Number(w.granted_offset || 0) > 0 ? '<i>초기화됨</i>' : ''}</div>
      <div><span>누적 획득</span><b>${fmt(w.total_won)}</b>${Number(w.won_offset || 0) > 0 ? '<i>초기화됨</i>' : ''}</div>
      <div><span>총 베팅 금액</span><b>${fmt(st.total_bet)}</b></div>
      <div><span>총 당첨 금액</span><b>${fmt(st.total_payout)}</b></div>
      <div><span>플레이 라운드</span><b>${fmt(st.rounds)}</b></div>
      <div><span>현재 롤링</span><b style="font-size:13px">${rollCell(w)}</b></div>
    </div>

    <div class="mem-actions" role="group" aria-label="회원 관리">
      <button class="btn btn--gold" data-grant>${icons.plus} 칩 지급</button>
      <button class="btn btn--ghost" data-revoke>${icons.minus} 칩 회수</button>
      <button class="btn btn--ghost" data-rollreset ${Number(w.rolling_target || 0) > 0 ? '' : 'disabled'}>${icons.refresh} 롤링 면제</button>
      <button class="btn btn--ghost" data-reset-granted>누적 지급 초기화</button>
      <button class="btn btn--ghost" data-reset-won>누적 획득 초기화</button>
      <button class="btn ${u.status === 'active' ? 'btn--danger' : 'btn--green'}" data-status>${u.status === 'active' ? '이용 정지' : '정지 해제'}</button>
    </div>
    <p class="hint mem-note">누적 초기화는 <b>표시되는 누적값만 0부터 다시 쌓는</b> 기능입니다. 잔액·원장·게임 기록은 그대로 보존됩니다.</p>

    <div class="tabs" role="tablist">${tabs.map(([label, key], i) => `<button role="tab" data-tab="${key}" aria-selected="${i === 0}">${label}</button>`).join('')}</div>
    <div class="tab-body" data-tabbody></div>`;

  const footer = m.modal.querySelector('.modal-ft');
  footer.innerHTML = `
    <button class="btn btn--ghost" data-close3>닫기</button>
    ${u.role === 'admin' ? '' : '<button class="btn btn--ghost" data-delhist>기록 전체 삭제</button>'}
    ${u.role === 'admin' ? '' : '<button class="btn btn--ghost" data-delete style="color:#FCA5A5;border-color:rgba(248,113,113,.4)">계정 삭제</button>'}
    <button class="btn btn--ghost" data-refresh>${icons.refresh} 새로고침</button>`;
  footer.querySelector('[data-close3]').addEventListener('click', m.close);
  footer.querySelector('[data-refresh]').addEventListener('click', () => { m.close(); openMember(u.id); });
  footer.querySelector('[data-delhist]')?.addEventListener('click', async () => {
    m.close();
    await deleteHistoryOfUser(u.id, name, u.username);
  });
  footer.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: '참가자 계정 삭제',
      message: `<b>${esc(name)}</b> (@${esc(u.username)}) 계정을 완전히 삭제합니다.`,
      detail: `보유 칩 <b>${fmt(w.balance)}</b> · 게임 기록 <b>${fmt(history.length)}</b>건 · 원장 <b>${fmt(txs.length)}</b>건이 함께 삭제되며 <b>되돌릴 수 없습니다</b>.<br>관리자 계정과 사이트 설정, 다른 회원의 데이터는 유지됩니다.`,
      confirmLabel: '계정 삭제', tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await adminApi.userDelete(u.id);
      const dd = res.deleted || {};
      toast(`@${esc(res.username || u.username)} 계정을 삭제했습니다. (기록 ${fmt(dd.game_history || 0)}건 · 원장 ${fmt(dd.wallet_transactions || 0)}건 정리)`, { type: 'ok', timeout: 4500 });
      m.close();
      loadMembersIfNeeded();
      if (S.route === '#/dashboard') viewDashboard();
    } catch (err) { handleError(err); }
  });

  const body = bd.querySelector('[data-tabbody]');
  const paint = (tab) => {
    bd.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    if (tab === 'sum') {
      body.innerHTML = `<div class="list-simple">
        ${history.slice(0, 5).map((h) => `<div><span class="badge badge--${outcomeKind(h.payout_amount, h.bet_amount) === 'win' ? 'green' : outcomeKind(h.payout_amount, h.bet_amount) === 'lose' ? 'red' : 'amber'}">${esc(h.game_name)}</span>
          <span class="grow">${esc(describeResult(h.slug, h.result_summary))}</span>
          <span class="dim">${fmt(h.net_delta)}</span></div>`).join('') || '<div class="hint">게임 기록 없음</div>'}
        </div>
        <div class="hint" style="margin-top:14px">최근 원장</div>
        <div class="list-simple">${txs.slice(0, 5).map((t) => `<div><span class="grow">${esc(TX_LABEL[t.type] || t.type)}</span><span class="dim">${fmt(t.amount)} → ${fmt(t.balance_after)}</span></div>`).join('') || '<div class="hint">원장 없음</div>'}</div>`;
    } else if (tab === 'hist') {
      body.innerHTML = history.length ? `<table class="tbl"><thead><tr><th>게임</th><th>결과</th><th class="t-right">베팅</th><th class="t-right">지급</th><th class="t-right">순손익</th><th class="t-right">시간</th></tr></thead><tbody>
        ${history.map((h) => `<tr><td>${esc(h.game_name)}</td><td class="muted">${esc(describeResult(h.slug, h.result_summary))}</td>
          <td class="t-right money">${fmt(h.bet_amount)}</td><td class="t-right money">${fmt(h.payout_amount)}</td>
          <td class="t-right money ${h.net_delta > 0 ? 'pos' : h.net_delta < 0 ? 'neg' : ''}">${h.net_delta > 0 ? '+' : ''}${fmt(h.net_delta)}</td>
          <td class="t-right muted">${dt(h.played_at)}</td></tr>`).join('')}</tbody></table>` : emptyState({ title: '게임 기록이 없습니다', icon: 'history' });
    } else if (tab === 'tx') {
      body.innerHTML = txs.length ? `<table class="tbl"><thead><tr><th>유형</th><th class="t-right">변동</th><th class="t-right">잔액</th><th>사유</th><th class="t-right">시간</th></tr></thead><tbody>
        ${txs.map((t) => `<tr><td>${esc(TX_LABEL[t.type] || t.type)}</td>
          <td class="t-right money ${t.amount > 0 ? 'pos' : t.amount < 0 ? 'neg' : ''}">${t.amount > 0 ? '+' : ''}${fmt(t.amount)}</td>
          <td class="t-right money dim">${fmt(t.balance_after)}</td>
          <td class="muted">${esc(t.reason || '—')}</td><td class="t-right muted">${dt(t.created_at)}</td></tr>`).join('')}</tbody></table>` : emptyState({ title: '원장 기록이 없습니다', icon: 'wallet' });
    } else {
      body.innerHTML = sets.length ? `<table class="tbl"><thead><tr><th>신청 번호</th><th class="t-right">수량</th><th>상태</th><th class="t-right">신청일</th></tr></thead><tbody>
        ${sets.map((s) => `<tr><td class="num" style="font-size:12px">${esc(s.request_no)}</td><td class="t-right money">${fmt(s.amount)}</td>
          <td>${statusBadge(s.status)}</td><td class="t-right muted">${dt(s.created_at)}</td></tr>`).join('')}</tbody></table>` : emptyState({ title: '정산 신청이 없습니다', icon: 'chip' });
    }
  };
  bd.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => paint(b.dataset.tab)));
  paint('sum');

  const reload = () => { m.close(); openMember(u.id); loadMembersIfNeeded(); if (S.route === '#/dashboard') viewDashboard(); };

  bd.querySelector('[data-rollreset]')?.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: '롤링 조건 면제',
      message: `<b>${esc(name)}</b> 회원의 남은 롤링 조건을 0으로 초기화합니다.`,
      detail: '면제하면 남은 필요 배팅과 관계없이 바로 정산을 신청할 수 있습니다. 이미 쌓인 배팅 실적도 함께 초기화됩니다.',
      confirmLabel: '면제', tone: 'green',
    });
    if (!ok) return;
    try {
      const res = await adminApi.rollingReset(u.id);
      toast(`롤링 조건을 면제했습니다. (${fmt(res.cleared || 0)} 칩 조건 해제)`, { type: 'ok', timeout: 4000 });
      reload();
    } catch (err) { handleError(err); }
  });
  bd.querySelector('[data-grant]').addEventListener('click', () => { m.close(); openChips(u, d, 'grant'); });
  bd.querySelector('[data-revoke]').addEventListener('click', () => { m.close(); openChips(u, d, 'revoke'); });
  bd.querySelector('[data-status]').addEventListener('click', async () => {
    const next = u.status === 'active' ? 'suspended' : 'active';
    const ok = await confirmModal({
      title: next === 'suspended' ? '이용 정지' : '정지 해제',
      message: `<b>${esc(name)}</b> 회원을 ${next === 'suspended' ? '정지' : '정지 해제'}하시겠습니까?`,
      detail: next === 'suspended' ? '정지된 회원은 로그인과 게임 플레이가 차단됩니다.' : '다시 로그인하고 게임을 플레이할 수 있습니다.',
      confirmLabel: next === 'suspended' ? '정지' : '해제',
      tone: next === 'suspended' ? 'danger' : 'green',
    });
    if (!ok) return;
    try {
      await adminApi.userStatus(u.id, next);
      toast(`${name} 회원을 ${next === 'suspended' ? '정지' : '해제'}했습니다.`, { type: 'ok' });
      reload();
    } catch (e) { handleError(e); }
  });
  const resetTotals = async (kind) => {
    const label = kind === 'granted' ? '누적 지급' : '누적 획득';
    const before = kind === 'granted' ? w.total_granted : w.total_won;
    const ok = await confirmModal({
      title: `${label} 초기화`,
      message: `<b>${esc(name)}</b> 회원의 ${label} 기록을 0부터 다시 쌓습니다.`,
      detail: `현재 ${label} <b>${fmt(before)}</b> → <b>0</b><br>현재 잔액(${fmt(w.balance)})·원장·게임 기록은 <b>그대로 유지</b>되며, 다른 회원에게는 영향이 없습니다.`,
      confirmLabel: '초기화', tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await adminApi.totalsReset(u.id, kind);
      toast(`${label}을 초기화했습니다. (${fmt(before)} → 0 · 잔액 ${fmt(res.balance)} 유지)`, { type: 'ok', timeout: 4200 });
      reload();
    } catch (e) { handleError(e); }
  };
  bd.querySelector('[data-reset-granted]')?.addEventListener('click', () => resetTotals('granted'));
  bd.querySelector('[data-reset-won]')?.addEventListener('click', () => resetTotals('won'));
}

/* ================= 칩 지급/회수 모달 ================= */
function openChips(user, detail, mode) {
  const isGrant = mode === 'grant';
  const w = detail.wallet || {};
  const bal = Number(S.balanceCache.get(user.id) ?? w.balance ?? 0);
  const max = isGrant ? 100000000 : Math.max(0, bal);
  /* 자주 쓰는 금액 — 지급·회수 양쪽에 같은 버튼을 둔다(회수는 잔액 초과분을 비활성) */
  const preset = [1000, 5000, 10000, 50000, 100000, 500000, 1000000];
  const m = openModal({
    title: isGrant ? '가상 칩 지급' : '가상 칩 회수',
    body: `
      <div class="col" style="gap:14px">
        <div class="bp-result" style="padding:13px 15px;display:flex;justify-content:space-between">
          <span class="muted">${esc(user.nickname || user.username)} · 현재 잔액</span><b class="num">${fmt(bal)}</b>
        </div>
        <div class="field">
          <label for="ch-amt">${isGrant ? '지급' : '회수'} 수량</label>
          <input class="input num" id="ch-amt" inputmode="numeric" placeholder="예: 50000" value="${preset[0] || ''}">
          <span class="hint">${isGrant ? '한 번에 최대 100,000,000 칩' : `보유 잔액(${fmt(bal)})까지 회수할 수 있습니다`}</span>
        </div>
        <div class="amount-quick">
          ${preset.map((v) => {
            const over = !isGrant && v > bal;
            return `<button class="btn btn--ghost btn--sm${over ? ' is-off' : ''}" data-amt="${v}"
              ${over ? 'disabled title="보유 잔액보다 큼"' : ''}>${fmt(v)}</button>`;
          }).join('')}
          <button class="btn btn--ghost btn--sm" data-amt-clear title="금액 입력 지우기">${icons.x} 초기화</button>
        </div>
        ${isGrant ? `<div class="field">
          <label for="ch-roll">롤링 %</label>
          <input class="input num" id="ch-roll" inputmode="numeric" value="300">
          <span class="hint">지급액의 이 비율만큼 배팅해야 정산할 수 있습니다. 0%면 롤링 조건 없음.</span>
        </div>` : ''}
        <div class="field">
          <label for="ch-why">사유</label>
          <input class="input" id="ch-why" maxlength="120" placeholder="${isGrant ? '예: 이벤트 보상 지급' : '예: 잘못 지급된 칩 회수'}">
        </div>
        <div class="field-err" data-err></div>
      </div>`,
    footer: `<button class="btn btn--ghost" data-cancel>취소</button>
      <button class="btn ${isGrant ? 'btn--gold' : 'btn--danger'}" data-ok>${isGrant ? '지급 실행' : '회수 실행'}</button>`,
  });
  const input = m.el.querySelector('#ch-amt');
  const reason = m.el.querySelector('#ch-why');
  const rollInput = m.el.querySelector('#ch-roll');
  const err = m.el.querySelector('[data-err]');
  const rollPct = () => {
    if (!isGrant) return 0;
    const raw = String(rollInput?.value ?? '').trim();
    if (raw === '') return 300;
    return Number(raw.replace(/[^\d]/g, ''));
  };
  m.el.querySelectorAll('[data-amt]').forEach((b) => b.addEventListener('click', () => {
    if (b.disabled) return;
    input.value = b.dataset.amt;
    input.focus();
  }));
  m.el.querySelector('[data-amt-clear]')?.addEventListener('click', () => { input.value = ''; err.textContent = ''; input.focus(); });
  m.el.querySelector('[data-cancel]').addEventListener('click', m.close);
  let submitting = false;
  m.el.querySelector('[data-ok]').addEventListener('click', async (ev) => {
    if (submitting) return;
    const amount = Number(String(input.value).replace(/[^\d]/g, ''));
    if (!amount) { err.textContent = '수량을 입력해 주세요.'; return; }
    if (isGrant && amount > max) { err.textContent = '1회 지급 한도를 넘었습니다.'; return; }
    if (!isGrant && amount > bal) { err.textContent = '회수할 잔액이 부족합니다.'; return; }
    const pct = rollPct();
    if (isGrant && (!Number.isFinite(pct) || pct < 0 || pct > 1000)) {
      err.textContent = '롤링 %는 0~1000 사이로 입력해 주세요.'; return;
    }
    const ok = await confirmModal({
      title: isGrant ? '칩 지급 확인' : '칩 회수 확인',
      message: `<b>${esc(user.nickname || user.username)}</b> 회원의 칩을 <b>${fmt(amount)}</b> ${isGrant ? '지급' : '회수'}합니다.`,
      detail: `<div class="row-between"><span class="muted">회원 아이디</span><b class="num">@${esc(user.username)}</b></div>
        <div class="row-between" style="margin-top:6px"><span class="muted">${isGrant ? '지급' : '회수'} 금액</span><b class="num gold">${fmt(amount)}</b></div>
        <div class="row-between" style="margin-top:6px"><span class="muted">현재 잔액</span><b class="num">${fmt(bal)}</b></div>
        <div class="row-between" style="margin-top:6px"><span class="muted">처리 후 잔액</span><b class="num gold">${fmt(isGrant ? bal + amount : bal - amount)}</b></div>
        ${isGrant ? `<div class="row-between" style="margin-top:6px"><span class="muted">롤링 ${pct}% · 필요 배팅</span><b class="num">${fmt(Math.floor(amount * pct / 100))}</b></div>` : ''}
        ${reason.value ? `<div class="hint" style="margin-top:8px">사유: ${esc(reason.value)}</div>` : ''}`,
      confirmLabel: isGrant ? '지급' : '회수',
      tone: isGrant ? 'gold' : 'danger',
    });
    if (!ok) return;
    submitting = true;
    const btn = ev.currentTarget || m.el.querySelector('[data-ok]');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 처리 중';
    try {
      const res = await adminApi.chips({
        user_id: user.id,
        amount: isGrant ? amount : -amount,
        reason: reason.value.trim(),
        idempotency_key: randKey('adm-chip'),
        ...(isGrant ? { rolling_pct: pct } : {}),
      });
      S.balanceCache.set(user.id, Number(res.balance));
      m.close();
      const rollNote = isGrant && res.rolling_required > 0 ? ` · 롤링 ${pct}% (필요 배팅 ${fmt(res.rolling_required)})` : '';
      toast(`${fmt(Math.abs(res.amount))} 칩을 ${isGrant ? '지급' : '회수'}했습니다. 잔액 ${fmt(res.balance)}${rollNote}${res.duplicate ? ' (중복 요청 무시)' : ''}`, { type: 'ok', timeout: 5200 });
      if (S.route === '#/members' || S.route === '#/chips') loadMembersIfNeeded();
      if (S.route === '#/dashboard') viewDashboard();
    } catch (e) {
      submitting = false;
      err.textContent = e.message;
      btn.disabled = false; btn.textContent = isGrant ? '지급 실행' : '회수 실행';
      if (e instanceof AdminApiError && e.isAuth) onAuthLost();
    }
  });
}

function loadMembersIfNeeded() {
  if (S.route === '#/members') loadMembers();
  else if (S.route === '#/chips') loadChips();
}

/* ================= 정산 ================= */
async function viewSettlements() {
  view().innerHTML = `
    <div class="toolbar">
      <div class="segmented" data-filters>
        ${[['', '전체'], ['pending', '대기'], ['approved', '승인'], ['completed', '완료'], ['rejected', '거절']].map(([k, l]) => `<button data-status="${k}" aria-pressed="${S.settleStatus === k}">${l}</button>`).join('')}
      </div>
      <span class="spacer"></span>
      <div class="row" data-sums style="gap:16px"></div>
    </div>
    <div class="tbl-wrap" data-table>${loading(5)}</div>
    <div class="pager" data-pager hidden></div>`;

  view().querySelectorAll('[data-filters] [data-status]').forEach((b) => b.addEventListener('click', () => {
    S.settleStatus = b.dataset.status;
    view().querySelectorAll('[data-filters] [data-status]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    loadSettlements(1);
  }));
  loadSettlements(1);
}

let settlePage = 1;
async function loadSettlements(page = settlePage) {
  settlePage = page;
  const host = view().querySelector('[data-table]');
  const pager = view().querySelector('[data-pager]');
  const sums = view().querySelector('[data-sums]');
  host.innerHTML = loading(5);
  try {
    const res = await adminApi.settlements(S.settleStatus, page, 30);
    const rows = res.rows || [];
    if (sums) sums.innerHTML = `<span class="pill">대기 합계 <b class="num gold">${fmt(res.sums?.pending)}</b></span><span class="pill">승인 합계 <b class="num">${fmt(res.sums?.approved)}</b></span>`;

    host.innerHTML = rows.length ? `<div class="table-wrap"><table class="tbl tbl--cards">
      <thead><tr><th>신청 번호</th><th>회원</th><th class="t-right">수량</th><th class="t-right">현재 잔액</th><th>상태</th><th>신청 시간</th><th class="t-right">처리</th></tr></thead>
      <tbody>${rows.map((r) => `<tr data-req="${esc(r.id)}">
        <td data-label="신청 번호"><b class="num" style="font-size:12px">${esc(r.request_no)}</b><div class="hint">${r.processed_at ? `처리 ${dt(r.processed_at)}` : '미처리'}${r.admin_note ? ` · ${esc(r.admin_note)}` : ''}</div></td>
        <td data-label="회원"><div class="who"><span class="a" style="background:#6B7280">${esc((r.nickname || r.username || '?').slice(0, 1))}</span><div><b>${esc(r.nickname || '—')}</b><span>@${esc(r.username)}</span></div></div></td>
        <td data-label="수량" class="t-right money gold">${fmt(r.amount)}</td>
        <td data-label="현재 잔액" class="t-right money dim" data-bal="${esc(r.user_id)}">…</td>
        <td data-label="상태">${statusBadge(r.status)}</td>
        <td data-label="신청 시간" class="muted">${dt(r.created_at)}</td>
        <td data-label="처리" class="t-right"><div class="row" style="justify-content:flex-end;gap:6px">
          ${r.status === 'pending' ? `<button class="btn btn--sm btn--green" data-act="approve">승인</button><button class="btn btn--sm btn--danger" data-act="reject">거절</button>` : ''}
          ${r.status === 'approved' ? `<button class="btn btn--sm btn--gold" data-act="complete">완료</button><button class="btn btn--sm btn--danger" data-act="reject">거절</button>` : ''}
          ${r.status === 'completed' || r.status === 'rejected' ? '<span class="hint">처리 완료</span>' : ''}
        </div></td>
      </tr>`).join('')}</tbody></table></div>`
      : emptyState({ title: '해당 상태의 정산 신청이 없습니다', desc: '참가자가 정산을 신청하면 이곳에서 처리할 수 있습니다.', icon: 'chip' });

    pager.hidden = res.total <= 30;
    pager.innerHTML = `<span>${page} 페이지 · 총 ${fmt(res.total)}건</span>
      <div class="btns"><button class="btn btn--sm btn--ghost" data-prev ${page <= 1 ? 'disabled' : ''}>이전</button>
      <button class="btn btn--sm btn--ghost" data-next ${page * 30 >= res.total ? 'disabled' : ''}>다음</button></div>`;
    pager.querySelector('[data-prev]')?.addEventListener('click', () => loadSettlements(page - 1));
    pager.querySelector('[data-next]')?.addEventListener('click', () => loadSettlements(page + 1));

    // 현재 잔액: 회원 상세에서 지연 조회(캐시)
    const ids = [...new Set(rows.map((r) => r.user_id))];
    ids.forEach(async (uid) => {
      let bal = S.balanceCache.get(uid);
      if (bal === undefined) {
        try { const d = await adminApi.user(uid); bal = Number(d.wallet?.balance ?? 0); S.balanceCache.set(uid, bal); } catch { bal = null; }
      }
      host.querySelectorAll(`[data-bal="${uid}"]`).forEach((el) => { el.textContent = bal === null ? '—' : fmt(bal); });
    });

    host.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-req]');
      const row = rows.find((r) => r.id === tr.dataset.req);
      processSettlement(row, b.dataset.act);
    }));
  } catch (e) {
    host.innerHTML = emptyState({ title: '정산 목록을 불러오지 못했습니다', desc: e.message, icon: 'chip' });
  }
}

async function processSettlement(row, action) {
  const label = { approve: '승인', reject: '거절', complete: '완료' }[action];
  const desc = {
    approve: '신청을 승인 상태로 바꿉니다. 칩은 계속 보류로 유지됩니다.',
    reject: '신청을 거절하고 보류 칩을 참가자 잔액으로 복구합니다.',
    complete: '정산을 완료 처리합니다. 보류 칩이 정산 완료로 정리됩니다.',
  }[action];
  const m = openModal({
    title: `정산 신청 ${label}`,
    body: `<div class="col" style="gap:12px">
      <div class="bp-result" style="display:flex;justify-content:space-between"><span class="muted">신청 번호</span><b class="num" style="font-size:12px">${esc(row.request_no)}</b></div>
      <div class="bp-result" style="display:flex;justify-content:space-between"><span class="muted">회원</span><b>${esc(row.nickname || row.username)} <span class="dim">@${esc(row.username)}</span></b></div>
      <div class="bp-result" style="display:flex;justify-content:space-between"><span class="muted">수량</span><b class="num gold">${fmt(row.amount)}</b></div>
      <p class="hint">${desc}</p>
      <div class="field"><label for="pn">처리 메모 (선택)</label><input class="input" id="pn" maxlength="200" placeholder="예: 계좌 확인 완료"></div>
    </div>`,
    footer: `<button class="btn btn--ghost" data-cancel>취소</button>
      <button class="btn ${action === 'reject' ? 'btn--danger' : 'btn--gold'}" data-ok>${label} 처리</button>`,
  });
  m.el.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.el.querySelector('[data-ok]').addEventListener('click', async () => {
    const btn = m.el.querySelector('[data-ok]');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 처리 중';
    try {
      const res = await adminApi.processSettlement(row.id, action, m.el.querySelector('#pn').value.trim());
      m.close();
      toast(`${row.request_no} 신청을 ${label}했습니다.${action === 'reject' ? ` 잔액 ${fmt(res.balance)}으로 복구` : ''}`, { type: 'ok', timeout: 5200 });
      S.balanceCache.delete(row.user_id);
      loadSettlements(settlePage);
      refreshPending();
    } catch (e) {
      const msg = e instanceof AdminApiError && e.code === 'invalid_transition'
        ? '이미 처리된 신청입니다. 목록을 새로고침합니다.' : e.message;
      toast(msg, { type: 'err' });
      if (e instanceof AdminApiError && e.isAuth) onAuthLost();
      btn.disabled = false; btn.textContent = `${label} 처리`;
      if (e instanceof AdminApiError && e.code === 'invalid_transition') { m.close(); loadSettlements(settlePage); }
    }
  });
}

/* ================= 전체 게임 기록 ================= */
async function viewHistory() {
  view().innerHTML = `
    <div class="toolbar">
      <div class="searchbox">${icons.search}<input class="input" data-q placeholder="회원 아이디 / 닉네임" value="${esc(S.histQuery)}"></div>
      <select class="select" data-game style="width:170px"><option value="">전체 게임</option>
        ${S.games.map((g) => `<option value="${esc(g.slug)}" ${S.histGame === g.slug ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
      </select>
      <button class="btn btn--gold" data-search>조회</button>
      <span class="spacer"></span>
      <span class="hint" data-sums></span>
    </div>
    <div class="toolbar toolbar--sub">
      <label class="check"><input type="checkbox" data-check-all aria-label="이 페이지 전체 선택"><span>이 페이지 전체 선택</span></label>
      <button class="btn btn--sm btn--ghost" data-del-sel disabled>선택 삭제</button>
      <span class="spacer"></span>
      <button class="btn btn--sm btn--danger" data-del-all>전체 기록 삭제</button>
    </div>
    <div class="tbl-wrap" data-table>${loading(6)}</div>
    <div class="pager" data-pager hidden></div>`;

  S.histSel = new Set();
  view().querySelector('[data-q]').addEventListener('input', (e) => { S.histQuery = e.target.value; });
  view().querySelector('[data-game]').addEventListener('change', (e) => { S.histGame = e.target.value; });
  view().querySelector('[data-search]').addEventListener('click', () => loadHistory(1));
  view().querySelector('[data-q]').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadHistory(1); });
  view().querySelector('[data-del-sel]').addEventListener('click', () => deleteSelectedHistory());
  view().querySelector('[data-del-all]').addEventListener('click', () => deleteAllHistory());
  loadHistory(1);
}

function updateHistSel() {
  const btn = view().querySelector('[data-del-sel]');
  if (!btn) return;
  const n = S.histSel?.size || 0;
  btn.disabled = n === 0;
  btn.textContent = n ? `선택 ${fmt(n)}건 삭제` : '선택 삭제';
}

async function deleteSelectedHistory() {
  const ids = [...(S.histSel || [])];
  if (!ids.length) { toast('삭제할 기록을 선택해 주세요.', { type: 'err' }); return; }
  const ok = await confirmModal({
    title: '게임 기록 삭제',
    message: `선택한 게임 기록 <b>${fmt(ids.length)}건</b>을 삭제하시겠습니까?`,
    detail: '데이터베이스에서 실제로 삭제됩니다(화면 숨김 아님). 연결된 세션 행이 함께 정리되고 목록이 새로고침됩니다. 참가자의 칩 잔액과 원장(입출금 기록)은 바뀌지 않습니다.',
    confirmLabel: '삭제', tone: 'danger',
  });
  if (!ok) return;
  try {
    const res = await adminApi.historyDelete({ ids });
    S.histSel.clear();
    toast(`게임 기록 ${fmt(res.deleted_history || 0)}건 · 세션 ${fmt(res.deleted_sessions || 0)}건을 삭제했습니다.`, { type: 'ok', timeout: 4200 });
    loadHistory(S.histPage || 1);
  } catch (e) {
    handleError(e);
    loadHistory(S.histPage || 1);
  }
}

async function deleteHistoryOfUser(userId, name, username) {
  const ok = await confirmModal({
    title: '참가자 게임 기록 전체 삭제',
    message: `<b>${esc(name)}</b> (@${esc(username)}) 님의 게임 기록을 <b>모두</b> 삭제하시겠습니까?`,
    detail: '그 참가자의 기록·세션만 지우며 다른 참가자의 기록과 잔액, 원장에는 영향이 없습니다. 데이터베이스에서 실제로 삭제되며 <b>되돌릴 수 없습니다.</b>',
    confirmLabel: '기록 전체 삭제', tone: 'danger',
  });
  if (!ok) return;
  try {
    const res = await adminApi.historyDelete({ user_id: userId });
    toast(`@${esc(username)} 게임 기록 ${fmt(res.deleted_history || 0)}건을 삭제했습니다.`, { type: 'ok', timeout: 4200 });
    if (S.route === '#/history') loadHistory(S.histPage || 1);
  } catch (e) { handleError(e); }
}

async function deleteAllHistory() {
  const ok = await confirmModal({
    title: '전체 게임 기록 삭제',
    message: '모든 참가자의 게임 기록을 <b>전부</b> 삭제하시겠습니까?',
    detail: '참가자 계정·칩 잔액·관리자 계정·사이트 설정은 그대로 유지됩니다. 게임 기록과 연결 세션이 데이터베이스에서 삭제되며 <b>되돌릴 수 없습니다.</b>',
    confirmLabel: '전체 삭제', tone: 'danger',
  });
  if (!ok) return;
  try {
    const res = await adminApi.historyDelete({ all: true });
    toast(`전체 게임 기록 ${fmt(res.deleted_history || 0)}건 · 세션 ${fmt(res.deleted_sessions || 0)}건을 삭제했습니다.`, { type: 'ok', timeout: 4200 });
    S.histSel.clear();
    loadHistory(1);
  } catch (e) { handleError(e); }
}

async function loadHistory(page) {
  const host = view().querySelector('[data-table]');
  const pager = view().querySelector('[data-pager]');
  S.histPage = page;
  host.innerHTML = loading(6);
  try {
    const res = await adminApi.history(S.histQuery, S.histGame, page, 50);
    const rows = res.rows || [];
    // 페이지가 비었으면(마지막 페이지에서 전부 삭제) 이전 페이지로
    if (!rows.length && page > 1 && !res.total) { return loadHistory(1); }
    if (!rows.length && page > 1) return loadHistory(page - 1);
    view().querySelector('[data-sums]').innerHTML = `총 ${fmt(res.total)}건 · 베팅 ${fmt(res.sums?.bet)} · 지급 ${fmt(res.sums?.payout)}`;
    host.innerHTML = rows.length ? `<div class="table-wrap"><table class="tbl tbl--cards">
      <thead><tr><th style="width:28px"><input type="checkbox" data-check-all aria-label="전체 선택"></th><th>시간</th><th>회원</th><th>게임</th><th>결과</th><th class="t-right">베팅</th><th class="t-right">지급</th><th class="t-right">순손익</th><th class="t-right">잔액</th><th class="t-right">삭제</th></tr></thead>
      <tbody>${rows.map((h) => `<tr class="clickable" data-hist-row="${esc(h.id)}" title="기록 상세 보기">
        <td><input type="checkbox" data-check="${esc(h.id)}" aria-label="선택"></td>
        <td data-label="시간" class="muted nowrap">${dt(h.played_at)}</td>
        <td data-label="회원"><div class="who"><div><b>${esc(h.nickname || '—')}</b><span>@${esc(h.username)}</span></div></div></td>
        <td data-label="게임"><b style="font-size:12.5px">${esc(h.game_name)}</b></td>
        <td data-label="결과" class="muted">${esc(describeResult(h.slug, h.result_summary))}</td>
        <td data-label="베팅" class="t-right money">${fmt(h.bet_amount)}</td>
        <td data-label="지급" class="t-right money">${fmt(h.payout_amount)}</td>
        <td data-label="순손익" class="t-right money ${h.net_delta > 0 ? 'pos' : h.net_delta < 0 ? 'neg' : ''}">${h.net_delta > 0 ? '+' : ''}${fmt(h.net_delta)}</td>
        <td data-label="잔액" class="t-right money dim">${fmt(h.balance_after)}</td>
        <td data-label="삭제" class="t-right nowrap">
          <button class="btn btn--sm btn--ghost" data-del-one="${esc(h.id)}" title="이 기록 삭제">삭제</button>
          <button class="btn btn--sm btn--ghost" data-del-user="${esc(h.user_id)}" data-name="${esc(h.nickname || '')}" data-uname="${esc(h.username)}" title="이 참가자의 기록 전체 삭제">회원 전체</button>
        </td>
      </tr>`).join('')}</tbody></table></div>`
      : emptyState({ title: '게임 기록이 없습니다', desc: '조건을 바꿔 다시 조회해 보세요.', icon: 'history' });

    const all = host.querySelector('[data-check-all]');
    all?.addEventListener('change', () => {
      host.querySelectorAll('[data-check]').forEach((cb) => {
        cb.checked = all.checked;
        if (all.checked) S.histSel.add(cb.dataset.check); else S.histSel.delete(cb.dataset.check);
      });
      updateHistSel();
    });
    host.querySelectorAll('[data-check]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) S.histSel.add(cb.dataset.check); else S.histSel.delete(cb.dataset.check);
      updateHistSel();
    }));
    host.querySelectorAll('[data-del-one]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: '게임 기록 삭제', message: '이 게임 기록 1건을 삭제하시겠습니까?',
        detail: '데이터베이스에서 실제로 삭제되고 연결된 세션이 함께 정리됩니다. 칩 잔액과 원장은 바뀌지 않습니다.', confirmLabel: '삭제', tone: 'danger',
      });
      if (!ok) return;
      try {
        const res = await adminApi.historyDelete({ ids: [b.dataset.delOne] });
        toast(`게임 기록 ${fmt(res.deleted_history || 0)}건을 삭제했습니다.`, { type: 'ok', timeout: 4000 });
        S.histSel.delete(b.dataset.delOne);
        loadHistory(S.histPage || 1);
      } catch (e) { handleError(e); loadHistory(S.histPage || 1); }
    }));
    host.querySelectorAll('[data-del-user]').forEach((b) => b.addEventListener('click', () =>
      deleteHistoryOfUser(b.dataset.delUser, b.dataset.name || b.dataset.uname, b.dataset.uname)));
    host.querySelectorAll('[data-hist-row]').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.closest('input, button, a')) return;
      const rec = rows.find((r) => r.id === tr.dataset.histRow);
      if (rec) openHistoryModal(rec);
    }));

    updateHistSel();
    pager.hidden = res.total <= 50;
    pager.innerHTML = `<span>${page} 페이지 · 총 ${fmt(res.total)}건</span>
      <div class="btns"><button class="btn btn--sm btn--ghost" data-prev ${page <= 1 ? 'disabled' : ''}>이전</button>
      <button class="btn btn--sm btn--ghost" data-next ${page * 50 >= res.total ? 'disabled' : ''}>다음</button></div>`;
    pager.querySelector('[data-prev]')?.addEventListener('click', () => loadHistory(page - 1));
    pager.querySelector('[data-next]')?.addEventListener('click', () => loadHistory(page + 1));
  } catch (e) {
    host.innerHTML = emptyState({ title: '기록을 불러오지 못했습니다', desc: e.message, icon: 'history' });
  }
}

/* 게임 기록 상세 — 참가자 사이트와 같은 렌더러(history-detail.js)를 쓴다 */
function openHistoryModal(rec) {
  const m = openModal({
    title: '게임 기록 상세',
    size: '760px',
    body: historyDetailHTML(rec, { admin: true }),
    footer: '<button class="btn btn--ghost" data-close-hd>닫기</button>',
  });
  bindHistoryDetail(m.modal);
  m.el.querySelector('[data-close-hd]')?.addEventListener('click', m.close);
}

/* ================= 관리자 활동 기록 ================= */
async function viewLogs() {
  view().innerHTML = `
    <div class="toolbar">
      <select class="select" data-type style="width:190px"><option value="">전체 활동</option></select>
      <div class="searchbox">${icons.search}<input class="input" data-q placeholder="관리자 · 대상 · 내용 검색" value="${esc(S.logQuery)}"></div>
      <button class="btn btn--gold" data-search>검색</button>
      <span class="spacer"></span>
      <span class="hint" data-total></span>
    </div>
    <div class="toolbar toolbar--sub">
      <label class="check"><input type="checkbox" data-check-all aria-label="이 페이지 전체 선택"><span>이 페이지 전체 선택</span></label>
      <button class="btn btn--sm btn--ghost" data-del-sel disabled>선택 삭제</button>
      <span class="spacer"></span>
      <button class="btn btn--sm btn--danger" data-del-all>전체 기록 삭제</button>
    </div>
    <div class="tbl-wrap" data-table>${loading(6)}</div>
    <div class="pager" data-pager hidden></div>`;

  const sel = view().querySelector('[data-type]');
  LOG_TYPES.forEach((t) => {
    const o = document.createElement('option');
    o.value = t; o.textContent = (ACTION[t] || [t])[0];
    sel.appendChild(o);
  });
  sel.value = S.logType;
  sel.addEventListener('change', () => { S.logType = sel.value; loadLogs(1); });
  const q = view().querySelector('[data-q]');
  q.addEventListener('input', (e) => { S.logQuery = e.target.value; });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadLogs(1); });
  view().querySelector('[data-search]').addEventListener('click', () => loadLogs(1));
  view().querySelector('[data-del-sel]').addEventListener('click', () => deleteSelectedLogs());
  view().querySelector('[data-del-all]').addEventListener('click', () => deleteAllLogs());
  S.logSel = new Set();
  loadLogs(S.logPage || 1);
}

function updateLogSel() {
  const btn = view().querySelector('[data-del-sel]');
  if (!btn) return;
  const n = S.logSel?.size || 0;
  btn.disabled = n === 0;
  btn.textContent = n ? `선택 ${fmt(n)}건 삭제` : '선택 삭제';
}

async function deleteSelectedLogs() {
  const ids = [...(S.logSel || [])];
  if (!ids.length) { toast('삭제할 활동 기록을 선택해 주세요.', { type: 'err' }); return; }
  const ok = await confirmModal({
    title: '활동 기록 삭제',
    message: `선택한 활동 기록 <b>${fmt(ids.length)}건</b>을 삭제하시겠습니까?`,
    detail: '데이터베이스에서 실제로 삭제됩니다. 삭제한 활동 기록은 복구할 수 없습니다.',
    confirmLabel: '삭제', tone: 'danger',
  });
  if (!ok) return;
  try {
    const res = await adminApi.logsDelete({ ids });
    S.logSel.clear();
    toast(`활동 기록 ${fmt(res.deleted || 0)}건을 삭제했습니다.`, { type: 'ok', timeout: 4000 });
    loadLogs(S.logPage || 1);
  } catch (e) { handleError(e); loadLogs(S.logPage || 1); }
}

async function deleteAllLogs() {
  const ok = await confirmModal({
    title: '활동 기록 전체 삭제',
    message: '관리자 활동 기록을 <b>모두</b> 삭제하시겠습니까?',
    detail: '회원·칩·정산·게임 데이터는 그대로이며 활동 기록만 삭제됩니다.<br>삭제 사실 1건은 감사 기록으로 남습니다. <b>되돌릴 수 없습니다.</b>',
    confirmLabel: '전체 삭제', tone: 'danger',
  });
  if (!ok) return;
  try {
    const res = await adminApi.logsDelete({ all: true });
    S.logSel.clear();
    toast(`활동 기록 ${fmt(res.deleted || 0)}건을 삭제했습니다. (삭제 사실 1건은 감사 기록으로 남습니다)`, { type: 'ok', timeout: 4800 });
    S.logPage = 1;
    loadLogs(1);
  } catch (e) { handleError(e); loadLogs(S.logPage || 1); }
}

async function loadLogs(page = 1) {
  const host = view().querySelector('[data-table]');
  const pager = view().querySelector('[data-pager]');
  S.logPage = page;
  host.innerHTML = loading(6);
  try {
    const res = await adminApi.logs(page, 50, S.logType, S.logQuery);
    const rows = res.rows || [];
    if (!rows.length && page > 1) return loadLogs(page - 1);
    const total = view().querySelector('[data-total]');
    if (total) total.textContent = `총 ${fmt(res.total)}건`;
    host.innerHTML = rows.length ? `<div class="table-wrap"><table class="tbl tbl--cards">
      <thead><tr><th style="width:28px"><input type="checkbox" data-check-all aria-label="전체 선택"></th><th>시간</th><th>관리자</th><th>활동</th><th>대상</th><th>상세</th><th class="t-right">삭제</th></tr></thead>
      <tbody>${rows.map((l) => {
        const [label, tone] = ACTION[l.action_type] || [l.action_type, ''];
        return `<tr>
          <td><input type="checkbox" data-check="${esc(l.id)}" aria-label="선택"></td>
          <td data-label="시간" class="muted nowrap">${dt(l.created_at)}</td>
          <td data-label="관리자">${esc(l.admin_username || '—')}</td>
          <td data-label="활동"><span class="badge badge--${tone}">${esc(label)}</span></td>
          <td data-label="대상">${esc(l.target_username || '—')}</td>
          <td data-label="상세" class="muted detail-cell">${esc(detailText(l.detail))}</td>
          <td data-label="삭제" class="t-right"><button class="btn btn--sm btn--ghost" data-del-one="${esc(l.id)}">삭제</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>`
      : emptyState({ title: '활동 기록이 없습니다', desc: '관리자가 로그인하면 로그인 기록부터 이곳에 쌓입니다.', icon: 'doc' });

    const all = host.querySelector('[data-check-all]');
    all?.addEventListener('change', () => {
      host.querySelectorAll('[data-check]').forEach((cb) => {
        cb.checked = all.checked;
        if (all.checked) S.logSel.add(cb.dataset.check); else S.logSel.delete(cb.dataset.check);
      });
      updateLogSel();
    });
    host.querySelectorAll('[data-check]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) S.logSel.add(cb.dataset.check); else S.logSel.delete(cb.dataset.check);
      updateLogSel();
    }));
    host.querySelectorAll('[data-del-one]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: '활동 기록 삭제', message: '이 활동 기록 1건을 삭제하시겠습니까?',
        detail: '데이터베이스에서 실제로 삭제되며 복구할 수 없습니다.', confirmLabel: '삭제', tone: 'danger',
      });
      if (!ok) return;
      try {
        const res = await adminApi.logsDelete({ ids: [b.dataset.delOne] });
        toast(`활동 기록 ${fmt(res.deleted || 0)}건을 삭제했습니다.`, { type: 'ok', timeout: 4000 });
        S.logSel.delete(b.dataset.delOne);
        loadLogs(S.logPage || 1);
      } catch (e) { handleError(e); loadLogs(S.logPage || 1); }
    }));

    updateLogSel();
    pager.hidden = res.total <= 50;
    pager.innerHTML = `<span>${page} 페이지 · 총 ${fmt(res.total)}건</span>
      <div class="btns"><button class="btn btn--sm btn--ghost" data-prev ${page <= 1 ? 'disabled' : ''}>이전</button>
      <button class="btn btn--sm btn--ghost" data-next ${page * 50 >= res.total ? 'disabled' : ''}>다음</button></div>`;
    pager.querySelector('[data-prev]')?.addEventListener('click', () => loadLogs(page - 1));
    pager.querySelector('[data-next]')?.addEventListener('click', () => loadLogs(page + 1));
  } catch (e) {
    host.innerHTML = emptyState({ title: '로그를 불러오지 못했습니다', desc: e.message, icon: 'doc' });
  }
}

function detailText(d) {
  if (!d || typeof d !== 'object') return '—';
  const map = { amount: '금액', balance_after: '처리 후 잔액', reason: '사유', status: '상태', previous_status: '이전 상태', previous: '이전', note: '메모', key: '설정', value: '값', title: '제목', slug: '게임', is_active: '활성', min_bet: '최소', max_bet: '최대', role: '권한', request_no: '신청번호', deleted_history: '기록 삭제', deleted_sessions: '세션 삭제', ids: '선택', user_id: '회원', username: '회원', deleted: '삭제', ua: '접속 환경', cleared: '면제' };
  return Object.entries(d).map(([k, v]) => `${map[k] || k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ');
}

/* ================= 게임 설정 ================= */
async function viewGames() {
  view().innerHTML = loading(6);
  const res = await adminApi.games();
  S.games = res.games || [];
  view().innerHTML = `
    <div class="toolbar">
      <span class="hint">총 ${S.games.length}개 · 활성 ${S.games.filter((g) => g.is_active).length}개 · 중지 ${S.games.filter((g) => !g.is_active).length}개</span>
      <span class="spacer"></span>
      <span class="hint">${icons.info} 최소·최대를 저장하면 <b>참가자 로비 카드와 게임 입장 한도</b>에 그대로 적용되고, 서버가 같은 금액으로 막습니다.</span>
    </div>
    <div class="tbl-wrap"><div class="table-wrap"><table class="tbl tbl--cards">
      <thead><tr><th>게임</th><th>상태</th><th class="t-right">최소 베팅</th><th class="t-right">최대 베팅</th><th class="t-right">누적 라운드</th><th class="t-right">누적 베팅</th><th class="t-right">저장</th></tr></thead>
      <tbody>${S.games.map((g) => `<tr data-game="${esc(g.id)}">
        <td data-label="게임"><div class="who"><span class="a" style="background:${esc(g.accent_color)};color:#0B0C10">${esc(g.name.slice(0, 1))}</span>
          <div><b>${esc(g.name)}</b><span>${esc(g.slug)} · ${esc(g.category)}</span></div></div></td>
        <td data-label="상태"><label class="switch"><input type="checkbox" data-active ${g.is_active ? 'checked' : ''}><span class="track"></span><span class="hint" data-active-label>${g.is_active ? '활성' : '중지'}</span></label></td>
        <td data-label="최소 베팅" class="t-right"><input class="input num" data-min value="${g.min_bet}" style="width:120px;min-height:36px;padding:0 10px;text-align:right"></td>
        <td data-label="최대 베팅" class="t-right"><input class="input num" data-max value="${g.max_bet}" style="width:140px;min-height:36px;padding:0 10px;text-align:right"></td>
        <td data-label="누적 라운드" class="t-right money dim">${fmt(g.rounds_total)}</td>
        <td data-label="누적 베팅" class="t-right money dim">${fmt(g.wagered_total)}</td>
        <td data-label="저장" class="t-right"><button class="btn btn--sm btn--gold" data-save>저장</button></td>
      </tr>`).join('')}</tbody></table></div></div>`;

  view().querySelectorAll('[data-game]').forEach((tr) => {
    const id = tr.dataset.game;
    const active = tr.querySelector('[data-active]');
    const label = tr.querySelector('[data-active-label]');
    active.addEventListener('change', () => { label.textContent = active.checked ? '활성' : '중지'; });
    tr.querySelector('[data-save]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const minBet = Number(String(tr.querySelector('[data-min]').value).replace(/[^\d]/g, ''));
      const maxBet = Number(String(tr.querySelector('[data-max]').value).replace(/[^\d]/g, ''));
      if (!minBet || !maxBet || maxBet < minBet) { toast('최대 베팅은 최소 베팅보다 커야 합니다.', { type: 'err' }); return; }
      btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
      try {
        await adminApi.gameUpdate({ id, is_active: active.checked, min_bet: minBet, max_bet: maxBet });
        toast(`게임 설정을 저장했습니다. 최소 ${fmt(minBet)} · 최대 ${fmt(maxBet)} — 참가자 로비·게임 한도에 반영됩니다.`, { type: 'ok', timeout: 4200 });
        S.games = (await adminApi.games()).games || [];
      } catch (err) { handleError(err); }
      finally { btn.disabled = false; btn.textContent = '저장'; }
    });
  });
}

/* ================= 공지사항 ================= */
async function viewNotices() {
  view().innerHTML = `
    <div class="toolbar">
      <span class="hint">참가자 사이트 로비와 공지 화면에 노출됩니다.</span>
      <span class="spacer"></span>
      <button class="btn btn--gold" data-new>${icons.plus} 새 공지 작성</button>
    </div>
    <div class="tbl-wrap" data-list>${loading(4)}</div>`;
  view().querySelector('[data-new]').addEventListener('click', () => noticeModal(null));
  loadNotices();
}

async function loadNotices() {
  const host = view().querySelector('[data-list]');
  try {
    const { announcements } = await adminApi.announcements();
    const list = announcements || [];
    host.innerHTML = list.length ? list.map((a) => `<div class="notice-admin">
      <div class="body">
        <b>${a.is_pinned ? '<span class="badge badge--gold">고정</span>' : ''}${a.is_active ? '' : '<span class="badge badge--mute">비노출</span>'}${esc(a.title)}</b>
        <p>${esc(a.content)}</p>
        <div class="meta">${dt(a.created_at)} · ${esc(a.created_by_username || '—')}${a.updated_at !== a.created_at ? ` · 수정 ${dt(a.updated_at)}` : ''}</div>
      </div>
      <div class="acts">
        <button class="btn btn--sm btn--ghost" data-edit="${esc(a.id)}">수정</button>
        <button class="btn btn--sm btn--danger" data-del="${esc(a.id)}">삭제</button>
      </div>
    </div>`).join('') : emptyState({ title: '등록된 공지가 없습니다', desc: '새 공지를 작성하면 참가자 사이트에 표시됩니다.', icon: 'bell' });

    host.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => noticeModal(list.find((x) => x.id === b.dataset.edit))));
    host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const target = list.find((x) => x.id === b.dataset.del);
      const ok = await confirmModal({ title: '공지 삭제', message: `<b>${esc(target.title)}</b> 공지를 삭제할까요?`, detail: '삭제한 공지는 복구할 수 없습니다.', confirmLabel: '삭제', tone: 'danger' });
      if (!ok) return;
      try { await adminApi.announcementDelete(target.id); toast('공지를 삭제했습니다.', { type: 'ok' }); loadNotices(); }
      catch (e) { handleError(e); }
    }));
  } catch (e) {
    host.innerHTML = emptyState({ title: '공지를 불러오지 못했습니다', desc: e.message, icon: 'bell' });
  }
}

function noticeModal(item) {
  const m = openModal({
    title: item ? '공지 수정' : '새 공지 작성',
    size: '620px',
    body: `<div class="col" style="gap:14px">
      <div class="field"><label for="nt-title">제목</label><input class="input" id="nt-title" maxlength="100" value="${esc(item?.title || '')}" placeholder="공지 제목"></div>
      <div class="field"><label for="nt-body">내용</label><textarea class="textarea" id="nt-body" maxlength="4000" placeholder="공지 내용을 입력하세요">${esc(item?.content || '')}</textarea></div>
      <div class="row" style="gap:20px">
        <label class="switch"><input type="checkbox" id="nt-pin" ${item?.is_pinned ? 'checked' : ''}><span class="track"></span><span class="hint">상단 고정</span></label>
        <label class="switch"><input type="checkbox" id="nt-active" ${item ? (item.is_active ? 'checked' : '') : 'checked'}><span class="track"></span><span class="hint">참가자에게 노출</span></label>
      </div>
      <div class="field-err" data-err></div>
    </div>`,
    footer: `<button class="btn btn--ghost" data-cancel>취소</button><button class="btn btn--gold" data-ok>${item ? '수정 저장' : '공지 등록'}</button>`,
  });
  m.el.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.el.querySelector('[data-ok]').addEventListener('click', async () => {
    const title = m.el.querySelector('#nt-title').value.trim();
    const content = m.el.querySelector('#nt-body').value.trim();
    const err = m.el.querySelector('[data-err]');
    if (!title) { err.textContent = '제목을 입력해 주세요.'; return; }
    if (!content) { err.textContent = '내용을 입력해 주세요.'; return; }
    const btn = m.el.querySelector('[data-ok]');
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> 저장 중';
    try {
      await adminApi.announcementSave({
        id: item?.id, title, content,
        is_pinned: m.el.querySelector('#nt-pin').checked,
        is_active: m.el.querySelector('#nt-active').checked,
      });
      m.close();
      toast(item ? '공지를 수정했습니다.' : '공지를 등록했습니다.', { type: 'ok' });
      loadNotices();
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false; btn.textContent = item ? '수정 저장' : '공지 등록';
    }
  });
}

/* ================= 사이트 설정 ================= */
async function viewSettings() {
  view().innerHTML = loading(4);
  const res = await adminApi.settings();
  const st = res.settings || {};
  const val = (k, d = '') => (st[k]?.value ?? d);
  view().innerHTML = `
    <div class="toolbar"><span class="hint">변경 즉시 참가자 사이트에 반영됩니다.</span></div>
    <div class="settings-grid">
      <div class="panel">
        <div class="panel-hd"><h2>${icons.settings} 사이트 정보</h2></div>
        <div class="panel-bd"><div class="form-grid">
          <div class="field"><label for="s-name">사이트 이름</label><input class="input" id="s-name" value="${esc(val('site_name', 'EVO CASINO'))}" maxlength="40"></div>
          <div class="field"><label for="s-tag">태그라인</label><input class="input" id="s-tag" value="${esc(val('site_tagline', ''))}" maxlength="80"></div>
          <div class="field"><label for="s-banner">로비 공지 배너 문구</label><input class="input" id="s-banner" value="${esc(val('notice_banner', ''))}" maxlength="120"><span class="hint">비워 두면 배너가 표시되지 않습니다.</span></div>
          <div class="save-row"><button class="btn btn--gold" data-save="site">저장</button></div>
        </div></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>${icons.gift} 칩 정책</h2></div>
        <div class="panel-bd"><div class="form-grid">
          <div class="field"><label for="s-bonus">가입 축하 칩</label><input class="input num" id="s-bonus" inputmode="numeric" value="${Number(val('signup_bonus', 10000))}"><span class="hint">신규 가입 시 자동 지급되는 가상 칩</span></div>
          <div class="field"><label for="s-maxround">1회 최대 베팅</label><input class="input num" id="s-maxround" inputmode="numeric" value="${Number(val('max_bet_per_round', 1000000))}"></div>
          <div class="save-row"><button class="btn btn--gold" data-save="chips">저장</button></div>
        </div></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>${icons.wallet} 정산 설정</h2></div>
        <div class="panel-bd"><div class="form-grid">
          <label class="switch"><input type="checkbox" id="s-settle" ${val('settlement_enabled', true) ? 'checked' : ''}><span class="track"></span><span class="hint">정산 신청 받기</span></label>
          <div class="two">
            <div class="field"><label for="s-min">최소 신청</label><input class="input num" id="s-min" inputmode="numeric" value="${Number(val('min_settlement', 1000))}"></div>
            <div class="field"><label for="s-max">최대 신청</label><input class="input num" id="s-max" inputmode="numeric" value="${Number(val('max_settlement', 50000000))}"></div>
          </div>
          <div class="save-row"><button class="btn btn--gold" data-save="settle">저장</button></div>
        </div></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>${icons.shield} 점검 모드</h2></div>
        <div class="panel-bd"><div class="form-grid">
          <label class="switch"><input type="checkbox" id="s-maint" ${val('maintenance', false) ? 'checked' : ''}><span class="track"></span><span class="hint">점검 모드 (게임 플레이 차단)</span></label>
          <div class="field"><label for="s-maintmsg">점검 안내 문구</label><textarea class="textarea" id="s-maintmsg" maxlength="200" style="min-height:80px">${esc(val('maintenance_message', ''))}</textarea></div>
          <div class="save-row"><button class="btn btn--gold" data-save="maint">저장</button></div>
        </div></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>${icons.cards} 바카라 슈</h2></div>
        <div class="panel-bd"><div class="form-grid">
          <div class="field"><label for="s-cut">슈 교체 비율 (%)</label>
            <input class="input num" id="s-cut" inputmode="numeric" min="80" max="90" value="${Number(val('baccarat_cut_pct', 85))}">
            <span class="hint">8덱 416장(새 슈마다 카드 1장 번) 중 이 비율(80~90%)을 사용하면 새 슈로 교체합니다. 현재 ${Number(val('baccarat_cut_pct', 85))}% = ${Math.floor(416 * Number(val('baccarat_cut_pct', 85)) / 100)}장 사용 시.</span>
          </div>
          <div class="save-row"><button class="btn btn--gold" data-save="shoe">저장</button></div>
        </div></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>${icons.shield} 위험 구역</h2></div>
        <div class="panel-bd"><div class="form-grid">
          <p class="hint" style="margin:0">모든 참가자 계정·프로필·칩 잔액·원장·게임 기록·정산 신청을 삭제합니다. <b style="color:#FCA5A5">되돌릴 수 없습니다.</b> 관리자 계정·게임/사이트 설정은 그대로 유지됩니다.</p>
          <div class="save-row"><button class="btn btn--danger" data-reset>전체 참가자 및 데이터 초기화</button></div>
        </div></div>
      </div>
    </div>`;
  const run = async (btn, tasks) => {
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try {
      for (const [k, v] of tasks) await save(k, v);
      toast('설정을 저장했습니다.', { type: 'ok' });
    } catch (e) { handleError(e); }
    finally { btn.disabled = false; btn.textContent = '저장'; }
  };
  const g = (id) => view().querySelector(id);
  view().querySelector('[data-save="site"]').addEventListener('click', (e) => run(e.currentTarget, [
    ['site_name', g('#s-name').value.trim()],
    ['site_tagline', g('#s-tag').value.trim()],
    ['notice_banner', g('#s-banner').value.trim()],
  ]));
  view().querySelector('[data-save="chips"]').addEventListener('click', (e) => run(e.currentTarget, [
    ['signup_bonus', Number(g('#s-bonus').value.replace(/[^\d]/g, '')) || 0],
    ['max_bet_per_round', Number(g('#s-maxround').value.replace(/[^\d]/g, '')) || 0],
  ]));
  view().querySelector('[data-save="settle"]').addEventListener('click', (e) => run(e.currentTarget, [
    ['settlement_enabled', g('#s-settle').checked],
    ['min_settlement', Number(g('#s-min').value.replace(/[^\d]/g, '')) || 0],
    ['max_settlement', Number(g('#s-max').value.replace(/[^\d]/g, '')) || 0],
  ]));
  view().querySelector('[data-save="maint"]').addEventListener('click', (e) => run(e.currentTarget, [
    ['maintenance', g('#s-maint').checked],
    ['maintenance_message', g('#s-maintmsg').value.trim()],
  ]));
  view().querySelector('[data-save="shoe"]').addEventListener('click', async (e) => {
    const v = Number(g('#s-cut').value.replace(/[^\d]/g, ''));
    if (!(v >= 80 && v <= 90)) { toast('슈 교체 비율은 80~90% 사이로 입력해 주세요.', { type: 'err' }); return; }
    await run(e.currentTarget, [['baccarat_cut_pct', v]]);
    viewSettings();
  });
  view().querySelector('[data-reset]').addEventListener('click', () => resetParticipantsModal());
}

async function save(key, value) {
  await adminApi.setting(key, value);
}

function resetParticipantsModal() {
  const m = openModal({
    title: '전체 참가자 및 데이터 초기화',
    body: `
      <div class="col" style="gap:12px">
        <p style="font-size:13px;color:var(--text-2);line-height:1.65;margin:0">
          모든 <b>참가자</b>의 계정·프로필·칩 잔액·원장·베팅/게임 기록·정산 신청·세션이 삭제됩니다.<br>
          <b>관리자 계정, 관리자 권한, 게임/사이트 설정, 게임 코드는 유지됩니다.</b>
        </p>
        <div class="bp-result" style="padding:11px 13px;color:#FCA5A5;border-color:rgba(248,113,113,.35)">이 작업은 되돌릴 수 없습니다. 먼저 백업을 받아 두세요.</div>
        <div class="field"><label for="rs-confirm">계속하려면 <b>RESET</b> 을 입력하세요</label>
          <input class="input" id="rs-confirm" placeholder="RESET" autocomplete="off"></div>
        <div class="field-err" data-err></div>
      </div>`,
    footer: `<button class="btn btn--ghost" data-cancel>취소</button><button class="btn btn--danger" data-go disabled>초기화 실행</button>`,
  });
  const input = m.modal.querySelector('#rs-confirm');
  const go = m.modal.querySelector('[data-go]');
  m.modal.querySelector('[data-cancel]').addEventListener('click', m.close);
  input.addEventListener('input', () => { go.disabled = input.value.trim().toUpperCase() !== 'RESET'; });
  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = '초기화 중…';
    try {
      const res = await adminApi.participantsReset('RESET');
      const d = res.deleted || {};
      m.close();
      toast(`참가자 ${fmt(res.participants_before)}명과 데이터 ${fmt((d.users || 0) + (d.game_history || 0) + (d.wallet_transactions || 0))}건을 삭제했습니다. 관리자 ${fmt(res.admins)}명은 유지됩니다.`, { type: 'ok', timeout: 6000 });
      viewSettings();
    } catch (e) {
      go.disabled = false; go.textContent = '초기화 실행';
      const err = m.modal.querySelector('[data-err]');
      if (err) err.textContent = e.message;
      else handleError(e);
    }
  });
}

/* ================= 부팅 ================= */
async function boot() {
  window.addEventListener('hashchange', () => { if (adminSession.token) render(location.hash); });
  if (!adminSession.token) { renderLogin(); return; }
  try {
    await adminApi.dashboard();
  } catch (e) {
    if (e instanceof AdminApiError && e.isAuth) {
      adminSession.clear();
      renderLogin(e.status === 403 ? '관리자 권한이 없는 세션입니다. 다시 로그인해 주세요.' : '관리자 인증이 만료되었습니다. 다시 로그인해 주세요.');
      return;
    }
    renderLogin(e.message);
    return;
  }
  await bootShell();
}

boot();
