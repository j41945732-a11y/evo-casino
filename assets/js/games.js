/* EVO CASINO · 라이브 테이블 게임 (v3)
   - 공통 칩 누적 베팅: 칩 선택 → 구역 클릭마다 금액 누적, 여러 구역 동시 베팅
   - 모든 결과는 서버(evo-api)가 만들고, 화면은 서버 결과로만 연출한다.
   - 바카라·드래곤타이거: 15초 자동 라운드 + 순차 카드 플립 + 빅로드/비드플레이트
   - 블랙잭: 서버 덱 + 수동 HIT/STAND
   - 룰렛·식보·크레이지타임: 다중 구역 베팅 + 다음 라운드 자동 진행 */

import { api } from './api.js?v=20261205h';
import {
  fmt, shortChips, icons, toast, randKey, esc, describeResult, outcomeKind, rankLabel, slotKo, segmentKo,
} from './ui.js?v=20261205h';
import {
  rouletteColor, ROULETTE_ORDER, ROULETTE_RED, symbolSVG,
} from './art.js?v=20261205h';

/* ============================================================
   공용 헬퍼
   ============================================================ */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SUITS = ['s', 'h', 'd', 'c'];
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED_SUIT = new Set(['h', 'd']);
const catLabel = (c) => ({ table: '테이블 게임', slot: '슬롯', live: '라이브 스타일 게임', arcade: '게임쇼 · 아케이드' }[c] || c);

function cardHTML(rank, suit = 's', { open = false, delay = 0, cls = '' } = {}) {
  const red = RED_SUIT.has(suit);
  return `<div class="c3d ${open ? 'c3d--open' : ''} ${cls}" style="--cd:${delay}ms">
    <div class="c3d__in">
      <div class="c3d__face c3d__back"></div>
      <div class="c3d__face c3d__front ${red ? 'is-red' : ''}">
        <span class="c3d__r">${rankLabel(rank)}</span>
        <span class="c3d__s">${SUIT[suit]}</span>
        <span class="c3d__s c3d__s--br">${SUIT[suit]}</span>
      </div>
    </div>
  </div>`;
}

const pipHTML = (v) => {
  const map = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const on = new Set(map[v] || []);
  return Array.from({ length: 9 }, (_, i) => `<i class="${on.has(i) ? 'pip' : ''}"></i>`).join('');
};

const diceHTML = (v) => `<div class="die2"><div class="die2__face">${pipHTML(v)}</div></div>`;

const chipDenom = (n) => (n >= 500000 ? 'd5' : n >= 100000 ? 'd4' : n >= 50000 ? 'd3' : n >= 10000 ? 'd2' : n >= 5000 ? 'd1' : n >= 1000 ? 'k1' : 'small');

/* ============================================================
   빅로드 · 비드플레이트
   ============================================================ */
class RoadBoard {
  constructor(host, { entries = [], letters = { a: 'P', b: 'B', t: 'T' } } = {}) {
    this.host = host;
    this.entries = entries;
    this.letters = letters;
    this.rows = 6;
  }
  set(list) { this.entries = list || []; this.render(); }
  add(entry) { if (entry) { this.entries.push(entry); this.render(); } }
  /* entry: {w:'a'|'b'|'t'} */
  bigRoad() {
    const cols = [];               // cols[c][r] = {w, ties}
    let col = -1; let row = -1; let last = null;
    const occ = (c, r) => !!(cols[c] && cols[c][r]);
    for (const e of this.entries) {
      if (!e || !e.w) continue;
      if (e.w === 't') {
        if (col >= 0 && row >= 0 && cols[col] && cols[col][row]) cols[col][row].ties += 1;
        continue;
      }
      if (last !== null && e.w === last) {
        if (row + 1 < this.rows && !occ(col, row + 1)) row += 1;
        else if (row + 1 >= this.rows) {
          let c = col + 1;
          while (occ(c, this.rows - 1)) c += 1;
          col = c; row = this.rows - 1;
        } else {
          let c = col + 1;
          while (occ(c, row)) c += 1;
          col = c;
        }
      } else {
        let c = col + 1;
        while (occ(c, 0)) c += 1;
        col = c; row = 0;
      }
      if (!cols[col]) cols[col] = [];
      cols[col][row] = { w: e.w, ties: 0 };
      last = e.w;
    }
    return cols;
  }
  render() {
    if (!this.host) return;
    const list = this.entries.slice(-120);
    this.entries = list;
    const cols = this.bigRoad();
    const nCols = Math.max(1, cols.length);
    const cell = (item) => {
      if (!item) return '<span class="road__cell"></span>';
      const cls = item.w === 'a' ? 'is-a' : item.w === 'b' ? 'is-b' : 'is-t';
      return `<span class="road__cell ${cls}">${this.letters[item.w] || ''}${item.ties ? `<i>${item.ties > 1 ? item.ties : ''}</i>` : ''}</span>`;
    };
    let big = '';
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < nCols; c += 1) big += cell(cols[c] && cols[c][r]);
    }
    const bead = list.map((e) => {
      const cls = e.w === 'a' ? 'is-a' : e.w === 'b' ? 'is-b' : 'is-t';
      return `<span class="road__cell ${cls}">${this.letters[e.w] || ''}</span>`;
    }).join('');

    this.host.innerHTML = `
      <div class="road">
        <div class="road__hd"><span>BIG ROAD</span><b>${cols.length}열</b></div>
        <div class="road__scroll">
          <div class="road__grid" style="grid-template-columns:repeat(${nCols},14px)">${big}</div>
        </div>
        <div class="road__hd"><span>BEAD PLATE</span><b>${list.length}수</b></div>
        <div class="road__scroll">
          <div class="road__bead">${bead || '<span class="road__empty">아직 기록이 없습니다</span>'}</div>
        </div>
        <div class="road__legend">
          <span><i class="lg lg--a"></i>${this.letters.a === 'D' ? '드래곤' : '플레이어'}</span>
          <span><i class="lg lg--b"></i>${this.letters.b === 'T' ? '타이거' : '뱅커'}</span>
          <span><i class="lg lg--t"></i>타이</span>
        </div>
      </div>`;
    const sc = this.host.querySelectorAll('.road__scroll');
    sc.forEach((el) => { el.scrollLeft = el.scrollWidth; });
  }
}

/* ============================================================
   캔버스 휠
   ============================================================ */
class RouletteWheel {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.rot = 0;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();
    this.onResize = () => { this.resize(); this.draw(this.rot); };
    window.addEventListener('resize', this.onResize);
  }
  destroy() { window.removeEventListener('resize', this.onResize); }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(180, Math.min(rect.width || 260, 320));
    this.canvas.width = size * this.dpr;
    this.canvas.height = size * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.size = size; this.cx = size / 2; this.cy = size / 2; this.r = size / 2 - 4;
  }
  draw(rot) {
    const { ctx, cx, cy, r } = this;
    const size = this.size;
    ctx.clearRect(0, 0, size, size);
    const rim = ctx.createLinearGradient(0, 0, size, size);
    rim.addColorStop(0, '#5A3A16'); rim.addColorStop(0.35, '#8A6528'); rim.addColorStop(0.55, '#43290E'); rim.addColorStop(1, '#1E1206');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = rim; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(246,227,163,.6)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r - 12, 0, Math.PI * 2); ctx.fillStyle = '#0A0C10'; ctx.fill();
    const seg = (Math.PI * 2) / 37;
    for (let i = 0; i < 37; i += 1) {
      const start = rot + i * seg - Math.PI / 2;
      const n = ROULETTE_ORDER[i];
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r - 16, start, start + seg); ctx.closePath();
      ctx.fillStyle = n === 0 ? '#0E7A5A' : ROULETTE_RED.has(n) ? '#A9242E' : '#14161C';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(start + seg / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = n === 0 ? '#D9FBEE' : '#F4F6F9';
      ctx.font = `700 ${Math.max(7, r * 0.05)}px ui-monospace, monospace`;
      ctx.fillText(String(n), r - 30, 3.2);
      ctx.restore();
    }
    const hub = ctx.createRadialGradient(cx - r * 0.14, cy - r * 0.18, 2, cx, cy, r * 0.34);
    hub.addColorStop(0, '#4A3D1C'); hub.addColorStop(0.55, '#1A1509'); hub.addColorStop(1, '#0A0906');
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(208,169,75,.6)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.25, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246,227,163,.28)'; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
    [0, 90, 180, 270].forEach((d) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((d * Math.PI) / 180);
      const g = ctx.createLinearGradient(0, -r * 0.32, 0, 0);
      g.addColorStop(0, 'rgba(246,227,163,.95)'); g.addColorStop(1, 'rgba(126,98,32,.2)');
      ctx.fillStyle = g; ctx.fillRect(-2, -r * 0.3, 4, r * 0.19);
      ctx.restore();
    });
    const ballA = Number.isFinite(this.ballAngle) ? this.ballAngle : rot * 0.18 + Math.PI * 0.6;
    const bx = cx + Math.cos(ballA) * (r - 22); const by = cy + Math.sin(ballA) * (r - 22);
    ctx.beginPath(); ctx.arc(bx, by, Math.max(3, r * 0.028), 0, Math.PI * 2);
    ctx.fillStyle = '#FFFDF6'; ctx.shadowColor = 'rgba(255,253,246,.95)'; ctx.shadowBlur = 9; ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(cx, cy - r + 4); ctx.lineTo(cx - 7, cy - r + 19); ctx.lineTo(cx + 7, cy - r + 19); ctx.closePath();
    ctx.fillStyle = '#F6E3A3'; ctx.fill();
  }
  async spinTo(number) {
    const idx = Math.max(0, ROULETTE_ORDER.indexOf(number));
    const seg = 360 / 37;
    const center = (idx + 0.5) * seg;
    const startDeg = (this.rot * 180) / Math.PI;
    const jitter = (Math.random() - 0.5) * seg * 0.4;
    let target = -center + jitter;
    while (target < startDeg + 360 * 6) target += 360;
    const total = target - startDeg;
    const dur = 5400;
    const t0 = performance.now();
    const startBall = Number.isFinite(this.ballAngle) ? this.ballAngle : Math.PI * 0.6;
    const endBall = -Math.PI / 2;          // 포인터(=당첨 포켓) 위치
    const deltaBall = (startBall - endBall) + Math.PI * 2 * 6;
    await new Promise((resolve) => {
      const frame = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - p, 3.4);
        this.rot = ((startDeg + total * e) * Math.PI) / 180;
        this.ballAngle = startBall - deltaBall * e;
        this.draw(this.rot);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
    this.ballAngle = endBall;
  }
}

const CRAZY_SEGMENTS = [
  { key: '1x', label: '1x', color: '#8B5CF6' },
  { key: '2x', label: '2x', color: '#22C55E' },
  { key: '5x', label: '5x', color: '#F59E0B' },
  { key: '10x', label: '10x', color: '#EF4444' },
  { key: 'cash_hunt', label: 'CASH', color: '#06B6D4' },
  { key: 'coin_flip', label: 'COIN', color: '#EC4899' },
  { key: 'pachinko', label: 'PACH', color: '#EAB308' },
  { key: 'loss', label: '×', color: '#161A22' },
  { key: '1x', label: '1x', color: '#8B5CF6' },
  { key: '2x', label: '2x', color: '#22C55E' },
  { key: '5x', label: '5x', color: '#F59E0B' },
  { key: 'loss', label: '×', color: '#161A22' },
];

class SegmentWheel {
  constructor(canvas, segments) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.segments = segments;
    this.rot = 0;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();
    this.onResize = () => { this.resize(); this.draw(this.rot); };
    window.addEventListener('resize', this.onResize);
  }
  destroy() { window.removeEventListener('resize', this.onResize); }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(180, Math.min(rect.width || 260, 320));
    this.canvas.width = size * this.dpr;
    this.canvas.height = size * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.size = size; this.cx = size / 2; this.cy = size / 2; this.r = size / 2 - 6;
  }
  draw(rot) {
    const { ctx, cx, cy, r, segments } = this;
    const n = segments.length;
    const seg = (Math.PI * 2) / n;
    ctx.clearRect(0, 0, this.size, this.size);
    const rim = ctx.createLinearGradient(0, 0, this.size, this.size);
    rim.addColorStop(0, '#FFFBEA'); rim.addColorStop(0.45, '#E4C36A'); rim.addColorStop(1, '#6E5518');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#0B0712'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = rim; ctx.stroke();
    for (let i = 0; i < n; i += 1) {
      const a0 = rot + i * seg - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r - 12, a0, a0 + seg); ctx.closePath();
      ctx.fillStyle = segments[i].color; ctx.fill();
      ctx.strokeStyle = 'rgba(8,6,14,.9)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a0 + seg / 2);
      ctx.textAlign = 'center'; ctx.fillStyle = segments[i].key === 'loss' ? '#F6E3A3' : '#0B0710';
      ctx.font = `700 ${Math.max(8, r * 0.056)}px Georgia, serif`;
      ctx.fillText(segments[i].label, r * 0.66, 3.4); ctx.restore();
    }
    const hub = ctx.createRadialGradient(cx - 8, cy - 10, 2, cx, cy, r * 0.28);
    hub.addColorStop(0, '#2A1F4E'); hub.addColorStop(1, '#0A0712');
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(208,169,75,.65)'; ctx.stroke();
    ctx.fillStyle = '#F6E3A3'; ctx.font = `700 ${Math.max(9, r * 0.07)}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('EVO', cx, cy + 4);
  }
  async spinTo(key) {
    const found = this.segments.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
    const i = found.length ? found[Math.floor(Math.random() * found.length)] : 0;
    const seg = 360 / this.segments.length;
    const startDeg = (this.rot * 180) / Math.PI;
    let target = -(i + 0.5) * seg + (Math.random() - 0.5) * seg * 0.35;
    while (target < startDeg + 360 * 6) target += 360;
    const total = target - startDeg;
    const dur = 5000;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - p, 3.6);
        this.rot = ((startDeg + total * e) * Math.PI) / 180;
        this.draw(this.rot);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }
}

/* ============================================================
   공통 테이블
   ============================================================ */
class TableBase {
  constructor(ctx, game, cfg) {
    this.ctx = ctx;
    this.game = game;
    this.slug = game.slug;
    this.cfg = cfg;
    this.min = Number(game.min_bet) || 100;
    this.max = Number(game.max_bet) || 1000000;
    const base = [100, 500, 1000, 5000, 10000, 50000, 100000, 500000];
    this.chips = base.filter((c) => c >= this.min && c <= this.max);
    if (!this.chips.length) this.chips = [Math.min(this.max, Math.max(1, this.min))];
    this.chip = this.chips[0];
    this.bets = new Map();        // key -> {type, value, label, amount}
    this.order = [];              // [{key, amount}]
    this.phase = 'idle';          // betting | closed | playing | result
    this.roundId = 0;
    this.timer = null;
    this.destroyed = false;
    this.lastKey = null;
    this.pending = null;
    this.recent = [];
    this.road = null;
    this.roadItems = [];
    this.wheel = null;
  }

  q(sel) { return this.host?.querySelector(sel) || null; }
  $$(sel) { return this.host ? [...this.host.querySelectorAll(sel)] : []; }
  wait(ms) { return wait(ms); }
  suitFor(side, i, card) {
    const base = side === 'player' || side === 'dragon' ? 0 : 1;
    return SUITS[(base * 3 + i + (card % 4)) % 4];
  }

  /* ---------------- 마운트 ---------------- */
  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bindShell();
    this.bindZones();
    this.cfg.init?.(this);
    this.renderTotal();
    this.loadHistory();
    if (this.cfg.auto) this.beginBetting();
    else this.enterBetting();
  }

  shellHTML() {
    const g = this.game;
    const cfg = this.cfg;
    return `
      <div class="lv lv--${esc(this.slug)}">
        <div class="gp__hd">
          <a class="gp__back" href="#/lobby" aria-label="로비로">${icons.arrowLeft}</a>
          <div class="gp__title">
            <span class="gp__crumb"><a href="#/lobby">로비</a> · ${esc(catLabel(g.category))} · LIVE TABLE</span>
            <h1>${esc(g.name)} <span class="tag tag--live"><i class="dot dot--live"></i>LIVE</span></h1>
          </div>
          <div class="gp__meta">
            <span class="limit">베팅 <b>${fmt(this.min)} ~ ${fmt(this.max)}</b></span>
            <span class="limit">보유 <b data-balance-pill>${fmt(this.ctx.balance())}</b></span>
          </div>
        </div>

        <div class="lv__grid">
          <section class="lv__table">
            <div class="lvstatus">
              <span class="lvstatus__live"><i class="dot dot--live"></i>LIVE</span>
              <span class="lvstatus__name">EVO · ${esc(g.name)} · TABLE 01</span>
              <span class="lvstatus__round" data-round>READY</span>
              <span class="lvstatus__track" data-track><i data-timerbar></i></span>
              <b class="lvstatus__clock" data-clock>—</b>
              ${cfg.auto ? '<button class="lvstatus__now" type="button" data-now>바로 시작</button>' : ''}
            </div>
            <div class="lv__scene">${cfg.stage()}</div>
            <div class="lv__result" data-result hidden></div>
          </section>

          <aside class="lv__side">
            ${cfg.road ? '<div class="lvcard lvcard--road" data-road></div>' : ''}
            <div class="lvcard">
              <div class="lvcard__hd"><span>최근 결과</span><b data-recent-count>—</b></div>
              <div class="lv__recent" data-recent><span class="hint">기록을 불러오는 중…</span></div>
            </div>
            <div class="lvcard">
              <div class="lvcard__hd"><span>베팅 안내</span><b>PAYOUT</b></div>
              <div class="lv__pays">${(cfg.pays || []).map(([n, m]) => `<div><span>${esc(n)}</span><b>${esc(m)}</b></div>`).join('')}</div>
              <p class="lv__tip">${esc(cfg.tip || '모든 결과·지급·잔액은 서버에서 계산됩니다.')}</p>
            </div>
          </aside>
        </div>

        <div class="lvbar">
          <div class="lvbar__chips" data-chips>
            ${this.chips.map((c) => `<button type="button" class="chipbtn chipbtn--${chipDenom(c)}" data-chip="${c}" aria-pressed="${c === this.chip}"><span>${shortChips(c)}</span></button>`).join('')}
          </div>
          <div class="lvbar__mid">
            <span>총 베팅</span>
            <b data-total>0</b>
            <small data-betcount>0구역</small>
          </div>
          <div class="lvbar__btns">
            <button type="button" class="lvbtn" data-undo>${icons.arrowLeft} 취소</button>
            <button type="button" class="lvbtn" data-clear>초기화</button>
            ${cfg.auto ? '' : `<button type="button" class="lvbtn lvbtn--go" data-action>${esc(cfg.actionLabel || 'START')}</button>`}
          </div>
        </div>
      </div>`;
  }

  bindShell() {
    this.$$('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      this.chip = Number(b.dataset.chip);
      this.$$('[data-chip]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    this.q('[data-undo]')?.addEventListener('click', () => this.undo());
    this.q('[data-clear]')?.addEventListener('click', () => this.clearBets(true));
    this.q('[data-now]')?.addEventListener('click', () => {
      if (this.phase !== 'betting') return;
      if (!this.bets.size) { toast('먼저 칩을 올려 주세요.', { type: 'info', timeout: 1600 }); return; }
      this.closeRound();
    });
    this.q('[data-action]')?.addEventListener('click', () => this.runAction());
  }

  bindZones() {
    this.$$('[data-bet-type]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        this.addChip(el);
      });
    });
  }

  /* ---------------- 칩 · 베팅 ---------------- */
  totalBet() { let t = 0; for (const b of this.bets.values()) t += b.amount; return t; }

  addChip(el) {
    if (this.phase !== 'betting') {
      toast(this.phase === 'playing' ? '결과를 기다리는 중입니다.' : '다음 라운드를 기다려 주세요.', { type: 'info', timeout: 1400 });
      return;
    }
    const type = el.dataset.betType || '';
    const value = el.dataset.betValue || '';
    const label = el.dataset.betLabel || type;
    const key = `${type}|${value}`;
    const total = this.totalBet();
    if (total + this.chip > this.max) { toast(`최대 베팅 ${fmt(this.max)} 칩을 넘을 수 없습니다.`, { type: 'err' }); return; }
    if (total + this.chip > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    const prev = this.bets.get(key);
    this.bets.set(key, { type, value, label, amount: (prev?.amount || 0) + this.chip });
    this.order.push({ key, amount: this.chip });
    this.paintSpot(el, this.bets.get(key).amount);
    this.renderTotal();
  }

  undo() {
    if (this.phase !== 'betting') return;
    const last = this.order.pop();
    if (!last) { toast('되돌릴 베팅이 없습니다.', { type: 'info', timeout: 1400 }); return; }
    const cur = this.bets.get(last.key);
    if (!cur) return;
    cur.amount -= last.amount;
    const el = this.zoneEl(last.key);
    if (cur.amount <= 0) this.bets.delete(last.key);
    if (el) this.paintSpot(el, this.bets.get(last.key)?.amount || 0);
    this.renderTotal();
  }

  clearBets(notify = false) {
    if (this.phase === 'playing') return;
    this.bets.clear();
    this.order = [];
    this.$$('[data-betspot]').forEach((s) => { s.innerHTML = ''; s.removeAttribute('data-amt'); });
    this.$$('[data-bet-type]').forEach((el) => { el.classList.remove('has-bet'); el.classList.remove('is-win'); });
    this.renderTotal();
    if (notify) toast('베팅을 초기화했습니다.', { type: 'ok', timeout: 1500 });
  }

  zoneEl(key) {
    const [type, value] = key.split('|');
    return this.$$('[data-bet-type]').find((el) => el.dataset.betType === type && String(el.dataset.betValue || '') === value) || null;
  }

  paintSpot(el, amount) {
    let spot = el.querySelector('[data-betspot]');
    if (!spot) {
      spot = document.createElement('span');
      spot.className = 'betspot';
      spot.setAttribute('data-betspot', '');
      el.appendChild(spot);
    }
    if (!amount) { spot.innerHTML = ''; spot.removeAttribute('data-amt'); el.classList.remove('has-bet'); return; }
    el.classList.add('has-bet');
    spot.setAttribute('data-amt', String(amount));
    const n = Math.min(4, Math.max(1, Math.round(amount / this.chip)));
    spot.innerHTML = `<span class="betspot__stack">${'<i></i>'.repeat(n)}</span><b>${shortChips(amount)}</b>`;
  }

  renderTotal() {
    const total = this.totalBet();
    const t = this.q('[data-total]');
    if (t) t.textContent = fmt(total);
    const cnt = this.q('[data-betcount]');
    if (cnt) cnt.textContent = `${this.bets.size}구역`;
  }

  syncBalance(balance) {
    if (typeof balance === 'number') this.ctx.onBalance(balance);
    const pill = this.q('[data-balance-pill]');
    if (pill) pill.textContent = fmt(this.ctx.balance());
  }

  /* ---------------- 자동 라운드 ---------------- */
  beginBetting() {
    if (this.destroyed) return;
    this.phase = 'betting';
    this.roundId += 1;
    this.pending = null;
    this.clearBets(false);
    this.clearHighlights();
    this.setStatus('BETTING OPEN', '베팅을 받고 있습니다');
    const ms = this.cfg.roundMs || 15000;
    this.deadline = Date.now() + ms;
    const track = this.q('[data-track]');
    if (track) track.classList.remove('is-off');
    this.tick();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 100);
  }

  clearHighlights() {
    this.$$('[data-bet-type]').forEach((el) => el.classList.remove('is-win', 'is-lose'));
  }

  clearResult() {
    const el = this.q('[data-result]');
    if (el) { el.hidden = true; el.innerHTML = ''; }
  }

  tick() {
    if (this.destroyed || this.phase !== 'betting') return;
    const left = Math.max(0, this.deadline - Date.now());
    const ms = this.cfg.roundMs || 15000;
    const ratio = left / ms;
    const bar = this.q('[data-timerbar]');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, ratio * 100))}%`;
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = `${(left / 1000).toFixed(1)}s`;
    const round = this.q('[data-round]');
    if (round) round.textContent = left > 0 ? 'BETTING OPEN' : 'NO MORE BETS';
    if (left <= 0) { clearInterval(this.timer); this.closeRound(); }
  }

  async closeRound() {
    if (this.phase !== 'betting') return;
    clearInterval(this.timer);
    this.phase = 'closed';
    const round = this.q('[data-round]');
    if (round) round.textContent = 'NO MORE BETS';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '0.0s';
    const bar = this.q('[data-timerbar]');
    if (bar) bar.style.width = '0%';

    const bets = [...this.bets.entries()].map(([key, b]) => ({ key, ...b }));
    if (!bets.length) {
      this.setStatus('ROUND PASSED', '베팅 없이 지나간 라운드 · 다음 라운드를 준비합니다');
      await this.wait(1400);
      if (!this.destroyed) this.beginBetting();
      return;
    }
    const total = this.totalBet();
    if (total < this.min) {
      toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' });
      await this.wait(900);
      if (!this.destroyed) this.beginBetting();
      return;
    }
    await this.playRound(bets);
  }

  async playRound(bets) {
    this.phase = 'playing';
    const rid = ++this.roundId;
    this.clearResult();
    this.clearHighlights();
    this.setStatus('PLAYING', '서버가 결과를 만들고 있습니다');
    const key = randKey(`evo-${this.slug}`);
    this.pending = { bets, key };
    try {
      const res = await api.playBets({
        slug: this.slug,
        bets: bets.map((b) => ({ bet_type: b.type, value: b.value, amount: b.amount })),
        key,
      });
      if (this.destroyed || rid !== this.roundId) return;
      this.pending = null;
      this.syncBalance(res.balance);
      await this.animateRound(res);
      if (this.destroyed || rid !== this.roundId) return;
      this.showResult(res);
      this.pushRecent(res);
      await this.wait(4200);
      if (this.destroyed || rid !== this.roundId) return;
      this.beginBetting();
    } catch (err) {
      if (this.destroyed) return;
      if (err.isAuth) { this.ctx.onAuthError(); return; }
      this.phase = 'result';
      this.setStatus('ERROR', err.message);
      this.showError(err, bets);
    }
  }

  async retry() {
    if (!this.pending || this.phase === 'playing') return;
    const { bets } = this.pending;
    this.phase = 'closed';
    await this.playRound(bets);
  }

  showError(err, bets) {
    const el = this.q('[data-result]');
    if (!el) return;
    el.hidden = false;
    el.className = 'lv__result is-error';
    el.innerHTML = `<div><b>진행하지 못했습니다</b><span>${esc(err.message)}</span></div>
      <div class="lv__result-actions">
        ${!err.isNetwork ? '' : '<button type="button" data-retry>같은 베팅으로 다시 시도</button>'}
        <button type="button" data-back>베팅 비우기</button>
      </div>`;
    el.querySelector('[data-retry]')?.addEventListener('click', () => { el.hidden = true; this.retry(); });
    el.querySelector('[data-back]')?.addEventListener('click', () => {
      el.hidden = true;
      if (!err.isNetwork) this.pending = null;
      this.phase = 'betting';
      this.beginBetting();
    });
    if (bets) this.lastBets = bets;
  }

  setStatus(kind, msg) {
    const round = this.q('[data-round]');
    if (round && kind) round.textContent = kind;
    const track = this.q('[data-track]');
    if (track) track.classList.toggle('is-off', kind !== 'BETTING OPEN');
    const clock = this.q('[data-clock]');
    if (clock && kind !== 'BETTING OPEN') clock.textContent = '—';
    const now = this.q('[data-now]');
    if (now) now.disabled = kind !== 'BETTING OPEN';
    if (msg) this.q('.lv__scene')?.setAttribute('data-hint', msg);
  }

  /* ---------------- 결과 표시 ---------------- */
  showResult(res) {
    const el = this.q('[data-result]');
    if (!el) return;
    const net = Number(res.net) || 0;
    const zones0 = this.zoneResults(res);
    const even = net === 0 && zones0.length > 1;
    const kind = net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose';
    const title = net > 0 ? 'WIN' : net === 0 ? (even ? 'EVEN' : 'PUSH') : 'NO WIN';
    this.setStatus(title, '');
    const zones = this.zoneResults(res);
    el.hidden = false;
    el.className = `lv__result ${kind}`;
    el.innerHTML = `
      <div class="lv__result-main">
        <b>${title}</b>
        <span>${esc(this.resultText(res))}</span>
        ${zones.length > 1 ? `<div class="lv__zones">${zones.map((z) => `<span class="zlog ${z.payout > z.bet ? 'is-win' : z.payout === 0 ? 'is-lose' : 'is-push'}">${esc(z.label)} <b>${z.payout > 0 ? `+${fmt(z.payout - z.bet)}` : `-${fmt(z.bet)}`}</b></span>`).join('')}</div>` : ''}
      </div>
      <div class="lv__result-amt">
        <b>${net > 0 ? '+' : net < 0 ? '-' : ''}${fmt(Math.abs(net))}</b>
        <span>지급 ${fmt(res.payout)} · 보유 ${fmt(res.balance)}</span>
      </div>`;
  }

  zoneResults(res) {
    const out = [];
    for (const b of res.result?.bets || []) {
      const key = `${b.bet_type}|${b.value || ''}`;
      out.push({ ...b, label: this.bets.get(key)?.label || b.bet_type });
    }
    return out;
  }

  resultText(res) { return this.cfg.resultText ? this.cfg.resultText(res) : describeResult(this.slug, res.result); }

  /* ---------------- 기록 ---------------- */
  async loadHistory() {
    try {
      const { history } = await api.history(40, this.slug);
      const list = (history || []).slice().reverse();
      this.recent = list.slice(-8).reverse().map((h) => ({
        bet: Number(h.bet_amount), payout: Number(h.payout_amount), net: Number(h.net_delta), summary: h.result_summary,
      }));
      if (this.cfg.road) {
        this.roadItems = list.map((h) => this.cfg.roadEntry(h.result_summary)).filter(Boolean);
        this.road = new RoadBoard(this.q('[data-road]'), { entries: this.roadItems, letters: this.cfg.roadLetters });
        this.road.render();
      }
      this.renderRecent();
    } catch { /* 기록 없음 */ }
  }

  pushRecent(res) {
    this.recent = [{ bet: res.bet, payout: res.payout, net: res.net, summary: res.result }, ...this.recent].slice(0, 8);
    this.renderRecent();
    if (this.road && this.cfg.roadEntry) this.road.add(this.cfg.roadEntry(res.result));
  }

  renderRecent() {
    const host = this.q('[data-recent]');
    if (!host) return;
    const cnt = this.q('[data-recent-count]');
    if (cnt) cnt.textContent = this.recent.length ? `${this.recent.length}건` : '—';
    if (!this.recent.length) {
      host.innerHTML = '<p class="lv__empty">아직 기록이 없습니다.<br>첫 베팅을 올려 보세요.</p>';
      return;
    }
    host.innerHTML = this.recent.map((h) => {
      const kind = outcomeKind(h.payout, h.bet);
      return `<div class="lvrow">
        <span>${esc(describeResult(this.slug, h.summary))}</span>
        <b class="${kind}">${h.net > 0 ? '+' : ''}${fmt(h.net)}</b>
      </div>`;
    }).join('');
  }

  /* ---------------- 연출 훅 ---------------- */
  async animateRound(res) { await this.cfg.animate?.(this, res); }
  clearStage() { this.cfg.clearStage?.(this); }
  runAction() { this.cfg.action?.(this); }

  destroy() {
    this.destroyed = true;
    clearInterval(this.timer);
    this.wheel?.destroy?.();
  }
}

/* ============================================================
   바카라
   ============================================================ */
class BaccaratTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: true, roundMs: 15000, road: true,
      roadLetters: { a: 'P', b: 'B', t: 'T' },
      roadEntry: (r) => (r?.winner ? { w: r.winner === 'player' ? 'a' : r.winner === 'banker' ? 'b' : 't' } : null),
      pays: [['플레이어', '2.00×'], ['뱅커', '1.95×'], ['타이', '9.00×'], ['타이 시 P/B', '반환']],
      tip: '플레이어는 파란 구역, 뱅커는 빨간 구역, 타이는 초록 구역입니다. 한 라운드에 여러 구역에 동시에 베팅할 수 있습니다.',
      stage: () => `
        <div class="bac2">
          <div class="bac2__table">
            <div class="bac2__watermark">EVO BACCARAT</div>
            <div class="bac2__side bac2__side--player">
              <div class="bac2__label">PLAYER</div>
              <div class="bac2__hand" data-cards="player"></div>
              <div class="bac2__score" data-score="player"></div>
            </div>
            <div class="bac2__mid"><span class="bac2__seal">R</span></div>
            <div class="bac2__side bac2__side--banker">
              <div class="bac2__label">BANKER</div>
              <div class="bac2__hand" data-cards="banker"></div>
              <div class="bac2__score" data-score="banker"></div>
            </div>
          </div>
          <div class="bac2__zones">
            <button type="button" class="bz bz--player" data-bet-type="player" data-bet-label="플레이어">
              <span class="bz__name">플레이어<small>PLAYER</small></span>
              <span class="bz__odds">2.00×</span><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="bz bz--tie" data-bet-type="tie" data-bet-label="타이">
              <span class="bz__name">타이<small>TIE</small></span>
              <span class="bz__odds">9.00×</span><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="bz bz--banker" data-bet-type="banker" data-bet-label="뱅커">
              <span class="bz__name">뱅커<small>BANKER</small></span>
              <span class="bz__odds">1.95×</span><span class="betspot" data-betspot></span>
            </button>
          </div>
        </div>`,
      clearStage(s) {
        ['player', 'banker'].forEach((k) => {
          const h = s.q(`[data-cards="${k}"]`);
          if (h) h.innerHTML = '';
          const sc = s.q(`[data-score="${k}"]`);
          if (sc) { sc.textContent = ''; sc.classList.remove('is-pop'); }
        });
        s.$$('.bz').forEach((z) => z.classList.remove('is-win', 'is-lose'));
      },
      async animate(s, res) {
        const r = res.result || {};
        const p = r.player_cards || [];
        const b = r.banker_cards || [];
        const pBox = s.q('[data-cards="player"]');
        const bBox = s.q('[data-cards="banker"]');
        pBox.innerHTML = '';
        bBox.innerHTML = '';
        const seq = [];
        const maxLen = Math.max(p.length, b.length);
        for (let i = 0; i < maxLen; i += 1) {
          if (p[i] !== undefined) seq.push({ box: pBox, card: p[i], side: 'player', i });
          if (b[i] !== undefined) seq.push({ box: bBox, card: b[i], side: 'banker', i });
        }
        // 1) 카드 뒷면 배치
        for (const it of seq) {
          it.box.insertAdjacentHTML('beforeend', cardHTML(it.card, s.suitFor(it.side, it.i, it.card), { open: false }));
          await s.wait(210);
        }
        // 2) P1 → B1 → P2 → B2 → (3rd) 순차 3D 플립
        const pCards = [...pBox.children];
        const bCards = [...bBox.children];
        for (let i = 0; i < maxLen; i += 1) {
          if (pCards[i]) { pCards[i].classList.add('c3d--open'); await s.wait(320); }
          if (bCards[i]) { bCards[i].classList.add('c3d--open'); await s.wait(320); }
        }
        const pt = s.q('[data-score="player"]');
        const bt = s.q('[data-score="banker"]');
        if (pt) pt.textContent = r.player_total ?? '—';
        if (bt) bt.textContent = r.banker_total ?? '—';
        if (pt) pt.classList.add('is-pop');
        if (bt) bt.classList.add('is-pop');
        s.q(`.bz--${r.winner}`)?.classList.add('is-win');
        s.$$('.bz').forEach((z) => {
          if (!z.classList.contains(`bz--${r.winner}`)) z.classList.add('is-lose');
        });
      },
      resultText(res) {
        const r = res.result || {};
        const w = { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner] || '—';
        return `P ${r.player_total} : ${r.banker_total} B · ${w} 승`;
      },
    });
  }
}

/* ============================================================
   드래곤 타이거
   ============================================================ */
class DragonTigerTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: true, roundMs: 15000, road: true,
      roadLetters: { a: 'D', b: 'T', t: 'E' },
      roadEntry: (r) => (r?.winner ? { w: r.winner === 'dragon' ? 'a' : r.winner === 'tiger' ? 'b' : 't' } : null),
      pays: [['드래곤', '2.00×'], ['타이거', '2.00×'], ['타이', '9.00×']],
      tip: '드래곤과 타이거 중 높은 카드가 이깁니다. 타이에서 D/T 베팅은 반환됩니다.',
      stage: () => `
        <div class="dt2">
          <div class="dt2__table">
            <div class="dt2__side dt2__side--dragon">
              <span class="dt2__name">DRAGON <small>龍</small></span>
              <div class="dt2__hand" data-cards="dragon"></div>
              <span class="dt2__rank" data-rank="dragon"></span>
            </div>
            <div class="dt2__mid">
              <span class="dt2__vs">VS</span>
              <span class="dt2__seal">R</span>
            </div>
            <div class="dt2__side dt2__side--tiger">
              <span class="dt2__name"><small>虎</small> TIGER</span>
              <div class="dt2__hand" data-cards="tiger"></div>
              <span class="dt2__rank" data-rank="tiger"></span>
            </div>
          </div>
          <div class="dt2__zones">
            <button type="button" class="dtz dtz--dragon" data-bet-type="dragon" data-bet-label="드래곤">
              <span>드래곤<small>DRAGON</small></span><b>2.00×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="dtz dtz--tie" data-bet-type="tie" data-bet-label="타이">
              <span>타이<small>TIE</small></span><b>9.00×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="dtz dtz--tiger" data-bet-type="tiger" data-bet-label="타이거">
              <span>타이거<small>TIGER</small></span><b>2.00×</b><span class="betspot" data-betspot></span>
            </button>
          </div>
        </div>`,
      clearStage(s) {
        ['dragon', 'tiger'].forEach((k) => {
          const h = s.q(`[data-cards="${k}"]`);
          if (h) h.innerHTML = '';
          const r = s.q(`[data-rank="${k}"]`);
          if (r) r.textContent = '';
        });
        s.$$('.dtz').forEach((z) => z.classList.remove('is-win', 'is-lose'));
      },
      async animate(s, res) {
        const r = res.result || {};
        const dBox = s.q('[data-cards="dragon"]');
        const tBox = s.q('[data-cards="tiger"]');
        dBox.innerHTML = '';
        tBox.innerHTML = '';
        dBox.insertAdjacentHTML('beforeend', cardHTML(r.dragon_card, s.suitFor('dragon', 0, r.dragon_card)));
        tBox.insertAdjacentHTML('beforeend', cardHTML(r.tiger_card, s.suitFor('tiger', 0, r.tiger_card)));
        await s.wait(420);
        const dc = dBox.firstElementChild;
        const tc = tBox.firstElementChild;
        if (dc) { dc.classList.add('c3d--open'); await s.wait(480); }
        if (tc) { tc.classList.add('c3d--open'); await s.wait(380); }
        s.q('[data-rank="dragon"]').textContent = rankLabel(r.dragon_card);
        s.q('[data-rank="tiger"]').textContent = rankLabel(r.tiger_card);
        s.q(`.dtz--${r.winner}`)?.classList.add('is-win');
        s.$$('.dtz').forEach((z) => { if (!z.classList.contains(`dtz--${r.winner}`)) z.classList.add('is-lose'); });
      },
      resultText(res) {
        const r = res.result || {};
        const w = { dragon: '드래곤', tiger: '타이거', tie: '타이' }[r.winner] || '—';
        return `${rankLabel(r.dragon_card)} : ${rankLabel(r.tiger_card)} · ${w} 승`;
      },
    });
  }
}

/* ============================================================
   룰렛
   ============================================================ */
class RouletteTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: true, roundMs: 18000,
      pays: [['컬러 · 홀짝 · 하프', '2×'], ['더즌 · 컬럼', '3×'], ['숫자', '36×']],
      tip: '보드의 원하는 구역을 클릭할 때마다 칩이 쌓입니다. 여러 구역에 동시에 베팅할 수 있습니다.',
      stage: () => {
        const nums = Array.from({ length: 36 }, (_, i) => i + 1);
        const cell = (n) => `<button type="button" class="rl2__num ${rouletteColor(n)}" data-bet-type="number" data-bet-value="${n}" data-bet-label="숫자 ${n}">${n}<span class="betspot" data-betspot></span></button>`;
        return `
        <div class="rl2">
          <div class="rl2__wheel">
            <canvas width="600" height="600" aria-label="유러피언 룰렛 휠"></canvas>
            <div class="rl2__num-badge" data-number>—</div>
          </div>
          <div class="rl2__board">
            <div class="rl2__main">
              <button type="button" class="rl2__zero" data-bet-type="number" data-bet-value="0" data-bet-label="숫자 0">0<span class="betspot" data-betspot></span></button>
              <div class="rl2__nums">${nums.map(cell).join('')}</div>
              <div class="rl2__cols">
                ${[3, 2, 1].map((c) => `<button type="button" class="rl2__col" data-bet-type="column" data-bet-value="${c}" data-bet-label="${c}열">2:1<span class="betspot" data-betspot></span></button>`).join('')}
              </div>
            </div>
            <div class="rl2__dozens">
              ${[1, 2, 3].map((d) => `<button type="button" class="rl2__dozen" data-bet-type="dozen" data-bet-value="${d}" data-bet-label="${d}구간">${d === 1 ? '1st' : d === 2 ? '2nd' : '3rd'} 12<span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="rl2__outside">
              <button type="button" class="rl2__out" data-bet-type="half" data-bet-value="low" data-bet-label="1–18">1–18<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out" data-bet-type="parity" data-bet-value="even" data-bet-label="짝">EVEN<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-red" data-bet-type="color" data-bet-value="red" data-bet-label="레드">RED<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-black" data-bet-type="color" data-bet-value="black" data-bet-label="블랙">BLACK<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out" data-bet-type="parity" data-bet-value="odd" data-bet-label="홀">ODD<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out" data-bet-type="half" data-bet-value="high" data-bet-label="19–36">19–36<span class="betspot" data-betspot></span></button>
            </div>
          </div>
        </div>`;
      },
      init(s) {
        s.wheel = new RouletteWheel(s.q('canvas'));
        s.wheel.draw(0);
      },
      clearStage(s) {
        const el = s.q('[data-number]');
        if (el) { el.textContent = '—'; el.className = 'rl2__num-badge'; }
        s.$$('.rl2__num, .rl2__col, .rl2__dozen, .rl2__out, .rl2__zero').forEach((z) => z.classList.remove('is-win', 'is-lose'));
      },
      async animate(s, res) {
        const n = res.result?.number ?? 0;
        await s.wheel.spinTo(n);
        const el = s.q('[data-number]');
        if (el) { el.textContent = String(n); el.className = `rl2__num-badge is-${rouletteColor(n)}`; }
        const hit = s.$$('.rl2__num').find((z) => z.dataset.betValue === String(n));
        hit?.classList.add('is-win');
        for (const z of s.$$('[data-bet-type]')) {
          const bet = s.bets.get(`${z.dataset.betType}|${z.dataset.betValue || ''}`);
          if (!bet) continue;
          const win = res.result?.bets?.find((b) => b.bet_type === z.dataset.betType && String(b.value || '') === String(z.dataset.betValue || ''));
          if (win) z.classList.add(win.payout > 0 ? 'is-win' : 'is-lose');
        }
        await s.wait(500);
      },
      resultText(res) {
        const r = res.result || {};
        const c = r.color === 'red' ? '레드' : r.color === 'black' ? '블랙' : '그린';
        return `${r.number} · ${c} · ${r.parity === 'odd' ? '홀' : r.parity === 'even' ? '짝' : '제로'}`;
      },
    });
  }
}

/* ============================================================
   식보
   ============================================================ */
class SicboTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: true, roundMs: 18000,
      pays: [['빅 · 스몰 · 홀짝', '2×'], ['합계', '7~61×'], ['트리플', '31 / 181×'], ['싱글', '2~4×']],
      tip: '주사위 3개의 합으로 결과가 정해집니다. 트리플이 나오면 빅/스몰·홀짝은 지급되지 않습니다.',
      stage: () => `
        <div class="sb2">
          <div class="sb2__stage">
            <div class="sb2__dome">
              ${[0, 1, 2].map((i) => `<div class="die2" data-die="${i}"><div class="die2__face">${pipHTML(1)}</div></div>`).join('')}
            </div>
            <div class="sb2__total" data-dice-total>합계 —</div>
          </div>
          <div class="sb2__board">
            <div class="sb2__row sb2__row--4">
              <button type="button" class="sbz is-big" data-bet-type="big" data-bet-label="빅">빅<small>11–17 · 2×</small><span class="betspot" data-betspot></span></button>
              <button type="button" class="sbz is-big" data-bet-type="small" data-bet-label="스몰">스몰<small>4–10 · 2×</small><span class="betspot" data-betspot></span></button>
              <button type="button" class="sbz" data-bet-type="odd" data-bet-label="홀">홀<small>2×</small><span class="betspot" data-betspot></span></button>
              <button type="button" class="sbz" data-bet-type="even" data-bet-label="짝">짝<small>2×</small><span class="betspot" data-betspot></span></button>
            </div>
            <div class="sb2__lbl">합계 TOTAL</div>
            <div class="sb2__row sb2__row--7">
              ${[4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="sbz" data-bet-type="sum" data-bet-value="${n}" data-bet-label="합계 ${n}">${n}<small>${sumOdds(n)}×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="sb2__row sb2__row--7">
              ${[11, 12, 13, 14, 15, 16, 17].map((n) => `<button type="button" class="sbz" data-bet-type="sum" data-bet-value="${n}" data-bet-label="합계 ${n}">${n}<small>${sumOdds(n)}×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="sb2__lbl">트리플 TRIPLE</div>
            <div class="sb2__row sb2__row--7">
              <button type="button" class="sbz" data-bet-type="any_triple" data-bet-label="애니 트리플">ANY<small>31×</small><span class="betspot" data-betspot></span></button>
              ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="sbz" data-bet-type="specific_triple" data-bet-value="${n}-${n}-${n}" data-bet-label="${n} 트리플">${n}${n}${n}<small>181×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="sb2__lbl">싱글 SINGLE</div>
            <div class="sb2__row sb2__row--6">
              ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="sbz" data-bet-type="single" data-bet-value="${n}" data-bet-label="싱글 ${n}">${n}<small>2~4×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
          </div>
        </div>`,
      clearStage(s) {
        const t = s.q('[data-dice-total]');
        if (t) t.textContent = '합계 —';
        s.$$('[data-die]').forEach((d) => d.classList.remove('is-roll'));
        s.$$('.sbz').forEach((z) => z.classList.remove('is-win', 'is-lose'));
      },
      async animate(s, res) {
        const r = res.result || {};
        const dice = r.dice || [1, 1, 1];
        const els = s.$$('[data-die]');
        els.forEach((d, i) => {
          d.classList.remove('is-roll');
          void d.offsetWidth;
          d.style.animationDelay = `${i * 90}ms`;
          d.classList.add('is-roll');
        });
        const spin = setInterval(() => {
          els.forEach((d) => { d.querySelector('.die2__face').innerHTML = pipHTML(1 + Math.floor(Math.random() * 6)); });
        }, 90);
        await s.wait(760);
        for (let i = 0; i < 3; i += 1) {
          els[i].querySelector('.die2__face').innerHTML = pipHTML(dice[i]);
          els[i].classList.add('is-locked');
          await s.wait(240);
        }
        clearInterval(spin);
        await s.wait(200);
        els.forEach((d) => { d.classList.remove('is-roll', 'is-locked'); });
        const t = s.q('[data-dice-total]');
        if (t) t.textContent = `합계 ${r.total}${r.triple ? ' · 트리플' : ''}`;
        for (const z of s.$$('.sbz')) {
          const b = res.result?.bets?.find((x) => x.bet_type === z.dataset.betType && String(x.value || '') === String(z.dataset.betValue || ''));
          if (b) z.classList.add(b.payout > 0 ? 'is-win' : 'is-lose');
        }
      },
      resultText(res) {
        const r = res.result || {};
        return `주사위 ${(r.dice || []).join(' · ')} · 합 ${r.total}${r.triple ? ' · 트리플' : ''}`;
      },
    });
  }
}

/* ============================================================
   크레이지 타임
   ============================================================ */
class CrazyTimeTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: true, roundMs: 18000,
      pays: [['1배', '2×'], ['2배', '3×'], ['5배', '6×'], ['10배', '11×'], ['보너스', '15~25×']],
      tip: '휠에는 ×(꽝) 구간이 있습니다. 선택한 구역에 멈춰야 지급됩니다.',
      stage: () => `
        <div class="ct2">
          <div class="ct2__wheel">
            <canvas width="600" height="600" aria-label="크레이지 타임 휠"></canvas>
            <svg class="ct2__pointer" width="28" height="28" viewBox="0 0 26 26"><path d="M13 24 3 6h20Z" fill="#F6E3A3" stroke="#7E6220" stroke-width="1.4"/></svg>
            <div class="ct2__seg"><b data-seglabel>READY</b></div>
          </div>
          <div class="ct2__board">
            ${[['1x', '1배', 2, '#8B5CF6'], ['2x', '2배', 3, '#22C55E'], ['5x', '5배', 6, '#F59E0B'], ['10x', '10배', 11, '#EF4444'], ['cash_hunt', 'CASH HUNT', 20, '#06B6D4'], ['coin_flip', 'COIN FLIP', 15, '#EC4899'], ['pachinko', 'PACHINKO', 25, '#EAB308']].map(([k, l, m, c]) => `
              <button type="button" class="ctz" style="--c:${c}" data-bet-type="${k}" data-bet-label="${l}">
                <span>${l}</span><b>${m}×</b><span class="betspot" data-betspot></span>
              </button>`).join('')}
            <p class="ct2__note">휠은 12칸이며 ×(꽝) 구간이 3칸 있습니다.</p>
          </div>
        </div>`,
      init(s) { s.wheel = new SegmentWheel(s.q('canvas'), CRAZY_SEGMENTS); s.wheel.draw(0); },
      clearStage(s) {
        const el = s.q('[data-seglabel]');
        if (el) el.textContent = 'SPIN';
        s.$$('.ctz').forEach((z) => z.classList.remove('is-win', 'is-lose'));
      },
      async animate(s, res) {
        const seg = res.result?.segment || 'loss';
        await s.wheel.spinTo(seg);
        const el = s.q('[data-seglabel]');
        if (el) el.textContent = segmentKo(seg);
        for (const z of s.$$('.ctz')) {
          const b = res.result?.bets?.find((x) => x.bet_type === z.dataset.betType);
          if (b) z.classList.add(b.payout > 0 ? 'is-win' : 'is-lose');
        }
        await s.wait(600);
      },
      resultText(res) { return segmentKo(res.result?.segment || 'loss'); },
    });
  }
}

const sumOdds = (n) => ({ 4: 61, 17: 61, 5: 31, 16: 31, 6: 19, 15: 19, 7: 13, 14: 13, 8: 9, 13: 9 }[n] || 7);

/* ============================================================
   블랙잭 (수동 HIT / STAND)
   ============================================================ */
class BlackjackTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false, actionLabel: 'DEAL · 베팅 시작',
      pays: [['블랙잭', '2.50×'], ['승리', '2.00×'], ['푸시', '1.00×']],
      tip: 'HIT 로 카드를 더 받고, STAND 로 딜러와 승부합니다. 21을 넘으면 자동 버스트입니다.',
      stage: () => `
        <div class="bj2">
          <div class="bj2__arc" aria-hidden="true"><span></span></div>
          <span class="bj2__rule" aria-hidden="true">BLACKJACK PAYS 3:2 · DEALER STANDS ON 17</span>
          <div class="bj2__dealer">
            <span class="bj2__label">DEALER <b data-bj-total="dealer">—</b></span>
            <div class="bj2__cards" data-bj-cards="dealer"></div>
          </div>
          <div class="bj2__center">
            <div class="bj2__banner" data-bj-banner>PLACE YOUR BET</div>
            <div class="bj2__decision" data-bj-decision hidden>
              <button type="button" class="bj2__hit" data-bj-hit>HIT</button>
              <button type="button" class="bj2__stand" data-bj-stand>STAND</button>
            </div>
            <button type="button" class="bj2__betzone" data-bet-type="bet" data-bet-label="블랙잭 베팅" data-bj-betzone>
              <span class="bj2__betlabel">BET</span><span class="betspot" data-betspot></span>
            </button>
          </div>
          <div class="bj2__player">
            <div class="bj2__cards" data-bj-cards="player"></div>
            <span class="bj2__label">PLAYER <b data-bj-total="player">—</b></span>
          </div>
        </div>`,
      clearStage(s) {
        s.q('[data-bj-cards="dealer"]').innerHTML = '';
        s.q('[data-bj-cards="player"]').innerHTML = '';
        s.q('[data-bj-total="dealer"]').textContent = '—';
        s.q('[data-bj-total="player"]').textContent = '—';
        s.q('[data-bj-banner]').textContent = 'PLACE YOUR BET';
        s.setBjPhase('bet');
      },
      action: (s) => s.startBj(),
    });
    this.bj = null;
  }

  mount(host) {
    super.mount(host);
    this.q('[data-bj-hit]')?.addEventListener('click', () => this.hit());
    this.q('[data-bj-stand]')?.addEventListener('click', () => this.stand());
    this.restoreBj();
  }

  enterBetting() {
    this.phase = 'betting';
    this.setBjPhase('bet');
    this.setStatus('READY', '베팅 후 DEAL 을 눌러 주세요');
    const round = this.q('[data-round]');
    if (round) round.textContent = 'MAKE YOUR BET';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '—';
  }

  setBjPhase(p) {
    const decision = this.q('[data-bj-decision]');
    const betzone = this.q('[data-bj-betzone]');
    const action = this.q('[data-action]');
    if (decision) decision.hidden = p !== 'playing';
    if (betzone) betzone.hidden = p !== 'bet';
    if (action) {
      action.disabled = p !== 'bet';
      action.textContent = p === 'bet' ? 'DEAL · 베팅 시작' : p === 'playing' ? '결과 대기' : '정산 중';
    }
    this.$$('[data-chip]').forEach((b) => { b.disabled = p !== 'bet'; });
    this.$$('[data-bet-type]').forEach((z) => z.classList.toggle('is-locked', p !== 'bet'));
    this.setBjBusy(false);
  }

  setBjBusy(b) {
    this.bjBusy = b;
    ['[data-bj-hit]', '[data-bj-stand]'].forEach((sel) => { const el = this.q(sel); if (el) el.disabled = b; });
  }

  async restoreBj() {
    try {
      const res = await api.bjActive();
      this.syncBalance(res.balance);
      if (res.hand && res.hand.status === 'playing') {
        this.bj = res.hand;
        this.phase = 'playing';
        this.renderBjHand(res.hand, { restore: true });
        this.setBjPhase('playing');
        this.q('[data-bj-banner]').textContent = 'MAKE YOUR DECISION';
        const round = this.q('[data-round]');
        if (round) round.textContent = 'IN PLAY';
        this.paintSpot(this.q('[data-bj-betzone]'), Number(res.hand.bet));
      }
    } catch { /* 핸드 없음 */ }
  }

  renderBjHand(hand, { restore = false } = {}) {
    const dBox = this.q('[data-bj-cards="dealer"]');
    const pBox = this.q('[data-bj-cards="player"]');
    dBox.innerHTML = '';
    pBox.innerHTML = '';
    const pc = hand.player_cards || [];
    const dc = hand.dealer_cards || [];
    pc.forEach((c, i) => pBox.insertAdjacentHTML('beforeend', cardHTML(c, this.suitFor('player', i, c), { open: true })));
    dc.forEach((c, i) => {
      const hidden = hand.dealer_hidden && i > 0;
      dBox.insertAdjacentHTML('beforeend', cardHTML(c, this.suitFor('dealer', i, c), { open: !hidden }));
    });
    if (hand.dealer_hidden && dc.length === 1) {
      dBox.insertAdjacentHTML('beforeend', cardHTML(10, 's', { open: false }));
    }
    this.q('[data-bj-total="player"]').textContent = hand.player_total ?? '—';
    this.q('[data-bj-total="dealer"]').textContent = hand.dealer_hidden ? `${hand.dealer_total ?? '—'}+` : (hand.dealer_total ?? '—');
    if (restore) {
      const betzone = this.q('[data-bj-betzone]');
      if (betzone) betzone.hidden = true;
    }
  }

  async startBj() {
    if (this.phase !== 'betting' || this.bjBusy) return;
    const total = this.totalBet();
    if (!total) { toast('베팅 금액을 칩으로 올려 주세요.', { type: 'err' }); return; }
    if (total < this.min) { toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    this.phase = 'closed';
    this.setBjPhase('dealing');
    this.clearResult();
    this.q('[data-bj-banner]').textContent = 'DEALING…';
    const key = randKey('evo-blackjack');
    this.pending = { key };
    try {
      const res = await api.bjStart(total, key);
      this.pending = null;
      this.syncBalance(res.balance);
      this.bj = res.hand;
      await this.dealBj(res.hand, res.status);
      if (res.status === 'settled') await this.finishBj(res);
      else {
        this.phase = 'playing';
        this.setBjPhase('playing');
        this.q('[data-bj-banner]').textContent = 'MAKE YOUR DECISION';
        const round = this.q('[data-round]');
        if (round) round.textContent = 'IN PLAY';
      }
    } catch (err) {
      this.pending = null;
      if (err.isAuth) return this.ctx.onAuthError();
      this.phase = 'betting';
      this.setBjPhase('bet');
      toast(err.message, { type: 'err', title: '게임을 시작하지 못했습니다' });
    }
  }

  async dealBj(hand, status) {
    const dBox = this.q('[data-bj-cards="dealer"]');
    const pBox = this.q('[data-bj-cards="player"]');
    dBox.innerHTML = '';
    pBox.innerHTML = '';
    const dc = hand.dealer_cards || [];
    const pc = hand.player_cards || [];
    // P1 → 딜러 오픈 → P2 → 딜러 홀카드(뒷면)
    pBox.insertAdjacentHTML('beforeend', cardHTML(pc[0], this.suitFor('player', 0, pc[0]), { open: false }));
    await this.wait(240);
    pBox.lastElementChild?.classList.add('c3d--open');
    dBox.insertAdjacentHTML('beforeend', cardHTML(dc[0], this.suitFor('dealer', 0, dc[0]), { open: false }));
    await this.wait(240);
    dBox.lastElementChild?.classList.add('c3d--open');
    if (pc[1] !== undefined) {
      pBox.insertAdjacentHTML('beforeend', cardHTML(pc[1], this.suitFor('player', 1, pc[1]), { open: false }));
      await this.wait(240);
      pBox.lastElementChild?.classList.add('c3d--open');
    }
    if (dc[1] !== undefined) {
      dBox.insertAdjacentHTML('beforeend', cardHTML(dc[1], this.suitFor('dealer', 1, dc[1]), { open: false }));
    } else if (status === 'playing') {
      // 서버는 플레이 중 딜러 홀카드를 내려주지 않는다 → 뒷면 한 장으로 표시
      dBox.insertAdjacentHTML('beforeend', cardHTML(10, 's', { open: false }));
    }
    await this.wait(300);
    this.q('[data-bj-total="player"]').textContent = hand.player_total ?? '—';
    this.q('[data-bj-total="dealer"]').textContent = status === 'playing'
      ? `${hand.dealer_total ?? '—'}+` : String(hand.dealer_total ?? '—');
    if (status === 'settled') {
      // 내추럴: 딜러 카드까지 공개
      dBox.querySelectorAll('.c3d').forEach((c) => c.classList.add('c3d--open'));
      await this.wait(420);
    }
  }

  async hit() {
    if (!this.bj || this.phase !== 'playing' || this.bjBusy) return;
    this.setBjBusy(true);
    try {
      const before = (this.bj.player_cards || []).length;
      const res = await api.bjHit(this.bj.id);
      this.syncBalance(res.balance);
      const cards = res.hand.player_cards || [];
      const pBox = this.q('[data-bj-cards="player"]');
      for (let i = before; i < cards.length; i += 1) {
        pBox.insertAdjacentHTML('beforeend', cardHTML(cards[i], this.suitFor('player', i, cards[i]), { open: false }));
        await this.wait(180);
        pBox.lastElementChild?.classList.add('c3d--open');
        await this.wait(260);
      }
      this.bj = res.hand;
      this.q('[data-bj-total="player"]').textContent = res.hand.player_total ?? '—';
      if (res.status === 'settled') {
        await this.revealDealer(res.hand);
        await this.finishBj(res);
      } else {
        this.setBjPhase('playing');
        this.setBjBusy(false);
      }
    } catch (err) {
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.setBjBusy(false);
    }
  }

  async stand() {
    if (!this.bj || this.phase !== 'playing' || this.bjBusy) return;
    this.setBjBusy(true);
    try {
      const res = await api.bjStand(this.bj.id);
      this.syncBalance(res.balance);
      await this.revealDealer(res.hand);
      await this.finishBj(res);
    } catch (err) {
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.setBjBusy(false);
    }
  }

  async revealDealer(hand) {
    const dBox = this.q('[data-bj-cards="dealer"]');
    const cards = hand.dealer_cards || [];
    let rendered = [...dBox.querySelectorAll('.c3d')];
    // 플레이 중에는 실제 홀카드 대신 뒷면 한 장을 그려 두었다 → 실제 카드로 교체 후 공개
    if (rendered.length >= 2 && cards.length >= 2) {
      rendered[1].outerHTML = cardHTML(cards[1], this.suitFor('dealer', 1, cards[1]), { open: false });
      rendered = [...dBox.querySelectorAll('.c3d')];
      await this.wait(140);
    }
    if (rendered[1]) { rendered[1].classList.add('c3d--open'); await this.wait(520); }
    for (let i = rendered.length; i < cards.length; i += 1) {
      dBox.insertAdjacentHTML('beforeend', cardHTML(cards[i], this.suitFor('dealer', i, cards[i]), { open: false }));
      await this.wait(320);
      dBox.lastElementChild?.classList.add('c3d--open');
      await this.wait(240);
    }
    this.q('[data-bj-total="dealer"]').textContent = hand.dealer_total ?? '—';
    this.q('[data-bj-total="player"]').textContent = hand.player_total ?? '—';
  }

  async finishBj(res) {
    if (this.destroyed) return;
    this.phase = 'settled';
    this.setBjPhase('settled');
    const outcome = res.hand?.outcome;
    const net = Number(res.net) || 0;
    const banner = this.q('[data-bj-banner]');
    const txt = { blackjack: 'BLACKJACK!', win: 'YOU WIN', push: 'PUSH', lose: 'DEALER WINS', bust: 'BUST', dealer_bust: 'DEALER BUST' }[outcome] || 'SETTLED';
    if (banner) banner.textContent = txt;
    this.setStatus(txt, '');
    const el = this.q('[data-result]');
    if (el) {
      el.hidden = false;
      el.className = `lv__result ${net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose'}`;
      el.innerHTML = `<div class="lv__result-main"><b>${net > 0 ? 'WIN' : net === 0 ? 'PUSH' : 'NO WIN'}</b>
          <span>${esc(txt)} · ${res.hand?.player_total} vs ${res.hand?.dealer_total} · 지급 ${fmt(res.payout)}</span></div>
        <div class="lv__result-amt"><b>${net > 0 ? '+' : net < 0 ? '-' : ''}${fmt(Math.abs(net))}</b><span>보유 ${fmt(res.balance)}</span></div>`;
    }
    this.unlockChips(true);
    this.pushRecent({ ...res, result: res.hand });
    await this.wait(4200);
    if (this.destroyed) return;
    this.bj = null;
    this.clearResult();
    this.clearBets(false);
    this.clearStage();
    this.enterBetting();
  }

  unlockChips() {
    this.$$('[data-chip]').forEach((b) => { b.disabled = false; });
  }

  clearResult() {
    const el = this.q('[data-result]');
    if (el) { el.hidden = true; el.innerHTML = ''; }
  }

  destroy() { super.destroy(); }
}

/* ============================================================
   슬롯머신
   ============================================================ */
const SLOT_SYMS = ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'];

class SlotsTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false, actionLabel: 'SPIN · 릴 회전',
      pays: [['다이아 3', '50×'], ['세븐 3', '35×'], ['바 3', '20×'], ['벨 3', '12×'], ['레몬 3', '8×'], ['체리 3', '5×'], ['페어', '2~3×'], ['체리 1', '2×']],
      tip: '베팅 금액을 올린 뒤 SPIN 또는 레버를 누르세요. 결과·지급은 서버가 계산합니다.',
      stage: () => `
        <div class="sl2">
          <div class="sl2__marquee">EVO SLOTS</div>
          <div class="sl2__body">
            <div class="sl2__cab">
              <div class="sl2__reels">
                ${[0, 1, 2].map(() => `<div class="reel2" data-reel><div class="reel2__strip" data-strip>${SLOT_SYMS.map((s) => `<div class="reel2__cell">${symbolSVG(s)}</div>`).join('')}</div></div>`).join('')}
              </div>
              <button type="button" class="sl2__lever" data-lever aria-label="스핀 레버"><i></i><b></b></button>
            </div>
            <button type="button" class="sl2__betzone" data-bet-type="bet" data-bet-label="슬롯 베팅">
              <span>BET</span><span class="betspot" data-betspot></span>
            </button>
          </div>
          <div class="sl2__pay">
            ${[['다이아', 50], ['세븐', 35], ['바', 20], ['벨', 12], ['레몬', 8], ['체리', 5]].map(([n, m]) => `<div><span>${n} 3개</span><b>${m}×</b></div>`).join('')}
          </div>
        </div>`,
      init(s) { s.q('[data-lever]')?.addEventListener('click', () => s.spinSlots()); },
      clearStage(s) {
        s.$$('[data-reel]').forEach((r) => r.classList.remove('is-win'));
        s.$$('[data-strip]').forEach((strip) => {
          strip.style.transition = 'none';
          strip.style.transform = 'translateY(0)';
          strip.innerHTML = SLOT_SYMS.map((sym) => `<div class="reel2__cell">${symbolSVG(sym)}</div>`).join('');
        });
      },
      action: (s) => s.spinSlots(),
    });
  }

  async spinSlots() {
    if (this.phase !== 'betting') return;
    const total = this.totalBet();
    if (!total) { toast('베팅 금액을 올려 주세요.', { type: 'err' }); return; }
    if (total < this.min) { toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    this.phase = 'playing';
    this.clearResult();
    this.setStatus('SPINNING', '릴이 회전합니다');
    const key = randKey('evo-slots');
    try {
      const res = await api.play({ slug: 'slots', bet: total, choice: {}, key });
      this.syncBalance(res.balance);
      await this.animateSlots(res);
      this.showResult(res);
      this.pushRecent(res);
      await this.wait(3200);
      this.clearBets(false);
      this.clearStage();
      this.enterBetting();
    } catch (err) {
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.phase = 'betting';
      this.enterBetting();
    }
  }

  enterBetting() {
    this.phase = 'betting';
    this.setStatus('READY', '베팅 후 SPIN 을 눌러 주세요');
    const round = this.q('[data-round]');
    if (round) round.textContent = 'PLACE YOUR BET';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '—';
    this.$$('[data-chip]').forEach((b) => { b.disabled = false; });
    const action = this.q('[data-action]');
    if (action) { action.disabled = false; action.textContent = 'SPIN · 릴 회전'; }
  }

  async animateSlots(res) {
    const r = res.result || {};
    const reels = r.reels || ['cherry', 'cherry', 'cherry'];
    const strips = this.$$('[data-strip]');
    const cells = this.$$('[data-reel]');
    const cellH = () => this.q('.reel2__cell')?.offsetHeight || 104;
    await this.wait(60);
    strips.forEach((strip, i) => {
      const filler = Array.from({ length: 8 }, () => SLOT_SYMS[Math.floor(Math.random() * SLOT_SYMS.length)]);
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      strip.innerHTML = [...filler, reels[i]].map((sym) => `<div class="reel2__cell">${symbolSVG(sym)}</div>`).join('');
      void strip.offsetHeight;
      const dur = 900 + i * 260;
      strip.style.transition = `transform ${dur}ms cubic-bezier(.12,.72,.24,1)`;
      strip.style.transform = `translateY(-${filler.length * cellH()}px)`;
    });
    await this.wait(900 + 2 * 260 + 120);
    if ((r.multiplier || 0) > 0) cells.forEach((c) => c.classList.add('is-win'));
    strips.forEach((strip, i) => {
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      strip.innerHTML = `<div class="reel2__cell">${symbolSVG(reels[i])}</div>`;
    });
  }

  resultText(res) {
    const r = res.result || {};
    return `${(r.reels || []).map(slotKo).join(' · ')}${r.multiplier ? ` · ${r.multiplier}배` : ' · 꽝'}`;
  }
}

/* ============================================================
   코인 플립
   ============================================================ */
class CoinFlipTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false, actionLabel: 'COIN FLIP · 던지기',
      pays: [['앞면', '1.97×'], ['뒷면', '1.97×']],
      tip: '앞면·뒷면에 동시에 베팅할 수 있습니다. 적중한 쪽만 1.97배로 지급됩니다.',
      stage: () => `
        <div class="cf2">
          <div class="cf2__stage">
            <div class="cf2__coin" data-coin>
              <div class="cf2__face">H</div>
              <div class="cf2__face cf2__face--back">T</div>
            </div>
          </div>
          <div class="cf2__calls">
            <button type="button" class="cfz" data-bet-type="heads" data-bet-label="앞면">
              <span>앞면<small>HEADS</small></span><b>1.97×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="cfz" data-bet-type="tails" data-bet-label="뒷면">
              <span>뒷면<small>TAILS</small></span><b>1.97×</b><span class="betspot" data-betspot></span>
            </button>
          </div>
        </div>`,
      clearStage(s) {
        const coin = s.q('[data-coin]');
        if (coin) {
          coin.classList.remove('is-spin');
          coin.style.transition = 'none';
          coin.style.transform = 'rotateY(0deg)';
          setTimeout(() => { coin.style.transition = ''; }, 30);
        }
        s.$$('.cfz').forEach((z) => z.classList.remove('is-win', 'is-lose'));
      },
      animate: async (s, res) => {
        const side = res.result?.side || 'heads';
        const coin = s.q('[data-coin]');
        coin.classList.remove('is-spin');
        void coin.offsetWidth;
        coin.style.transition = '';
        coin.style.transform = '';
        coin.classList.add('is-spin');
        await s.wait(1900);
        coin.classList.remove('is-spin');
        coin.style.transition = 'none';
        coin.style.transform = `rotateY(${side === 'heads' ? 1800 : 1980}deg)`;
        await s.wait(80);
        s.q(`.cfz[data-bet-type="${side}"]`)?.classList.add('is-win');
        s.$$('.cfz').forEach((z) => { if (z.dataset.betType !== side) z.classList.add('is-lose'); });
      },
      action: (s) => s.flipCoin(),
    });
  }

  enterBetting() {
    this.phase = 'betting';
    this.setStatus('READY', '앞면·뒷면에 칩을 올리고 던지세요');
    const round = this.q('[data-round]');
    if (round) round.textContent = 'PLACE YOUR BET';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '—';
    this.$$('[data-chip]').forEach((b) => { b.disabled = false; });
    const action = this.q('[data-action]');
    if (action) { action.disabled = false; action.textContent = 'COIN FLIP · 던지기'; }
  }

  async flipCoin() {
    if (this.phase !== 'betting') return;
    const total = this.totalBet();
    if (!total) { toast('앞면 또는 뒷면에 칩을 올려 주세요.', { type: 'err' }); return; }
    if (total < this.min) { toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    this.phase = 'playing';
    this.$$('[data-chip]').forEach((b) => { b.disabled = true; });
    const action = this.q('[data-action]');
    if (action) { action.disabled = true; action.textContent = '던지는 중…'; }
    this.clearResult();
    const bets = [...this.bets.entries()].map(([key, b]) => ({ key, ...b }));
    const key = randKey('evo-coin-flip');
    try {
      const res = await api.playBets({
        slug: 'coin-flip', bets: bets.map((b) => ({ bet_type: b.type, value: b.value, amount: b.amount })), key,
      });
      this.syncBalance(res.balance);
      await this.animateRound(res);
      this.showResult(res);
      this.pushRecent(res);
      await this.wait(3000);
      this.clearBets(false);
      this.clearStage();
      this.enterBetting();
    } catch (err) {
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.enterBetting();
    }
  }

  resultText(res) {
    const r = res.result || {};
    return `${r.side === 'heads' ? '앞면' : '뒷면'} · ${(r.bets || []).some((b) => b.payout > 0) ? '적중' : '빗나감'}`;
  }
}

/* ============================================================
   게임 등록
   ============================================================ */
const CLASSES = {
  baccarat: BaccaratTable,
  'dragon-tiger': DragonTigerTable,
  roulette: RouletteTable,
  sicbo: SicboTable,
  'crazy-time': CrazyTimeTable,
  blackjack: BlackjackTable,
  slots: SlotsTable,
  'coin-flip': CoinFlipTable,
};

export function mountGame(host, ctx) {
  const Klass = CLASSES[ctx.game.slug];
  if (!Klass) {
    host.innerHTML = `<div class="empty">${icons.info}<strong>준비 중인 게임입니다</strong><p>다른 게임을 이용해 주세요.</p></div>`;
    return null;
  }
  const screen = new Klass(ctx, ctx.game);
  screen.mount(host);
  return screen;
}

export const GAME_ORDER = ['baccarat', 'roulette', 'blackjack', 'sicbo', 'dragon-tiger', 'slots', 'crazy-time', 'coin-flip'];
export const GAME_TAG = {
  baccarat: 'LIVE', roulette: 'TABLE', blackjack: 'TABLE', sicbo: 'DICE',
  'dragon-tiger': 'LIVE', slots: 'SLOT', 'crazy-time': 'GAME SHOW', 'coin-flip': 'ARCADE',
};
export const GAME_CATEGORY = { table: '테이블 게임', slot: '슬롯', live: '라이브 스타일 게임', arcade: '게임쇼 · 아케이드' };
