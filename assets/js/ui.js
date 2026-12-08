/* EVO CASINO · 공용 UI 유틸 (포맷·토스트·모달·아이콘) */

/* ---------- 포맷 ---------- */
export const fmt = (n) => (Number.isFinite(+n) ? Math.round(+n) : 0).toLocaleString('ko-KR');
export const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `-${fmt(Math.abs(n))}` : '0');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* 칩 단위 짧은 표기: 1000 → 1K, 12500 → 12.5K */
export const shortChips = (n) => {
  const v = Math.abs(Number(n) || 0);
  if (v >= 1000000) return `${(v / 1000000).toFixed(v % 1000000 ? 1 : 0)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}K`;
  return String(v);
};

const pad = (n) => String(n).padStart(2, '0');
export function dt(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function dtShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function timeAgo(iso) {
  const d = new Date(iso).getTime();
  if (!Number.isFinite(d)) return '—';
  const s = Math.max(1, Math.round((Date.now() - d) / 1000));
  if (s < 60) return `${s}초 전`;
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
  return dt(iso).slice(0, 10);
}
export const clamp = (n, min, max) => Math.min(Math.max(+n || 0, min), max);
export const randKey = (prefix = 'evo') => {
  const rand = (globalThis.crypto?.getRandomValues
    ? Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, '0')).join('')
    : Math.random().toString(16).slice(2, 18));
  return `${prefix}-${Date.now().toString(36)}-${rand}`.slice(0, 72);
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 아이콘 ---------- */
const s = (path, extra = '') => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${path}</svg>`;
export const icons = {
  menu: s('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  undo: s('<path d="M9.5 14.5 4.5 9.5l5-5"/><path d="M4.5 9.5h9a6 6 0 0 1 0 12h-3.5"/>'),
  chevronsUp: s('<path d="M6 14.5 12 8.5l6 6"/><path d="M6 19.5 12 13.5l6 6"/>'),
  home: s('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.8V20h14V9.8"/><path d="M9.5 20v-5.5h5V20"/>'),
  wallet: s('<rect x="2.8" y="6" width="18.4" height="13" rx="3"/><path d="M2.8 10h18.4"/><circle cx="17" cy="14.5" r="1.2" fill="currentColor" stroke="none"/>'),
  history: s('<path d="M12 7v5l3.2 2"/><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v4.5h4.5"/>'),
  user: s('<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.9-3.6 3.8-5.6 7.5-5.6s6.6 2 7.5 5.6"/>'),
  bell: s('<path d="M6 9a6 6 0 1 1 12 0c0 4 1.4 5.5 2 6.4H4c.6-.9 2-2.4 2-6.4Z"/><path d="M10 19a2.2 2.2 0 0 0 4 0"/>'),
  logout: s('<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13A1.5 1.5 0 0 1 18.5 20H15"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h9"/>'),
  chip: s('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.2" stroke-dasharray="2.4 2.2"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>'),
  minus: s('<path d="M5 12h14"/>'),
  info: s('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".9" fill="currentColor" stroke="none"/>'),
  check: s('<path d="M4.5 12.5 9 17l10.5-10.5"/>'),
  x: s('<path d="M6 6l12 12M18 6 6 18"/>'),
  search: s('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  refresh: s('<path d="M20 11a8 8 0 1 0-2.4 6.5"/><path d="M20 4.5V11h-6.2"/>'),
  trend: s('<path d="M3 17l6-6 4 4 7.5-8"/><path d="M15 7h5.5v5.5"/>'),
  users: s('<circle cx="9" cy="8.5" r="3.2"/><path d="M2.8 19.5c.8-3.2 3.2-5 6.2-5s5.4 1.8 6.2 5"/><path d="M16 5.6a3 3 0 0 1 0 5.8"/><path d="M17.6 14.8c2 .5 3.3 2.2 3.8 4.7"/>'),
  shield: s('<path d="M12 3.5 5 6.2v5.3c0 4.3 2.9 7.5 7 9 4.1-1.5 7-4.7 7-9V6.2L12 3.5Z"/><path d="M9 12l2.2 2.2L15.5 10"/>'),
  sparkles: s('<path d="M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6L12 3.5Z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/>'),
  dice: s('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>'),
  cards: s('<rect x="7.5" y="4" width="9" height="13" rx="2"/><path d="M5 7.5 3.5 17.2A2 2 0 0 0 5.2 19.5l6.6-1.2"/>'),
  spin: s('<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.6 3"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>'),
  clock: s('<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/>'),
  arrowLeft: s('<path d="M14.5 5.5 8 12l6.5 6.5"/>'),
  arrowRight: s('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),
  arrowUpRight: s('<path d="M7 17 17 7"/><path d="M8.5 7H17v8.5"/>'),
  play: s('<path d="M8 5.5 19 12 8 18.5Z" fill="currentColor" stroke="none"/>'),
  copy: s('<rect x="8.5" y="8.5" width="11" height="11" rx="2.4"/><path d="M15.5 5.5H6.4A1.9 1.9 0 0 0 4.5 7.4v9.1"/>'),
  settings: s('<circle cx="12" cy="12" r="3.1"/><path d="M12 3.4l1.3 2.2 2.5-.5.4 2.5 2.2 1.3-1.4 2.1 1.4 2.1-2.2 1.3-.4 2.5-2.5-.5L12 20.6l-1.3-2.2-2.5.5-.4-2.5-2.2-1.3 1.4-2.1-1.4-2.1 2.2-1.3.4-2.5 2.5.5L12 3.4Z"/>'),
  gift: s('<rect x="3.5" y="8.5" width="17" height="11.5" rx="2"/><path d="M3.5 12.5h17M12 8.5V20"/><path d="M12 8.5C10 8.5 7.5 7.8 7.5 5.9A2.4 2.4 0 0 1 12 4.6a2.4 2.4 0 0 1 4.5 1.3c0 1.9-2.5 2.6-4.5 2.6Z"/>'),
  doc: s('<path d="M6.5 3.5h7L18 8v12.5H6.5Z"/><path d="M13.5 3.5V8H18"/><path d="M9.5 12h6M9.5 15.5h6"/>'),
  ban: s('<circle cx="12" cy="12" r="8.6"/><path d="M6.4 6.4l11.2 11.2"/>'),
  unlock: s('<rect x="4.5" y="10" width="15" height="10.5" rx="2.4"/><path d="M8 10V7.6a4 4 0 0 1 7.7-1.5"/>'),
  chevronDown: s('<path d="M6 9.5 12 15l6-5.5"/>'),
  grid: s('<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>'),
  bolt: s('<path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z"/>'),
  soundOn: s('<path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4Z"/><path d="M15.5 8.6a4.6 4.6 0 0 1 0 6.8"/><path d="M18 6a8 8 0 0 1 0 12"/>'),
  soundOff: s('<path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4Z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  seats: s('<circle cx="8" cy="8.4" r="2.8"/><path d="M2.6 19c.7-3 2.9-4.6 5.4-4.6s4.7 1.6 5.4 4.6"/><circle cx="16.6" cy="9.2" r="2.2"/><path d="M14.4 14.6c1.9.2 3.4 1.6 4 4"/>'),
  trophy: s('<path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 5.5H5.5a2.5 2.5 0 0 0 2.5 4"/><path d="M16 5.5h2.5a2.5 2.5 0 0 1-2.5 4"/><path d="M12 13v4"/><path d="M8.5 20h7"/>'),

  suit: s('<path d="M12 3.6c3 3.6 6.4 6.2 6.4 9.2a3.55 3.55 0 0 1-6 2.55c.25 2.05.9 3.45 1.65 4.25h-4.1c.75-.8 1.4-2.2 1.65-4.25a3.55 3.55 0 0 1-6-2.55c0-3 3.4-5.6 6.4-9.2Z"/>'),
  wheel: s('<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/><path d="M12 3.4v3.2M12 17.4v3.2M3.4 12h3.2M17.4 12h3.2M5.9 5.9l2.3 2.3M15.8 15.8l2.3 2.3M18.1 5.9l-2.3 2.3M8.2 15.8l-2.3 2.3"/>'),
  reels: s('<rect x="3.4" y="5" width="17.2" height="14" rx="3"/><path d="M9.1 5v14M14.9 5v14"/><circle cx="6.2" cy="9.6" r=".95" fill="currentColor" stroke="none"/><circle cx="12" cy="9.6" r=".95" fill="currentColor" stroke="none"/><circle cx="17.8" cy="9.6" r=".95" fill="currentColor" stroke="none"/><circle cx="6.2" cy="14.4" r=".95" fill="currentColor" stroke="none"/><circle cx="12" cy="14.4" r=".95" fill="currentColor" stroke="none"/><circle cx="17.8" cy="14.4" r=".95" fill="currentColor" stroke="none"/>'),
};

/* ---------- 토스트 ---------- */
let toastSeq = 0;
export function toast(message, { type = 'info', title = '', timeout = 4200 } = {}) {
  const host = document.getElementById('toasts');
  if (!host) return () => {};
  const id = `t${++toastSeq}`;
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.id = id;
  const mark = type === 'ok' ? '✓' : type === 'err' ? '!' : 'i';
  el.innerHTML = `<div class="toast__ico">${mark}</div><div>${title ? `<strong>${esc(title)}</strong>` : ''}<p>${esc(message)}</p></div>`;
  host.appendChild(el);
  const close = () => {
    if (!el.isConnected) return;
    el.classList.add('out');
    setTimeout(() => el.remove(), 240);
  };
  setTimeout(close, timeout);
  el.addEventListener('click', close);
  return close;
}

/* ---------- 모달 ---------- */
export function openModal({ title, body, footer = '', size = '', onClose = null, bare = false }) {
  const root = document.getElementById('modal-root');
  const scrim = document.createElement('div');
  scrim.className = `modal-scrim${bare ? ' modal-scrim--bare' : ''}`;
  /* bare — 본문이 자기 머리·꼬리를 그리는 화면(게임 기록 상세)에서 기본 머리/꼬리를 생략한다 */
  scrim.innerHTML = `
    <div class="modal${bare ? ' modal--bare' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${size ? `style="width:min(${size},100%)"` : ''}>
      ${bare ? '' : `<div class="modal-hd">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="닫기">${icons.x}</button>
      </div>`}
      <div class="modal-bd">${body}</div>
      ${!bare && footer ? `<div class="modal-ft">${footer}</div>` : ''}
    </div>`;
  root.appendChild(scrim);
  const close = () => {
    scrim.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  scrim.addEventListener('click', (e) => { if (e.target === scrim) close(); });
  scrim.querySelector('[data-close]')?.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  const focusable = scrim.querySelector('input,select,textarea,button:not([data-close])');
  setTimeout(() => focusable?.focus(), 40);
  return { close, el: scrim, modal: scrim.querySelector('.modal') };
}

export function confirmModal({ title, message, confirmLabel = '확인', tone = 'gold', detail = '' }) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: `<p style="font-size:13.5px;color:var(--text-2);line-height:1.65">${message}</p>${detail ? `<div style="margin-top:14px;padding:12px 14px;border-radius:11px;border:1px solid var(--line);background:rgba(255,255,255,.03);font-size:13px">${detail}</div>` : ''}`,
      footer: `<button class="btn btn--ghost" data-no>취소</button><button class="btn ${tone === 'danger' ? 'btn--danger' : tone === 'green' ? 'btn--green' : 'btn--gold'}" data-yes>${esc(confirmLabel)}</button>`,
      onClose: () => resolve(false),
    });
    m.el.querySelector('[data-no]').addEventListener('click', () => { resolve(false); m.close(); });
    m.el.querySelector('[data-yes]').addEventListener('click', () => { resolve(true); m.close(); });
  });
}

/* ---------- 상태/라벨 ---------- */
export const SETTLE_STATUS = {
  pending: { label: '대기', cls: 'pending' },
  approved: { label: '승인', cls: 'approved' },
  rejected: { label: '거절', cls: 'rejected' },
  completed: { label: '완료', cls: 'completed' },
};
export const statusBadge = (status) => {
  const s2 = SETTLE_STATUS[status] || { label: status || '—', cls: '' };
  return `<span class="status status--${s2.cls}">${s2.label}</span>`;
};

export const TX_LABEL = {
  signup_bonus: '가입 축하 칩',
  bet: '게임 베팅',
  win: '게임 지급',
  settle: '게임 정산',
  admin_grant: '관리자 지급',
  admin_revoke: '관리자 회수',
  settlement_hold: '정산 신청 보류',
  settlement_refund: '정산 거절 복구',
  settlement_complete: '정산 완료',
};

const CARD_RANK = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const rankLabel = (r) => CARD_RANK[r] || String(r);
const MUL = {
  baccarat: { player: 2, banker: 1.95, tie: 9 },
  roulette: { color: 2, parity: 2, half: 2, dozen: 3, column: 3, number: 36 },
  blackjack: { blackjack: 2.5, win: 2, push: 1 },
  sicbo: { big: 2, small: 2, odd: 2, even: 2, any_triple: 31, specific_triple: 181, sum: 0, single: 0, double: 12, combination: 6 },
  'dragon-tiger': { dragon: 2, tiger: 2, tie: 12, suited_tie: 51, even: 1.95, odd: 1.95 },
  slots: {},
  'crazy-time': { '1x': 2, '2x': 3, '5x': 6, '10x': 11 },
  'coin-flip': { heads: 1.97, tails: 1.97 },
};
export const multiplierOf = (slug, key) => MUL[slug]?.[key] ?? 0;

/* 게임 결과 요약 문구 (내 기록·관리자·게임 화면 공용) */
export function describeResult(slug, r) {
  if (!r || typeof r !== 'object') return '—';
  const pickKo = { player: '플레이어', banker: '뱅커', tie: '타이', dragon: '드래곤', tiger: '타이거', heads: '앞면', tails: '뒷면' };
  switch (slug) {
    case 'baccarat': {
      const w = pickKo[r.winner] || r.winner;
      return `P ${r.player_total} : ${r.banker_total} B · ${w} 승${r.note === 'push' ? ' (푸시)' : ''}`;
    }
    case 'roulette': {
      const c = r.color === 'red' ? '레드' : r.color === 'black' ? '블랙' : '그린';
      return `${r.number} ${c} · ${r.parity === 'odd' ? '홀' : r.parity === 'even' ? '짝' : '제로'}`;
    }
    case 'blackjack': {
      const map = { blackjack: '블랙잭!', win: '승리', push: '푸시', lose: '패배', bust: '버스트', dealer_bust: '딜러 버스트', dealer_blackjack: '딜러 블랙잭' };
      return `${map[r.outcome] || r.outcome} · ${r.player_total} vs ${r.dealer_total}`;
    }
    case 'sicbo': return `주사위 ${(r.dice || []).join(' · ')} · 합 ${r.total}${r.triple ? ' · 트리플' : ''}`;
    case 'dragon-tiger': return `${rankLabel(r.dragon_card)} : ${rankLabel(r.tiger_card)} · ${pickKo[r.winner] || r.winner} 승${r.suited_tie ? ' (수티드)' : ''}`;
    case 'slots': return `${(r.reels || []).map(slotKo).join(' · ')}${r.multiplier ? ` · ${r.multiplier}배` : ''}`;
    case 'crazy-time': {
      const best = (Array.isArray(r.bets) ? r.bets : [])
        .filter((b) => Number(b.payout) > Number(b.bet) && Number(b.bet) > 0)
        .reduce((m, b) => Math.max(m, Number(b.payout) / Number(b.bet)), 0);
      const m = Math.round((best || Number(r.multiplier) || 0) * 100) / 100;
      return `${segmentKo(r.segment)}${r.win ? ` 적중${m > 0 ? ` · ${m}배` : ''}` : ''}`;
    }
    case 'coin-flip': return `${r.side === 'heads' ? '앞면' : '뒷면'} · ${r.win ? '적중' : '빗나감'}`;
    case 'lightning-roulette': {
      const c = r.color === 'red' ? '레드' : r.color === 'black' ? '블랙' : '그린';
      const hit = (r.lucky || []).find((l) => Number(l.number) === Number(r.number));
      return `${r.number} ${c}${hit ? ` · ⚡${hit.multiplier}×` : ''}`;
    }
    case 'lightning-baccarat':
    case 'xxxtreme-baccarat': {
      const w = pickKo[r.winner] || r.winner;
      const lc = (r.lightning_cards || []).length;
      return `P ${r.player_total} : ${r.banker_total} B · ${w} 승 · ⚡${lc}장`;
    }
    case 'lightning-dragon-tiger': {
      const w = pickKo[r.winner] || r.winner;
      return `${rankLabel(r.dragon_card)} : ${rankLabel(r.tiger_card)} · ${w}${r.suited_tie ? ' (수티드)' : ''} · ⚡${r.lightning_multiplier}×`;
    }
    case 'race-track': {
      const hs = r.horses || [];
      const h = hs.find((x) => Number(x.lane) === Number(r.winner_lane));
      return `${h ? h.name : r.winner_name || '—'} 우승${h ? ` · ${(h.mult_x100 / 100).toFixed(2)}×` : ''}`;
    }
    case 'crash': {
      const x = Number(r.won ? r.cashout_x : r.crash_x);
      const wh = Number.isFinite(x) ? `${x.toFixed(2)}×` : '—';
      return r.won ? `캐시아웃 ${wh}` : `${wh} 에서 터짐`;
    }
    case 'hilo': {
      const steps = Array.isArray(r.steps) ? r.steps : [];
      const hl = (c) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[c] || String(c));
      const cardOf = (v) => (Number(v) === 13 ? 1 : Number(v) + 1);
      const seq = steps.length
        ? steps.map((s) => hl(cardOf(s.to))).slice(-4).join(' → ')
        : hl(cardOf(r.card));
      return r.won ? `${seq} · ×${Number(r.mult || 0).toFixed(2)}` : `${seq} · 빗나감`;
    }
    default: return '—';
  }
}
export const slotKo = (s2) => ({ cherry: '체리', lemon: '레몬', bell: '벨', bar: '바', seven: '세븐', diamond: '다이아' }[s2] || s2 || '—');
export const segmentKo = (s2) => ({ '1x': '1배', '2x': '2배', '5x': '5배', '10x': '10배', cash_hunt: '캐시헌트', coin_flip: '코인플립', pachinko: '파친코', crazy_time: '크레이지 타임', loss: '꽝' }[s2] || s2 || '—');

/* 결과 승/패 판정 (기록 색상용) */
export const outcomeKind = (payout, bet) => (payout > bet ? 'win' : payout === bet ? 'push' : 'lose');

export function emptyState({ title = '표시할 내용이 없습니다', desc = '', icon = 'doc' } = {}) {
  return `<div class="empty">${icons[icon] || icons.doc}<strong>${esc(title)}</strong>${desc ? `<p>${esc(desc)}</p>` : ''}</div>`;
}
