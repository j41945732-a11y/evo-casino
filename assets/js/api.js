/* EVO CASINO · 참가자 API 클라이언트
   - 토큰은 localStorage 의 전용 키에만 저장한다(관리자 콘솔과 키·스토리지 모두 분리).
   - 서버 응답의 message 를 그대로 사용자에게 보여 준다. */

export const API_BASE = 'https://fkhibjkbzwjrrtdtxhqs.supabase.co/functions/v1/evo-api';
export const TOKEN_KEY = 'evo.casino.player.session.v1';
export const RECENT_KEY = 'evo.casino.player.recent.v1';
export const PREFS_KEY = 'evo.casino.player.prefs.v1';

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'error', body = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
  get isNetwork() { return this.status === 0; }
  get isAuth() { return this.status === 401 || this.code === 'unauthorized'; }
}

/* ---------- 저장소 ---------- */
export const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장 불가(사생활 모드) */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* noop */ }
  },
};

let token = store.get(TOKEN_KEY, '') || '';
export const session = {
  get token() { return token; },
  set(next) { token = next || ''; if (token) store.set(TOKEN_KEY, token); else store.remove(TOKEN_KEY); },
  clear() { token = ''; store.remove(TOKEN_KEY); },
};

/* ---------- 요청 ---------- */
async function request(action, { method = 'GET', body = null, query = null, auth = true } = {}) {
  const url = new URL(`${API_BASE}/${action}`);
  if (query) for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  }
  const headers = {};
  if (body !== null) headers['content-type'] = 'application/json';
  if (auth && token) headers['x-evo-token'] = token;

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('서버에 연결하지 못했습니다. 네트워크를 확인해 주세요.', { status: 0, code: 'network' });
  }

  let data = null;
  try { data = await res.json(); } catch { /* JSON 아님 */ }

  if (!res.ok || (data && data.ok === false)) {
    throw new ApiError(
      (data && data.message) || (res.status >= 500 ? '서버가 잠시 응답하지 않습니다. 잠시 후 다시 시도해 주세요.' : '요청을 처리하지 못했습니다.'),
      { status: res.status, code: (data && data.error) || 'error', body: data },
    );
  }
  return data || {};
}

/* ---------- 참가자 API ---------- */
export const api = {
  config: () => request('config', { auth: false }),
  games: () => request('games', { auth: false }),
  checkUsername: (username) => request('check-username', { method: 'POST', body: { username }, auth: false }),
  register: (payload) => request('register', { method: 'POST', body: payload, auth: false }),
  login: (username, password) => request('login', { method: 'POST', body: { username, password }, auth: false }),
  me: () => request('me'),
  play: ({ slug, bet, choice, key }) => request('play', {
    method: 'POST', body: { game_slug: slug, bet, choice, idempotency_key: key },
  }),
  /* 다중·누적 베팅: 한 라운드에 1번의 서버 결과로 전 구역 정산 */
  playBets: ({ slug, bets, key, live = false, no_commission = undefined }) => request('play', {
    method: 'POST',
    body: {
      game_slug: slug,
      bets,
      idempotency_key: key,
      round: live === true,
      ...(no_commission === undefined ? {} : { no_commission }),
    },
  }),
  /* 서버 공유 라이브 라운드 (모든 접속자가 같은 라운드·같은 결과) */
  live: (slug, history = 60) => request('live', { query: { game: slug, history } }),
  /* 마지막 라운드 베팅(서버 저장) — 방 재입장·새로고침·재로그인 후 '이전' 복원 */
  rebet: (slug) => request('rebet', { query: { game: slug } }),
  /* 블랙잭 수동 HIT / STAND / DOUBLE / SPLIT (+ 사이드 베팅) */
  /* 1~5자리 멀티 시트 시작 — seats: [{seat, bet, side_bets}] */
  bjStartSeats: (seats, key) => request('blackjack/start', {
    method: 'POST', body: { seats, idempotency_key: key },
  }),
  bjStart: (bet, key, side = null) => request('blackjack/start', {
    method: 'POST', body: { bet, idempotency_key: key, ...(side && Object.keys(side).length ? { side_bets: side } : {}) },
  }),
  bjHit: (handId) => request('blackjack/hit', { method: 'POST', body: { hand_id: handId } }),
  bjStand: (handId) => request('blackjack/stand', { method: 'POST', body: { hand_id: handId } }),
  bjDouble: (handId) => request('blackjack/double', { method: 'POST', body: { hand_id: handId } }),
  bjSplit: (handId) => request('blackjack/split', { method: 'POST', body: { hand_id: handId } }),
  bjActive: () => request('blackjack/active'),
  bjInsurance: (handId, accept) => request('blackjack/insurance', { method: 'POST', body: { hand_id: handId, accept } }),
  /* 크레이지 타임 보너스 */
  bonusGet: () => request('crazy-time/bonus'),
  bonusPlay: (id, pick = {}) => request('crazy-time/bonus/play', { method: 'POST', body: { bonus_id: id, pick } }),
  /* 그래프 게임 (crash) — 서버가 충돌 배율을 숨기고 라운드를 만든다 */
  crashStart: (bet, key) => request('crash/start', { method: 'POST', body: { bet, idempotency_key: key } }),
  crashCashout: (sessionId, x) => request('crash/cashout', { method: 'POST', body: { session_id: sessionId, cashout_at: x } }),
  crashFinish: (sessionId) => request('crash/finish', { method: 'POST', body: { session_id: sessionId } }),
  crashActive: () => request('crash/active'),
  /* 하이로우 (hilo) */
  hiloPeek: () => request('hilo/peek', { method: 'POST', body: {} }),
  hiloStart: (bet, key, peekId) => request('hilo/start', {
    method: 'POST', body: { bet, idempotency_key: key, ...(peekId ? { peek_id: peekId } : {}) },
  }),
  hiloPick: (sessionId, pick) => request('hilo/pick', { method: 'POST', body: { session_id: sessionId, pick } }),
  hiloCashout: (sessionId) => request('hilo/cashout', { method: 'POST', body: { session_id: sessionId } }),
  hiloActive: () => request('hilo/active'),
  history: (limit = 30, game = '') => request('history', { query: { limit, game } }),
  historyDetail: (id) => request(`history/${encodeURIComponent(id)}`),
  transactions: (limit = 30) => request('transactions', { query: { limit } }),
  settlements: (limit = 30) => request('settlements', { query: { limit } }),
  requestSettlement: (amount, key) => request('settlements', { method: 'POST', body: { amount, idempotency_key: key } }),
  announcements: () => request('announcements'),
};
