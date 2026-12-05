/* EVO CASINO · 라이브 테이블 게임 (v4)
   - 공통 칩: 실제 카지노 칩 색상(1K 파랑 · 5K 빨강 · 10K 초록 · 50K 보라 · 100K 검정 · 500K 금색)
     칩 위에 금액을 찍고, 같은 구역 반복 베팅은 자동 합산 → 상위 칩으로 표시.
   - 서버 공유 라운드(evo_live_rounds): 베팅이 없어도 라운드가 돌고, 모든 접속자가
     같은 타이머·같은 결과를 본다. 그림장은 서버 기록으로 복원된다.
   - 바카라: 카드 겹침 없이 고정 슬롯, 한 장씩 3D 플립, 공개된 카드만으로 실시간 점수.
     플레이어/뱅커 페어 베팅(11:1) 포함.
   - 블랙잭: 딜러 상단 · 플레이어 하단의 U자 테이블 아크, 카드 공개와 점수 동기화. */

import { api } from './api.js?v=20261205j';
import {
  fmt, shortChips, icons, toast, randKey, esc, describeResult, outcomeKind, rankLabel, slotKo, segmentKo,
} from './ui.js?v=20261205j';
import {
  rouletteColor, ROULETTE_ORDER, ROULETTE_RED, symbolSVG,
} from './art.js?v=20261205j';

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

/* 카드 값 — 바카라(10·J·Q·K = 0) / 블랙잭(A = 1 또는 11) */
const bacValue = (c) => (c >= 10 ? 0 : c);
const bacTotal = (cards) => (cards || []).reduce((s, c) => s + bacValue(c), 0) % 10;
function bjTotal(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards || []) {
    if (c === 1) { aces += 1; total += 1; } else if (c >= 10) total += 10; else total += c;
  }
  return total <= 11 && aces > 0 ? total + 10 : total;
}

/* ============================================================
   칩 (전 게임 공통 컴포넌트)
   ============================================================ */
const CHIP_TOPS = [500000, 100000, 50000, 10000, 5000, 1000, 500, 100];
const chipKey = (v) => (v >= 500000 ? 'c500k'
  : v >= 100000 ? 'c100k'
    : v >= 50000 ? 'c50k'
      : v >= 10000 ? 'c10k'
        : v >= 5000 ? 'c5k'
          : v >= 1000 ? 'c1k'
            : v >= 500 ? 'c500' : 'c100');

/** 금액 → 표시용 칩 조합 (큰 칩부터 max개) */
function chipStack(amount, max = 3) {
  let rest = Math.max(0, Math.round(Number(amount) || 0));
  const out = [];
  for (const d of CHIP_TOPS) {
    while (rest >= d && out.length < max) { out.push(d); rest -= d; }
    if (out.length >= max) break;
  }
  if (!out.length && rest > 0) out.push(100);
  return out;
}

/** 칩 한 개. value = 칩 색(액면), label = 칩 위에 찍을 글자 */
function chipHTML(value, { size = 'md', label = null, title = '' } = {}) {
  const key = chipKey(value);
  return `<span class="chip chip--${key} chip--${size}"${title ? ` title="${esc(title)}"` : ''}><b>${esc(label ?? shortChips(value))}</b></span>`;
}

/* ============================================================
   빅로드 · 비드플레이트
   ============================================================ */
class RoadBoard {
  constructor(host, { letters = { a: 'P', b: 'B', t: 'T' }, rows = 6 } = {}) {
    this.host = host;
    this.letters = letters;
    this.rows = rows;
    this.entries = [];
  }

  /* entry: {w:'a'|'b'|'t'}  (tie 는 직전 칸 위에 빗금으로 표시) */
  set(list) {
    this.entries = (list || []).filter((e) => e && e.w).slice(-160);
    this.render();
  }
  add(entry) {
    if (!entry) return;
    this.entries.push(entry);
    this.entries = this.entries.slice(-160);
    this.render(true);
  }

  bigRoad() {
    const cols = [];   // cols[c][r] = { w, ties }
    let col = -1; let row = -1; let last = null;
    const occ = (c, r) => !!(cols[c] && cols[c][r]);
    for (const e of this.entries) {
      if (e.w === 't') {
        // 타이: 새 칸을 만들지 않고 직전 결과 위에 초록 빗금.
        if (col >= 0 && row >= 0 && cols[col] && cols[col][row]) {
          cols[col][row].ties += 1;
        } else if (col < 0) {
          // 첫 판부터 타이 → 첫 칸에 초록 표시
          cols[0] = [];
          cols[0][0] = { w: 't', ties: 0 };
        }
        continue;
      }
      if (last !== null && e.w === last) {
        if (row + 1 < this.rows && !occ(col, row + 1)) {
          row += 1;                                  // 같은 승자: 아래로
        } else {
          // 바닥에 닿았거나 아래가 막힘 → 오른쪽 열로 꺾임(용꼬리)
          let c = col + 1;
          while (occ(c, this.rows - 1)) c += 1;
          col = c; row = this.rows - 1;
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

  render(scroll = true) {
    if (!this.host) return;
    const cols = this.bigRoad();
    const nCols = Math.max(1, cols.length);
    const cls = (w) => (w === 'a' ? 'is-a' : w === 'b' ? 'is-b' : 'is-t');
    const cell = (item) => {
      if (!item) return '<span class="road__cell"></span>';
      return `<span class="road__cell ${cls(item.w)}${item.ties ? ' has-tie' : ''}">${this.letters[item.w] || ''}${item.ties > 1 ? `<i>${item.ties}</i>` : ''}</span>`;
    };
    let big = '';
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < nCols; c += 1) big += cell(cols[c] && cols[c][r]);
    }
    const bead = this.entries.map((e) => `<span class="road__cell ${cls(e.w)}">${this.letters[e.w] || ''}</span>`).join('');

    this.host.innerHTML = `
      <div class="road">
        <div class="road__hd"><span>BIG ROAD</span><b>${cols.length}열 · ${this.entries.filter((e) => e.w !== 't').length}수</b></div>
        <div class="road__scroll" data-road-scroll>
          <div class="road__grid" style="grid-template-columns:repeat(${nCols},var(--rc))">${big}</div>
        </div>
        <div class="road__hd"><span>BEAD PLATE</span><b>${this.entries.length}수</b></div>
        <div class="road__scroll" data-bead-scroll>
          <div class="road__bead">${bead || '<span class="road__empty">아직 기록이 없습니다</span>'}</div>
        </div>
        <div class="road__legend">
          <span><i class="lg lg--a"></i>${this.letters.a === 'D' ? '드래곤' : '플레이어'}</span>
          <span><i class="lg lg--b"></i>${this.letters.b === 'T' ? '타이거' : '뱅커'}</span>
          <span><i class="lg lg--t"></i>${this.letters.t === 'E' ? '타이' : '타이'}</span>
        </div>
      </div>`;
    if (scroll) {
      this.host.querySelectorAll('.road__scroll').forEach((el) => { el.scrollLeft = el.scrollWidth; });
    }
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
    const dur = 4800;
    const t0 = performance.now();
    const startBall = Number.isFinite(this.ballAngle) ? this.ballAngle : Math.PI * 0.6;
    const endBall = -Math.PI / 2;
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
    const dur = 4600;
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
    this.live = !!cfg.live;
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
    this.pending = null;
    this.shared = [];             // 서버 공유 라운드 결과 [{no, outcome}]
    this.myRounds = {};           // round_no -> {net, bet, payout}
    this.road = null;
    this.wheel = null;
    this.roundNo = null;
    this.shownRound = null;
    this.clockSkew = 0;
  }

  q(sel) { return this.host?.querySelector(sel) || null; }
  $$(sel) { return this.host ? [...this.host.querySelectorAll(sel)] : []; }
  wait(ms) { return wait(ms); }
  suitFor(side, i, card) {
    const base = side === 'player' || side === 'dragon' ? 0 : 1;
    return SUITS[(base * 3 + i + (card % 4)) % 4];
  }
  serverNow() { return Date.now() + this.clockSkew; }

  /* ---------------- 마운트 ---------------- */
  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bindShell();
    this.bindZones();
    if (this.cfg.road) {
      this.road = new RoadBoard(this.q('[data-road]'), { letters: this.cfg.roadLetters });
      this.road.render();
    }
    this.cfg.init?.(this);
    this.renderTotal();
    this.renderRecent();
    if (this.live) {
      this.startLive();
    } else {
      this.loadPersonalHistory();
      if (this.cfg.auto) this.beginRoundLoop(); else this.enterBetting();
    }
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
              <span class="lvstatus__limit">${shortChips(this.min)}–${shortChips(this.max)}</span>
              <span class="lvstatus__round" data-round>READY</span>
              <span class="lvstatus__track" data-track><i data-timerbar></i></span>
              <b class="lvstatus__clock" data-clock>—</b>
            </div>
            <div class="lv__scene">${cfg.stage()}</div>
            <div class="lv__result" data-result hidden></div>
          </section>

          <aside class="lv__side">
            ${cfg.road ? `
            <div class="lvcard lvcard--road">
              <div class="lvcard__hd"><span>그림장</span><b data-road-meta>AUTO</b></div>
              <div data-road></div>
            </div>` : ''}
            <div class="lvcard lvcard--fold" data-fold>
              <div class="lvcard__hd">
                <span>최근 결과</span>
                <b data-recent-count>—</b>
                <button type="button" class="lvcard__toggle" data-fold-toggle aria-expanded="false">상세보기</button>
              </div>
              <div class="lvcard__sum" data-recent-sum><span class="hint">기록을 불러오는 중…</span></div>
              <div class="lvcard__body" data-recent hidden><p class="lv__empty">아직 기록이 없습니다.</p></div>
            </div>
            <div class="lvcard lvcard--fold" data-fold>
              <div class="lvcard__hd">
                <span>베팅 안내</span>
                <b>PAYOUT</b>
                <button type="button" class="lvcard__toggle" data-fold-toggle aria-expanded="false">상세보기</button>
              </div>
              <div class="lvcard__sum" data-pays-sum>${(cfg.pays || []).slice(0, 3).map(([n, m]) => `<span class="paysum"><span>${esc(n)}</span><b>${esc(m)}</b></span>`).join('')}</div>
              <div class="lvcard__body" data-pays-body hidden>
                <div class="lv__pays">${(cfg.pays || []).map(([n, m]) => `<div><span>${esc(n)}</span><b>${esc(m)}</b></div>`).join('')}</div>
                <p class="lv__tip">${esc(cfg.tip || '모든 결과·지급·잔액은 서버에서 계산됩니다.')}</p>
              </div>
            </div>
          </aside>
        </div>

        <div class="lvbar">
          <div class="lvbar__chips" data-chips>
            ${this.chips.map((c) => `<button type="button" class="chipbtn" data-chip="${c}" aria-pressed="${c === this.chip}" aria-label="${fmt(c)} 칩">${chipHTML(c, { size: 'lg' })}</button>`).join('')}
          </div>
          <div class="lvbar__mid">
            <span>총 베팅</span>
            <b data-total>0</b>
            <small data-betcount>0구역</small>
          </div>
          <div class="lvbar__btns">
            <button type="button" class="lvbtn" data-undo>${icons.arrowLeft} 취소</button>
            <button type="button" class="lvbtn" data-clear>초기화</button>
            ${cfg.auto || cfg.live ? '' : `<button type="button" class="lvbtn lvbtn--go" data-action>${esc(cfg.actionLabel || 'START')}</button>`}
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
    this.q('[data-action]')?.addEventListener('click', () => this.runAction());
    this.$$('[data-fold]').forEach((card) => {
      const btn = card.querySelector('[data-fold-toggle]');
      btn?.addEventListener('click', () => {
        const body = card.querySelector('.lvcard__body');
        const open = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!open));
        btn.textContent = open ? '상세보기' : '접기';
        card.classList.toggle('is-open', !open);
        if (body) body.hidden = open;
      });
    });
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
      const now = Date.now();
      if (!this.phaseToastAt || now - this.phaseToastAt > 3200) {
        this.phaseToastAt = now;
        toast(this.phase === 'playing' || this.phase === 'closed' ? '베팅이 마감되었습니다. 다음 라운드를 기다려 주세요.' : '다음 라운드를 기다려 주세요.', { type: 'info', timeout: 1800 });
        el.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }], { duration: 220 });
      }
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
    if (this.cfg.onBet) this.cfg.onBet(this);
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
    this.$$('[data-bet-type]').forEach((el) => { el.classList.remove('has-bet', 'is-win', 'is-lose'); });
    this.renderTotal();
    if (notify) toast('베팅을 초기화했습니다.', { type: 'ok', timeout: 1500 });
  }

  zoneEl(key) {
    const [type, value] = key.split('|');
    return this.$$('[data-bet-type]').find((el) => el.dataset.betType === type && String(el.dataset.betValue || '') === value) || null;
  }

  /* 구역별 칩 표시: 같은 구역 누적 → 상위 칩 조합 + 총액 */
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
    const mini = el.classList.contains('is-small-zone');
    if (mini) {
      const top = chipStack(amount, 1)[0];
      spot.className = 'betspot betspot--mini';
      spot.innerHTML = chipHTML(top, { size: 'xs', label: shortChips(amount), title: `${fmt(amount)} 칩` });
      return;
    }
    spot.className = 'betspot';
    const chips = chipStack(amount, 3);
    spot.innerHTML = `<span class="betspot__chips">${chips.map((d) => chipHTML(d, { size: 'sm' })).join('')}</span>
      <b class="betspot__amt">${fmt(amount)}</b>`;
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

  /* ---------------- 상태 표시 ---------------- */
  setStatus(kind, msg) {
    const round = this.q('[data-round]');
    if (round && kind) round.textContent = kind;
    const track = this.q('[data-track]');
    if (track) track.classList.toggle('is-off', !String(kind).includes('BETTING'));
    const clock = this.q('[data-clock]');
    if (clock && !String(kind).includes('BETTING')) clock.textContent = '—';
    if (msg) this.q('.lv__scene')?.setAttribute('data-hint', msg);
  }

  clearHighlights() {
    this.$$('[data-bet-type]').forEach((el) => el.classList.remove('is-win', 'is-lose'));
  }

  clearResult() {
    const el = this.q('[data-result]');
    if (el) { el.hidden = true; el.innerHTML = ''; el.className = 'lv__result'; }
  }

  /* ---------------- 서버 공유 라운드 ---------------- */
  async startLive() {
    this.phase = 'syncing';
    this.setStatus('SYNC', '서버 라운드를 확인하는 중입니다');
    await this.syncLive({ initial: true });
    if (this.destroyed) return;
    this.livePoll = setInterval(() => this.syncLive({}), 1500);
    this.liveTick = setInterval(() => this.tickLive(), 100);
  }

  async syncLive({ initial = false } = {}) {
    if (this.destroyed) return;
    if (this.polling) return;
    this.polling = true;
    try {
      const st = await api.live(this.slug, 60);
      this.polling = false;
      if (this.destroyed) return;
      this.applyLive(st, initial);
    } catch (err) {
      this.polling = false;
      if (err.isAuth) { this.ctx.onAuthError(); return; }
      if (initial) setTimeout(() => { if (!this.destroyed) this.syncLive({ initial: true }); }, 1600);
    }
  }

  applyLive(st, initial) {
    this.clockSkew = new Date(st.server_now).getTime() - Date.now();
    const r = st.round || {};
    // 연출 중에 다음 라운드가 시작되면 연출이 끝난 뒤 반영한다
    if (this.phase === 'playing' && this.roundNo !== r.no) { this.deferred = st; return; }
    this.liveBetMs = Number(st.bet_ms) || 15000;
    this.livePeriodMs = Number(st.period_ms) || 30000;

    const isNew = this.roundNo !== r.no;
    if (isNew) {
      this.roundNo = r.no;
      this.roundId += 1;
      this.roundEnds = new Date(r.ends_at).getTime() - this.clockSkew;
      this.deadline = new Date(r.closes_at).getTime() - this.clockSkew - 900;
      this.roundStarted = new Date(r.started_at).getTime() - this.clockSkew;
      this.phase = 'betting';
      this.clearStage();
      this.clearResult();
      this.clearHighlights();
      this.clearBets(false);
      this.setStatus('BETTING OPEN', '베팅을 받고 있습니다');
    }

    // 공유 결과 → 그림장 + 최근 결과
    if (Array.isArray(st.history)) this.applySharedHistory(st.history);

    if (r.phase === 'reveal' && r.outcome && !this.pending) {
      if (this.shownRound !== this.roundNo) this.animateShared(r.outcome, null);
    }
  }

  applySharedHistory(history) {
    const sig = history.length ? `${history.length}:${history[history.length - 1].no}` : '0';
    if (sig === this.historySig) return;
    this.historySig = sig;
    this.shared = history.slice();
    if (this.road && this.cfg.roadEntry) {
      this.road.set(this.shared.map((h) => this.cfg.roadEntry(h.outcome)).filter(Boolean));
    }
    this.renderRecent();
  }

  tickLive() {
    if (this.destroyed || !this.roundNo) return;
    const now = this.serverNow();
    const bar = this.q('[data-timerbar]');
    const clock = this.q('[data-clock]');
    if (this.phase === 'betting') {
      const left = this.deadline - now;
      if (clock) clock.textContent = `${Math.max(0, left / 1000).toFixed(1)}s`;
      if (bar) bar.style.width = `${Math.max(0, Math.min(100, (left / this.liveBetMs) * 100))}%`;
      const round = this.q('[data-round]');
      if (round && left > 0) round.textContent = 'BETTING OPEN';
      if (left <= 0) this.closeLive();
    } else if (this.phase === 'closed' || this.phase === 'playing') {
      const left = this.roundEnds - now;
      if (clock) clock.textContent = left > 0 ? `다음 ${(left / 1000).toFixed(1)}s` : '—';
      if (bar) bar.style.width = '0%';
    } else {
      // 결과 표시 구간: 다음 라운드까지 남은 시간
      const left = this.roundEnds - now;
      if (clock) clock.textContent = left > 0 ? `다음 ${(left / 1000).toFixed(1)}s` : '—';
    }
  }

  async closeLive() {
    if (this.phase !== 'betting') return;
    this.phase = 'closed';
    this.setStatus('NO MORE BETS', '베팅이 마감되었습니다');
    const bar = this.q('[data-timerbar]');
    if (bar) bar.style.width = '0%';
    const bets = [...this.bets.entries()].map(([key, b]) => ({ key, ...b }));
    const total = this.totalBet();
    if (!bets.length || total < this.min) {
      this.setStatus('RESULT', '결과를 기다리고 있습니다');
      // 공개 시점에 맞춰 빠르게 결과를 확인한다(최대 4회)
      for (let i = 0; i < 4; i += 1) {
        await this.wait(450);
        if (this.destroyed || this.shownRound === this.roundNo) return;
        if (this.phase !== 'closed') return;
        await this.syncLive({});
      }
      return;
    }
    await this.submitLive(bets, total);
  }

  async submitLive(bets, total) {
    this.phase = 'playing';
    this.setStatus('PLAYING', '베팅을 정산하고 있습니다');
    const key = randKey(`evo-${this.slug}`);
    const round = this.roundNo;
    this.pending = { bets, key, round };
    this.shownRound = round;          // 이 라운드 연출은 내 응답으로만
    try {
      const res = await api.playBets({
        slug: this.slug,
        bets: bets.map((b) => ({ bet_type: b.type, value: b.value, amount: b.amount })),
        key,
        live: true,
      });
      this.pending = null;
      if (this.destroyed) return;
      this.syncBalance(res.balance);
      this.myRounds[res.round_no ?? round] = { bet: res.bet, payout: res.payout, net: res.net };
      if (res.result) {
        this.shared = this.shared.filter((h) => h.no !== (res.round_no ?? round)).concat([{ no: res.round_no ?? round, outcome: res.result }])
          .sort((a, b) => a.no - b.no);
      }
      this.phase = 'playing';
      await this.animateRound(res);
      if (this.destroyed) return;
      this.showResult(res);
      this.pushRecent(res);
      this.phase = 'result';
      this.setStatus(res.net > 0 ? 'WIN' : res.net === 0 ? 'PUSH' : 'NO WIN', '');
      if (this.deferred) { const d = this.deferred; this.deferred = null; this.applyLive(d, false); }
    } catch (err) {
      this.pending = null;
      if (this.destroyed) return;
      if (err.isAuth) { this.ctx.onAuthError(); return; }
      if (err.code === 'round_closed' || err.code === 'round_missing') {
        this.phase = 'closed';
        this.shownRound = null;
        this.clearBets(false);
        toast('베팅 마감 직전이어서 이번 라운드는 참여하지 못했습니다. 결과는 함께 볼 수 있습니다.', { type: 'info', title: '마감' });
        this.setStatus('RESULT', '결과를 기다리고 있습니다');
        return;
      }
      this.phase = 'result';
      this.setStatus('ERROR', err.message);
      this.showError(err, bets);
    }
  }

  /* 베팅 없는 관전 연출 — 잔액 변동 없음 */
  async animateShared(outcome, res) {
    if (this.shownRound === this.roundNo) return;
    this.shownRound = this.roundNo;
    this.phase = 'playing';
    this.clearBets(false);
    this.setStatus('PLAYING', '결과를 공개합니다');
    const round = this.roundNo;
    await this.animateRound({ result: outcome, bet: 0, payout: 0, net: 0, balance: this.ctx.balance(), spectator: true });
    if (this.destroyed) return;
    if (this.roundNo !== round) { this.phase = 'result'; return; }
    if (res) this.showResult(res); else this.showSpectatorResult(outcome);
    this.phase = 'result';
    this.setStatus('ROUND CLOSED', '');
    if (this.deferred) { const d = this.deferred; this.deferred = null; this.applyLive(d, false); }
  }

  showSpectatorResult(outcome) {
    const el = this.q('[data-result]');
    if (!el) return;
    el.hidden = false;
    el.className = 'lv__result is-push is-spectate';
    el.innerHTML = `<div class="lv__result-main"><b>결과</b><span>${esc(this.resultText({ result: outcome }))}</span></div>
      <div class="lv__result-amt"><b>—</b><span>베팅 없이 지나간 라운드</span></div>`;
  }

  /* ---------------- 결과 표시 ---------------- */
  showResult(res) {
    const el = this.q('[data-result]');
    if (!el) return;
    const net = Number(res.net) || 0;
    const zones = this.zoneResults(res);
    const even = net === 0 && zones.length > 1;
    const kind = net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose';
    const title = net > 0 ? 'WIN' : net === 0 ? (even ? 'EVEN' : 'PUSH') : 'NO WIN';
    el.hidden = false;
    el.className = `lv__result ${kind}`;
    el.innerHTML = `
      <div class="lv__result-main">
        <b>${title}</b>
        <span>${esc(this.resultText(res))}</span>
        ${zones.length > 1 ? `<div class="lv__zones">${zones.map((z) => `<span class="zlog ${z.payout > z.bet ? 'is-win' : z.payout === 0 ? 'is-lose' : 'is-push'}">${esc(z.label)} <b>${z.payout === z.bet ? '반환' : z.payout > z.bet ? `+${fmt(z.payout - z.bet)}` : `-${fmt(z.bet)}`}</b></span>`).join('')}</div>` : ''}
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
      out.push({ ...b, label: this.bets.get(key)?.label || this.labelFor(b.bet_type) });
    }
    return out;
  }

  labelFor(type) {
    return {
      player: '플레이어', banker: '뱅커', tie: '타이', player_pair: '플레이어 페어', banker_pair: '뱅커 페어',
      dragon: '드래곤', tiger: '타이거',
    }[type] || type;
  }

  resultText(res) { return this.cfg.resultText ? this.cfg.resultText(res) : describeResult(this.slug, res.result); }

  showError(err, bets) {
    const el = this.q('[data-result]');
    if (!el) return;
    el.hidden = false;
    el.className = 'lv__result is-error';
    el.innerHTML = `<div><b>진행하지 못했습니다</b><span>${esc(err.message)}</span></div>
      <div class="lv__result-actions">
        <button type="button" data-back>확인</button>
      </div>`;
    el.querySelector('[data-back]')?.addEventListener('click', () => { el.hidden = true; this.phase = 'closed'; });
    if (bets) this.lastBets = bets;
  }

  /* ---------------- 기록 ---------------- */
  async loadPersonalHistory() {
    try {
      const { history } = await api.history(30, this.slug);
      this.personal = (history || []).map((h) => ({
        bet: Number(h.bet_amount), payout: Number(h.payout_amount), net: Number(h.net_delta), summary: h.result_summary, at: h.played_at,
      }));
      if (this.cfg.road && this.cfg.roadEntry) {
        this.roadItems = this.personal.slice().reverse().map((h) => this.cfg.roadEntry(h.summary)).filter(Boolean);
        if (!this.road) this.road = new RoadBoard(this.q('[data-road]'), { letters: this.cfg.roadLetters });
        this.road.set(this.roadItems);
      }
      this.renderRecent();
    } catch { this.renderRecent(); }
  }

  pushRecent(res) {
    if (!this.live) {
      this.personal = [{ bet: res.bet, payout: res.payout, net: res.net, summary: res.result, at: new Date().toISOString() }, ...(this.personal || [])].slice(0, 30);
    }
    this.renderRecent();
  }

  shortOutcome(outcome) {
    const o = outcome || {};
    if (o.number !== undefined) return String(o.number);
    if (o.total !== undefined) return String(o.total);
    if (o.segment) return segmentKo(o.segment).replace(/배$/, 'x').slice(0, 4);
    if (o.dice) return (o.dice || []).join('');
    return '·';
  }

  winTag(outcome) {
    const w = outcome?.winner;
    if (w === 'player') return ['p', 'P'];
    if (w === 'banker') return ['b', 'B'];
    if (w === 'dragon') return ['d', 'D'];
    if (w === 'tiger') return ['t', 'T'];
    if (w === 'tie') return ['e', 'T'];
    return ['x', '·'];
  }

  renderRecent() {
    const host = this.q('[data-recent]');
    const sum = this.q('[data-recent-sum]');
    const cnt = this.q('[data-recent-count]');
    if (!host) return;

    const rows = this.live ? this.shared.slice(-8).reverse() : (this.personal || []).slice(0, 8);

    if (cnt) cnt.textContent = rows.length ? `${rows.length}건` : '—';

    if (!rows.length) {
      if (sum) sum.innerHTML = '<span class="hint">아직 기록이 없습니다</span>';
      host.innerHTML = '<p class="lv__empty">아직 기록이 없습니다.<br>결과가 나오면 자동으로 쌓입니다.</p>';
      return;
    }

    if (this.live) {
      // 간결 요약: 최근 6수 색상 태그
      const tags = this.shared.slice(-7).map((h) => {
        const [k, label] = this.winTag(h.outcome);
        const txt = k === 'x' ? this.shortOutcome(h.outcome) : label;
        return `<span class="rtag rtag--${k}" title="${esc(describeResult(this.slug, h.outcome))}">${esc(txt)}</span>`;
      }).join('');
      if (sum) sum.innerHTML = `<div class="rtags">${tags}</div><span class="hint">${this.shared.length}수 자동 기록</span>`;
      host.innerHTML = rows.map((h) => {
        const [k, label] = this.winTag(h.outcome);
        const mine = this.myRounds[h.no];
        const net = mine ? mine.net : null;
        return `<div class="lvrow">
          <span class="rtag rtag--${k}">${esc(k === 'x' ? this.shortOutcome(h.outcome) : label)}</span>
          <span>${esc(describeResult(this.slug, h.outcome))}</span>
          ${net === null ? `<b class="muted">#${String(h.no).slice(-4)}</b>` : `<b class="${outcomeKind(mine.payout, mine.bet)}">${net > 0 ? '+' : ''}${fmt(net)}</b>`}
        </div>`;
      }).join('');
      return;
    }

    if (sum) sum.innerHTML = rows.slice(0, 5).map((h) => `<span class="rtag ${h.net > 0 ? 'rtag--p' : h.net < 0 ? 'rtag--b' : 'rtag--e'}">${h.net > 0 ? '+' : h.net < 0 ? '-' : ''}${shortChips(Math.abs(h.net))}</span>`).join('');
    host.innerHTML = rows.map((h) => {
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
    clearInterval(this.livePoll);
    clearInterval(this.liveTick);
    this.wheel?.destroy?.();
  }

  /* ---------------- 수동 게임 공통 ---------------- */
  enterBetting() {
    this.phase = 'betting';
    this.setStatus('READY', '베팅 후 시작 버튼을 눌러 주세요');
    const round = this.q('[data-round]');
    if (round) round.textContent = 'PLACE YOUR BET';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '—';
    this.$$('[data-chip]').forEach((b) => { b.disabled = false; });
    const action = this.q('[data-action]');
    if (action) { action.disabled = false; action.textContent = this.cfg.actionLabel || 'START'; }
    const track = this.q('[data-track]');
    if (track) { track.classList.add('is-off'); const b = track.querySelector('i'); if (b) b.style.width = '0%'; }
  }

  beginRoundLoop() { /* 공유 라운드 게임은 startLive 로 진행 (하위 호환용) */ }
}

/* ============================================================
   바카라
   ============================================================ */
class BaccaratTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true, road: true,
      roadLetters: { a: 'P', b: 'B', t: 'T' },
      roadEntry: (r) => (r?.winner ? { w: r.winner === 'player' ? 'a' : r.winner === 'banker' ? 'b' : 't' } : null),
      pays: [
        ['플레이어', '2.00×'], ['뱅커', '1.95×'], ['타이', '9.00×'],
        ['플레이어 페어', '12.00×'], ['뱅커 페어', '12.00×'],
      ],
      tip: '페어는 그쪽 첫 두 장이 같은 숫자일 때 11:1(12배)로 지급됩니다. 타이에서 플레이어·뱅커 베팅은 반환됩니다.',
      stage: () => `
        <div class="bac2">
          <div class="bac2__table">
            <div class="bac2__watermark">EVO BACCARAT</div>
            <div class="bac2__side bac2__side--player">
              <div class="bac2__row">
                <span class="bac2__label">PLAYER</span>
                <span class="bac2__pair" data-pair="player" hidden>PAIR</span>
              </div>
              <div class="bac2__slots" data-cards="player" aria-label="플레이어 카드">
                <span class="bac2__slot"></span><span class="bac2__slot"></span><span class="bac2__slot"></span>
              </div>
              <div class="bac2__score" data-score="player">—</div>
            </div>
            <div class="bac2__mid"><span class="bac2__seal">R</span></div>
            <div class="bac2__side bac2__side--banker">
              <div class="bac2__row">
                <span class="bac2__label">BANKER</span>
                <span class="bac2__pair" data-pair="banker" hidden>PAIR</span>
              </div>
              <div class="bac2__slots" data-cards="banker" aria-label="뱅커 카드">
                <span class="bac2__slot"></span><span class="bac2__slot"></span><span class="bac2__slot"></span>
              </div>
              <div class="bac2__score" data-score="banker">—</div>
            </div>
          </div>
          <div class="bac2__zones">
            <button type="button" class="bz bz--player" data-bet-type="player" data-bet-label="플레이어">
              <span class="bz__name">플레이어<small>PLAYER</small></span>
              <span class="bz__odds">2.00×</span><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="bz bz--pair" data-bet-type="player_pair" data-bet-label="플레이어 페어">
              <span class="bz__name">플레이어 페어<small>PAIR · 11:1</small></span>
              <span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="bz bz--tie" data-bet-type="tie" data-bet-label="타이">
              <span class="bz__name">타이<small>TIE</small></span>
              <span class="bz__odds">9.00×</span><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="bz bz--pair" data-bet-type="banker_pair" data-bet-label="뱅커 페어">
              <span class="bz__name">뱅커 페어<small>PAIR · 11:1</small></span>
              <span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="bz bz--banker" data-bet-type="banker" data-bet-label="뱅커">
              <span class="bz__name">뱅커<small>BANKER</small></span>
              <span class="bz__odds">1.95×</span><span class="betspot" data-betspot></span>
            </button>
          </div>
        </div>`,
      clearStage(s) {
        ['player', 'banker'].forEach((k) => {
          const box = s.q(`[data-cards="${k}"]`);
          if (box) {
            [...box.querySelectorAll('.c3d')].forEach((c) => c.remove());
            box.classList.remove('is-dealt');
          }
          const sc = s.q(`[data-score="${k}"]`);
          if (sc) { sc.textContent = '—'; sc.classList.remove('is-pop', 'is-final'); }
          const pr = s.q(`[data-pair="${k}"]`);
          if (pr) { pr.hidden = true; pr.classList.remove('is-on'); }
        });
        s.$$('.bz').forEach((z) => z.classList.remove('is-win', 'is-lose'));
        s.revealed = { player: [], banker: [] };
      },
      async animate(s, res) {
        const r = res.result || {};
        const p = r.player_cards || [];
        const b = r.banker_cards || [];
        const pBox = s.q('[data-cards="player"]');
        const bBox = s.q('[data-cards="banker"]');
        s.revealed = { player: [], banker: [] };
        s.syncScore('player');
        s.syncScore('banker');

        const pSlots = [...pBox.querySelectorAll('.bac2__slot')];
        const bSlots = [...bBox.querySelectorAll('.bac2__slot')];

        // 1) 딜 순서: P1 → B1 → P2 → B2 → P3? → B3?
        const seq = [];
        const maxLen = Math.max(p.length, b.length);
        for (let i = 0; i < maxLen; i += 1) {
          if (p[i] !== undefined) seq.push({ side: 'player', i, card: p[i] });
          if (b[i] !== undefined) seq.push({ side: 'banker', i, card: b[i] });
        }
        // 2) 뒷면 배치 (고정 슬롯 → 카드끼리 겹치지 않음)
        for (const it of seq) {
          const slot = (it.side === 'player' ? pSlots : bSlots)[it.i];
          if (!slot) continue;
          slot.innerHTML = cardHTML(it.card, s.suitFor(it.side, it.i, it.card), { open: false, cls: 'is-dealt' });
          await s.wait(150);
        }
        await s.wait(180);

        // 3) 한 장씩 완전히 공개 → 그때마다 점수 갱신
        for (const it of seq) {
          const slot = (it.side === 'player' ? pSlots : bSlots)[it.i];
          const card = slot?.querySelector('.c3d');
          if (!card) continue;
          card.classList.add('c3d--open');
          await s.wait(540);
          s.revealed[it.side].push(it.card);
          s.syncScore(it.side);
          s.syncPair(it.side);
          await s.wait(120);
        }
        await s.wait(120);
        s.syncScore('player', true);
        s.syncScore('banker', true);

        s.q(`.bz--${r.winner}`)?.classList.add('is-win');
        s.$$('.bz').forEach((z) => {
          if (!z.classList.contains(`bz--${r.winner}`)) z.classList.add('is-lose');
        });
        if (r.player_pair) { s.q('[data-bet-type="player_pair"]')?.classList.remove('is-lose'); s.q('[data-bet-type="player_pair"]')?.classList.add('is-win'); }
        if (r.banker_pair) { s.q('[data-bet-type="banker_pair"]')?.classList.remove('is-lose'); s.q('[data-bet-type="banker_pair"]')?.classList.add('is-win'); }
      },
      resultText(res) {
        const r = res.result || {};
        const w = { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner] || '—';
        const pairs = [r.player_pair ? 'P페어' : '', r.banker_pair ? 'B페어' : ''].filter(Boolean).join(' · ');
        return `P ${r.player_total} : ${r.banker_total} B · ${w} 승${pairs ? ` · ${pairs}` : ''}`;
      },
    });
    this.revealed = { player: [], banker: [] };
    this.scoreEl = {};
  }

  syncScore(side, final = false) {
    const el = this.q(`[data-score="${side}"]`);
    if (!el) return;
    const cards = this.revealed?.[side] || [];
    const txt = cards.length ? String(bacTotal(cards)) : '—';
    if (el.textContent !== txt) {
      el.textContent = txt;
      el.classList.remove('is-pop');
      void el.offsetWidth;
      el.classList.add('is-pop');
    }
    el.classList.toggle('is-final', final);
  }

  syncPair(side) {
    const cards = this.revealed?.[side] || [];
    const badge = this.q(`[data-pair="${side}"]`);
    if (!badge || cards.length < 2) return;
    if (cards[0] === cards[1]) {
      badge.hidden = false;
      badge.classList.add('is-on');
    }
  }
}

/* ============================================================
   드래곤 타이거
   ============================================================ */
class DragonTigerTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true, road: true,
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
        await s.wait(360);
        const dc = dBox.firstElementChild;
        const tc = tBox.firstElementChild;
        if (dc) { dc.classList.add('c3d--open'); await s.wait(520); }
        if (tc) { tc.classList.add('c3d--open'); await s.wait(360); }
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
      live: true,
      pays: [['컬러 · 홀짝 · 하프', '2×'], ['더즌 · 컬럼', '3×'], ['숫자', '36×']],
      tip: '보드의 원하는 구역을 클릭할 때마다 칩이 쌓입니다. 여러 구역에 동시에 베팅할 수 있습니다.',
      stage: () => {
        const nums = Array.from({ length: 36 }, (_, i) => i + 1);
        const cell = (n) => `<button type="button" class="rl2__num is-small-zone ${rouletteColor(n)}" data-bet-type="number" data-bet-value="${n}" data-bet-label="숫자 ${n}">${n}<span class="betspot" data-betspot></span></button>`;
        return `
        <div class="rl2">
          <div class="rl2__wheel">
            <canvas width="600" height="600" aria-label="유러피언 룰렛 휠"></canvas>
            <div class="rl2__num-badge" data-number>—</div>
          </div>
          <div class="rl2__board">
            <div class="rl2__main">
              <button type="button" class="rl2__zero is-small-zone" data-bet-type="number" data-bet-value="0" data-bet-label="숫자 0">0<span class="betspot" data-betspot></span></button>
              <div class="rl2__nums">${nums.map(cell).join('')}</div>
              <div class="rl2__cols">
                ${[3, 2, 1].map((c) => `<button type="button" class="rl2__col is-small-zone" data-bet-type="column" data-bet-value="${c}" data-bet-label="${c}열">2:1<span class="betspot" data-betspot></span></button>`).join('')}
              </div>
            </div>
            <div class="rl2__dozens">
              ${[1, 2, 3].map((d) => `<button type="button" class="rl2__dozen is-small-zone" data-bet-type="dozen" data-bet-value="${d}" data-bet-label="${d}구간">${d === 1 ? '1st' : d === 2 ? '2nd' : '3rd'} 12<span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="rl2__outside">
              <button type="button" class="rl2__out is-small-zone" data-bet-type="half" data-bet-value="low" data-bet-label="1–18">1–18<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-small-zone" data-bet-type="parity" data-bet-value="even" data-bet-label="짝">EVEN<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-small-zone is-red" data-bet-type="color" data-bet-value="red" data-bet-label="레드">RED<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-small-zone is-black" data-bet-type="color" data-bet-value="black" data-bet-label="블랙">BLACK<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-small-zone" data-bet-type="parity" data-bet-value="odd" data-bet-label="홀">ODD<span class="betspot" data-betspot></span></button>
              <button type="button" class="rl2__out is-small-zone" data-bet-type="half" data-bet-value="high" data-bet-label="19–36">19–36<span class="betspot" data-betspot></span></button>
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
        await s.wait(400);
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
      live: true,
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
              <button type="button" class="sbz is-big is-small-zone" data-bet-type="big" data-bet-label="빅">빅<small>11–17 · 2×</small><span class="betspot" data-betspot></span></button>
              <button type="button" class="sbz is-big is-small-zone" data-bet-type="small" data-bet-label="스몰">스몰<small>4–10 · 2×</small><span class="betspot" data-betspot></span></button>
              <button type="button" class="sbz is-small-zone" data-bet-type="odd" data-bet-label="홀">홀<small>2×</small><span class="betspot" data-betspot></span></button>
              <button type="button" class="sbz is-small-zone" data-bet-type="even" data-bet-label="짝">짝<small>2×</small><span class="betspot" data-betspot></span></button>
            </div>
            <div class="sb2__lbl">합계 TOTAL</div>
            <div class="sb2__row sb2__row--7">
              ${[4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="sbz is-small-zone" data-bet-type="sum" data-bet-value="${n}" data-bet-label="합계 ${n}">${n}<small>${sumOdds(n)}×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="sb2__row sb2__row--7">
              ${[11, 12, 13, 14, 15, 16, 17].map((n) => `<button type="button" class="sbz is-small-zone" data-bet-type="sum" data-bet-value="${n}" data-bet-label="합계 ${n}">${n}<small>${sumOdds(n)}×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="sb2__lbl">트리플 TRIPLE</div>
            <div class="sb2__row sb2__row--7">
              <button type="button" class="sbz is-small-zone" data-bet-type="any_triple" data-bet-label="애니 트리플">ANY<small>31×</small><span class="betspot" data-betspot></span></button>
              ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="sbz is-small-zone" data-bet-type="specific_triple" data-bet-value="${n}-${n}-${n}" data-bet-label="${n} 트리플">${n}${n}${n}<small>181×</small><span class="betspot" data-betspot></span></button>`).join('')}
            </div>
            <div class="sb2__lbl">싱글 SINGLE</div>
            <div class="sb2__row sb2__row--6">
              ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="sbz is-small-zone" data-bet-type="single" data-bet-value="${n}" data-bet-label="싱글 ${n}">${n}<small>2~4×</small><span class="betspot" data-betspot></span></button>`).join('')}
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
        await s.wait(720);
        for (let i = 0; i < 3; i += 1) {
          els[i].querySelector('.die2__face').innerHTML = pipHTML(dice[i]);
          els[i].classList.add('is-locked');
          await s.wait(220);
        }
        clearInterval(spin);
        await s.wait(160);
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
      live: true,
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
        await s.wait(500);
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
          <svg class="bj2__arc" viewBox="0 0 800 460" preserveAspectRatio="none" aria-hidden="true">
            <path class="bj2__arc-band" d="M -40 20 C 170 470 630 470 840 20" />
            <path class="bj2__arc-dash" d="M -40 52 C 172 492 628 492 840 52" />
          </svg>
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
    const round = this.q('[data-round]');
    if (round) round.textContent = 'MAKE YOUR BET';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '—';
    const track = this.q('[data-track]');
    if (track) { track.classList.add('is-off'); const bar = track.querySelector('i'); if (bar) bar.style.width = '0%'; }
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

  playerCards() { return [...(this.q('[data-bj-cards="player"]')?.querySelectorAll('.c3d') || [])]; }

  /** 화면에 공개된 카드만으로 점수 계산 (미공개 카드 점수 노출 금지) */
  syncBjTotals({ dealerFinal = false } = {}) {
    const pc = this.playerCards().map((c) => Number(c.dataset.rank));
    const dc = [...(this.q('[data-bj-cards="dealer"]')?.querySelectorAll('.c3d') || [])]
      .filter((c) => c.classList.contains('c3d--open'))
      .map((c) => Number(c.dataset.rank));
    const pEl = this.q('[data-bj-total="player"]');
    const dEl = this.q('[data-bj-total="dealer"]');
    if (pEl) pEl.textContent = pc.length ? String(bjTotal(pc)) : '—';
    if (dEl) {
      const hidden = [...(this.q('[data-bj-cards="dealer"]')?.querySelectorAll('.c3d') || [])].some((c) => !c.classList.contains('c3d--open'));
      dEl.textContent = dc.length ? `${bjTotal(dc)}${hidden ? '+' : ''}` : '—';
      if (dealerFinal) dEl.textContent = String(bjTotal(dc));
    }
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
    pc.forEach((c, i) => pBox.insertAdjacentHTML('beforeend', cardHTML(c, this.suitFor('player', i, c), { open: true, cls: 'is-dealt' })));
    dc.forEach((c, i) => {
      const hidden = hand.dealer_hidden && i > 0;
      dBox.insertAdjacentHTML('beforeend', cardHTML(c, this.suitFor('dealer', i, c), { open: !hidden, cls: 'is-dealt' }));
      const el = dBox.lastElementChild;
      if (el) el.dataset.rank = String(c);
    });
    if (hand.dealer_hidden && dc.length === 1) {
      dBox.insertAdjacentHTML('beforeend', cardHTML(10, 's', { open: false, cls: 'is-dealt' }));
      const el = dBox.lastElementChild;
      if (el) el.dataset.rank = '';
    }
    pBox.querySelectorAll('.c3d').forEach((el, i) => { el.dataset.rank = String(pc[i]); });
    this.syncBjTotals();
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

  async cardInto(box, card, suitIdx, { open = true } = {}) {
    box.insertAdjacentHTML('beforeend', cardHTML(card, this.suitFor(box.dataset.bjCards, suitIdx, card), { open: false, cls: 'is-dealt' }));
    const el = box.lastElementChild;
    if (el) el.dataset.rank = String(card);
    await this.wait(190);
    if (open) {
      el?.classList.add('c3d--open');
      await this.wait(560);
    }
    return el;
  }

  async dealBj(hand, status) {
    const dBox = this.q('[data-bj-cards="dealer"]');
    const pBox = this.q('[data-bj-cards="player"]');
    dBox.innerHTML = '';
    pBox.innerHTML = '';
    const dc = hand.dealer_cards || [];
    const pc = hand.player_cards || [];
    // P1 → 딜러 오픈 → P2 → 딜러 홀카드(뒷면) — 한 장씩 공개하며 점수 갱신
    await this.cardInto(pBox, pc[0], 0);
    this.syncBjTotals();
    await this.cardInto(dBox, dc[0], 0);
    this.syncBjTotals();
    if (pc[1] !== undefined) { await this.cardInto(pBox, pc[1], 1); this.syncBjTotals(); }
    if (dc[1] !== undefined) {
      await this.cardInto(dBox, dc[1], 1, { open: status === 'settled' });
    } else if (status === 'playing') {
      dBox.insertAdjacentHTML('beforeend', cardHTML(10, 's', { open: false, cls: 'is-dealt' }));
      const el = dBox.lastElementChild;
      if (el) el.dataset.rank = '';
    }
    await this.wait(260);
    this.syncBjTotals();
    if (status === 'settled') {
      dBox.querySelectorAll('.c3d').forEach((c) => c.classList.add('c3d--open'));
      await this.wait(420);
      this.syncBjTotals({ dealerFinal: true });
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
        pBox.insertAdjacentHTML('beforeend', cardHTML(cards[i], this.suitFor('player', i, cards[i]), { open: false, cls: 'is-dealt' }));
        const el = pBox.lastElementChild;
        if (el) el.dataset.rank = String(cards[i]);
        await this.wait(180);
        el?.classList.add('c3d--open');
        await this.wait(560);
        this.syncBjTotals();
      }
      this.bj = res.hand;
      if (res.status === 'settled') {
        await this.wait(180);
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
      const hole = rendered[1];
      if (!hole.classList.contains('c3d--open')) {
        const tmp = document.createElement('div');
        tmp.innerHTML = cardHTML(cards[1], this.suitFor('dealer', 1, cards[1]), { open: false });
        const fresh = tmp.firstElementChild;
        fresh.dataset.rank = String(cards[1]);
        fresh.classList.add('is-dealt');
        hole.replaceWith(fresh);
        rendered = [...dBox.querySelectorAll('.c3d')];
        await this.wait(150);
        fresh.classList.add('c3d--open');
        await this.wait(560);              // 카드가 완전히 뒤집힌 뒤 점수 갱신
        this.syncBjTotals();
        await this.wait(160);
      }
    }
    for (let i = rendered.length; i < cards.length; i += 1) {
      dBox.insertAdjacentHTML('beforeend', cardHTML(cards[i], this.suitFor('dealer', i, cards[i]), { open: false, cls: 'is-dealt' }));
      const el = dBox.lastElementChild;
      if (el) el.dataset.rank = String(cards[i]);
      await this.wait(320);
      el?.classList.add('c3d--open');
      await this.wait(560);                // 공개 완료 → 딜러 점수 즉시 반영
      this.syncBjTotals();
      await this.wait(140);
    }
    this.syncBjTotals({ dealerFinal: true });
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
    if (el) { el.hidden = true; el.innerHTML = ''; el.className = 'lv__result'; }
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
