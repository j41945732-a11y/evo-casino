/* EVO CASINO · 관리자 API 클라이언트
   일반 참가자 세션과 완전히 분리: 별도 엔드포인트, 별도 헤더, sessionStorage 전용 키. */

export const ADMIN_API_BASE = 'https://fkhibjkbzwjrrtdtxhqs.supabase.co/functions/v1/evo-admin-api';
export const ADMIN_SESSION_KEY = 'evo.casino.admin.session.v1';

export class AdminApiError extends Error {
  constructor(message, { status = 0, code = 'error', body = null } = {}) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
  get isNetwork() { return this.status === 0; }
  get isAuth() { return this.status === 401 || this.status === 403; }
}

let session = null;
try { session = JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY) || 'null'); } catch { session = null; }

export const adminSession = {
  get token() { return session?.admin_token || ''; },
  get admin() { return session?.admin || null; },
  get issuedAt() { return session?.issued_at || 0; },
  set(next) {
    session = next;
    try { sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(next)); } catch { /* noop */ }
  },
  clear() {
    session = null;
    try { sessionStorage.removeItem(ADMIN_SESSION_KEY); } catch { /* noop */ }
  },
};

async function request(action, { method = 'GET', body = null, query = null, auth = true } = {}) {
  const url = new URL(`${ADMIN_API_BASE}/${action}`);
  if (query) for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  }
  const headers = {};
  if (body !== null) headers['content-type'] = 'application/json';
  if (auth && adminSession.token) headers['x-evo-admin-token'] = adminSession.token;

  let res;
  try {
    res = await fetch(url.toString(), { method, headers, body: body === null ? undefined : JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new AdminApiError('관리자 서버에 연결하지 못했습니다. 네트워크를 확인해 주세요.', { status: 0, code: 'network' });
  }
  let data = null;
  try { data = await res.json(); } catch { /* noop */ }
  if (!res.ok || (data && data.ok === false)) {
    throw new AdminApiError(
      (data && data.message) || (res.status >= 500 ? '서버가 잠시 응답하지 않습니다.' : '요청을 처리하지 못했습니다.'),
      { status: res.status, code: (data && data.error) || 'error', body: data },
    );
  }
  return data || {};
}

export const adminApi = {
  login: async (username, password) => {
    const res = await request('login', { method: 'POST', body: { username, password }, auth: false });
    return res;
  },
  logout: () => request('logout', { method: 'POST', body: {} }).catch(() => null),
  health: () => request('health', { auth: false }),
  dashboard: () => request('dashboard'),
  users: (q, page = 1, limit = 30, status = '', role = '') => request('users', { query: { q, page, limit, status, role } }),
  user: (id) => request('user', { query: { id } }),
  chips: (payload) => request('chips', { method: 'POST', body: payload }),
  rollingReset: (user_id) => request('rolling-reset', { method: 'POST', body: { user_id } }),
  totalsReset: (user_id, kind) => request('totals-reset', { method: 'POST', body: { user_id, kind } }),
  userStatus: (user_id, status) => request('user-status', { method: 'POST', body: { user_id, status } }),
  userRole: (user_id, role) => request('user-role', { method: 'POST', body: { user_id, role } }),
  settlements: (status, page = 1, limit = 30) => request('settlements', { query: { status, page, limit } }),
  processSettlement: (request_id, process, note = '') => request('settlement-process', { method: 'POST', body: { request_id, process, note } }),
  announcements: () => request('announcements'),
  announcementSave: (payload) => request('announcement-save', { method: 'POST', body: payload }),
  announcementDelete: (id) => request('announcement-delete', { method: 'POST', body: { id } }),
  settings: () => request('settings'),
  setting: (key, value) => request('setting', { method: 'POST', body: { key, value } }),
  games: () => request('games'),
  gameUpdate: (payload) => request('game-update', { method: 'POST', body: payload }),
  logs: (page = 1, limit = 50, type = '', q = '') => request('logs', { query: { page, limit, type, q } }),
  logsDelete: (payload) => request('logs-delete', { method: 'POST', body: payload }),
  history: (q, game, page = 1, limit = 50) => request('history', { query: { q, game, page, limit } }),
  historyDelete: (payload) => request('history-delete', { method: 'POST', body: payload }),
  userDelete: (user_id) => request('user-delete', { method: 'POST', body: { user_id } }),
  participantsReset: (confirm) => request('participants-reset', { method: 'POST', body: { confirm } }),
  pruneRounds: (keep = 400) => request('prune-rounds', { method: 'POST', body: { keep } }),
};
