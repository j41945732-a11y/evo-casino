/* EVO CASINO · 라이브 테이블 게임 (v4)
   - 공통 칩: 실제 카지노 칩 색상(1K 파랑 · 5K 빨강 · 10K 초록 · 50K 보라 · 100K 검정 · 500K 금색)
     칩 위에 금액을 찍고, 같은 구역 반복 베팅은 자동 합산 → 상위 칩으로 표시.
   - 서버 공유 라운드(evo_live_rounds): 베팅이 없어도 라운드가 돌고, 모든 접속자가
     같은 타이머·같은 결과를 본다. 그림장은 서버 기록으로 복원된다.
   - 바카라: 카드 겹침 없이 고정 슬롯, 한 장씩 3D 플립, 공개된 카드만으로 실시간 점수.
     플레이어/뱅커 페어 베팅(11:1) 포함.
   - 블랙잭: 딜러 상단 · 플레이어 하단의 U자 테이블 아크, 카드 공개와 점수 동기화. */

import { api } from './api.js?v=202612371';
import {
  fmt, shortChips, icons, toast, randKey, esc, describeResult, outcomeKind, rankLabel, slotKo, segmentKo, openModal, dtShort,
} from './ui.js?v=202612371';
import {
  rouletteColor, ROULETTE_ORDER, ROULETTE_RED, symbolSVG, dealerSilhouette, dealerPortrait,
} from './art.js?v=202612371';
import { sound } from './sound.js?v=202612371';
import { cardHTML as realCard, lightningCardHTML } from './cards.js?v=202612371';
import { roomCrowd, roomsFor } from './rooms.js?v=202612371';
import { historyDetailHTML, bindHistoryDetail } from './history-detail.js?v=202612371';

/* ≡ 메뉴 바텀 시트 아이콘 — 아이콘 세트에 없는 두 개(채팅·지원)와 ⇅ */
const sheetIco = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const SHEET_ICO = {
  chat: sheetIco('<path d="M4.2 6.6A2.4 2.4 0 0 1 6.6 4.2h10.8a2.4 2.4 0 0 1 2.4 2.4v7.2a2.4 2.4 0 0 1-2.4 2.4H10l-4.4 3.2v-3.2H6.6a2.4 2.4 0 0 1-2.4-2.4Z"/><path d="M8.4 9.4h7.2M8.4 12.4h4.6"/>'),
  support: sheetIco('<path d="M5 13.4V12a7 7 0 0 1 14 0v1.4"/><rect x="2.8" y="12.6" width="4" height="6.4" rx="2"/><rect x="17.2" y="12.6" width="4" height="6.4" rx="2"/><path d="M19.2 19c0 1.6-1.6 2.4-4 2.4"/>'),
  help: sheetIco('<circle cx="12" cy="12" r="8.6"/><path d="M9.7 9.3a2.4 2.4 0 1 1 3.6 2.1c-.7.4-1.2.9-1.2 1.8v.4"/><circle cx="12" cy="16.6" r="1" fill="currentColor" stroke="none"/>'),
  updown: sheetIco('<path d="M8.4 20V4.6M5.2 7.8 8.4 4.6l3.2 3.2"/><path d="M15.6 4v15.4M12.4 16.2l3.2 3.2 3.2-3.2"/>'),
};

/* 게임 기록 시트용 — 영문 게임명 · 한국식 날짜/시각 */
const GAME_EN_NAME = {
  baccarat: 'Baccarat', roulette: 'Roulette', blackjack: 'Blackjack', sicbo: 'Super Sic Bo',
  'dragon-tiger': 'Dragon Tiger', slots: 'Slots', 'crazy-time': 'Crazy Time', 'coin-flip': 'Coin Flip',
  'lightning-roulette': 'Lightning Roulette', 'lightning-baccarat': 'Lightning Baccarat',
  'xxxtreme-baccarat': 'XXXtreme Lightning Baccarat', 'lightning-dragon-tiger': 'Lightning Dragon Tiger',
  'race-track': 'Race Track',
};
const KO_DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const pad2 = (n) => String(n).padStart(2, '0');
function historyClock(d) {
  const h = d.getHours();
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function historyDay(d) {
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${KO_DAYS[d.getDay()]}요일`;
}
function historyFullDate(d) {
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. ${historyClock(d)}`;
}

/* 베팅 마감 여유: 서버 closes_at 2초 전에 베팅을 잠그고 그 즉시 제출한다.
   (0.0초까지 기다리면 네트워크 지연·시계 오차로 round_closed 가 발생한다) */
const LOCK_MS = 1200;   // 마감 1.2초 전에 잠그고 제출한다(서버 round_closed 를 피할 최소 여유)

/* ============================================================
   공용 헬퍼
   ============================================================ */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SUITS = ['s', 'h', 'd', 'c'];
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED_SUIT = new Set(['h', 'd']);
const catLabel = (c) => ({ table: '테이블 게임', slot: '슬롯', live: '라이브 스타일 게임', arcade: '게임쇼 · 아케이드' }[c] || c);

/** 크레이지 타임 구간별 서버 지급 배율 (evo-api /play 결과의 payout÷bet 과 일치) */
const CRAZY_MULT = { '1x': 2, '2x': 3, '5x': 6, '10x': 11, cash_hunt: 20, coin_flip: 15, pachinko: 25, loss: 0 };
const CRAZY_BONUS = new Set(['cash_hunt', 'coin_flip', 'pachinko', 'crazy_time']);

/* 공용 플레이 카드 (일반 바카라 카드와 같은 디자인)
   - 흰 바탕 · 얇은 이중 테두리 · 좌상단/우하단 인덱스 · 가운데 큰 무늬
   - 모든 카드 게임(일반 바카라 .pcard · 드래곤 타이거 · 블랙잭 · XXXtreme/LDT .rc)이 같은 모양을 쓴다. */
function cardHTML(rank, suit = 's', { open = false, delay = 0, cls = '' } = {}) {
  const red = RED_SUIT.has(suit);
  const rk = rankLabel(rank);
  const sy = SUIT[suit];
  const corner = `<span class="c3d__corner"><b>${rk}</b><i>${sy}</i></span>`;
  return `<div class="c3d ${open ? 'c3d--open' : ''} ${cls}" style="--cd:${delay}ms">
    <div class="c3d__in">
      <div class="c3d__face c3d__back"></div>
      <div class="c3d__face c3d__front ${red ? 'is-red' : ''}">
        ${corner}
        <span class="c3d__s">${sy}</span>
        <span class="c3d__corner c3d__corner--br"><b>${rk}</b><i>${sy}</i></span>
      </div>
    </div>
  </div>`;
}

/* 까기(필) 카드 — 바카라 전용.
   슈에서 날아와 슬롯에 놓인 뒤, 뒷면이 모서리에서 대각선으로 벗겨지며 앞면이 드러난다.
   (뒷면 .pcard__back 은 clip-path 로 잘리고, 접힌 모서리 .pcard__curl 이 종이 느낌을 만든다) */
function peelCardHTML(rank, suit = 's', { cls = '' } = {}) {
  const red = RED_SUIT.has(suit);
  const corner = `<span class="pcard__corner"><b>${rankLabel(rank)}</b><i>${SUIT[suit]}</i></span>`;
  return `<div class="pcard ${cls}">
    <div class="pcard__face${red ? ' is-red' : ''}">
      ${corner}
      <span class="pcard__pip">${SUIT[suit]}</span>
      <span class="pcard__corner pcard__corner--br"><b>${rankLabel(rank)}</b><i>${SUIT[suit]}</i></span>
    </div>
    <div class="pcard__back"></div>
    <span class="pcard__curl"></span>
  </div>`;
}

const pipHTML = (v) => {
  const map = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const on = new Set(map[v] || []);
  return Array.from({ length: 9 }, (_, i) => `<i class="${on.has(i) ? 'pip' : ''}"></i>`).join('');
};

const diceHTML = (v) => `<div class="die2"><div class="die2__face">${pipHTML(v)}</div></div>`;

/** 최근 결과 배열 → 흐름 막대 데이터(실제 서버 기록만 사용) */
function trendFrom(outcomes, pick, parts) {
  const counts = {};
  for (const o of outcomes || []) {
    const k = pick(o);
    if (k) counts[k] = (counts[k] || 0) + 1;
  }
  return parts.map(([k, label, color]) => ({ label, color, n: counts[k] || 0 }));
}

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
            : v >= 500 ? 'c500'
              : v >= 400 ? 'c400' : 'c100');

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
  constructor(host, { letters = { a: 'P', b: 'B', t: 'T' }, rows = 6, classes = null } = {}) {
    this.host = host;
    this.letters = letters;
    this.rows = rows;
    this.classes = classes;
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
    const cls = (w) => (this.classes?.[w] || (w === 'a' ? 'is-a' : w === 'b' ? 'is-b' : 'is-t'));
    const cell = (item) => {
      if (!item) return '<span class="road__cell"></span>';
      return `<span class="road__cell ${cls(item.w)}${item.ties ? ' has-tie' : ''}">${this.letters[item.w] || ''}${item.ties > 1 ? `<i>${item.ties}</i>` : ''}</span>`;
    };
    let big = '';
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < nCols; c += 1) big += cell(cols[c] && cols[c][r]);
    }
    const bead = this.entries.slice(-72).map((e) => `<span class="road__cell ${cls(e.w)}">${this.letters[e.w] || ''}</span>`).join('');

    this.host.innerHTML = `
      <div class="road">
        <div class="road__hd"><span>BIG ROAD</span><b>${cols.length}열 · ${this.entries.filter((e) => e.w !== 't').length}수</b></div>
        <div class="road__scroll" data-road-scroll>
          <div class="road__grid" style="grid-template-columns:repeat(${nCols},var(--rc))">${big}</div>
        </div>
        <div class="road__hd"><span>BEAD PLATE</span><b>${this.entries.length}수</b></div>
        <div class="road__scroll" data-bead-scroll>
          <div class="road__beadwrap"><div class="road__bead">${bead || '<span class="road__empty">아직 기록이 없습니다</span>'}</div></div>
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

/* Evolution Crazy Time — 54칸: 1×21 · 2×13 · 5×7 · 10×4 · Coin Flip 4 · Cash Hunt 2 · Pachinko 2 · Crazy Time 1 */
const CRAZY_COUNTS = { '1x': 21, '2x': 13, '5x': 7, '10x': 4, coin_flip: 4, cash_hunt: 2, pachinko: 2, crazy_time: 1 };
const CRAZY_COLOR = {
  '1x': '#8B5CF6', '2x': '#22C55E', '5x': '#F59E0B', '10x': '#EF4444',
  coin_flip: '#EC4899', cash_hunt: '#06B6D4', pachinko: '#EAB308', crazy_time: '#F6E3A3',
};
const CRAZY_LABEL = { '1x': '1x', '2x': '2x', '5x': '5x', '10x': '10x', coin_flip: 'COIN', cash_hunt: 'CASH', pachinko: 'PACH', crazy_time: 'CRAZY' };
const CRAZY_SEGMENTS = (() => {
  const bonusAt = { 5: 'coin_flip', 11: 'cash_hunt', 17: 'coin_flip', 24: 'pachinko', 31: 'coin_flip', 38: 'crazy_time', 43: 'cash_hunt', 48: 'pachinko', 51: 'coin_flip' };
  /* 숫자 45칸 = 1×21 · 2×13 · 5×7 · 10×4 — 같은 숫자가 몰리지 않게 고르게 섞는다
     (가중 라운드로빈: 남은 비율이 가장 높은 숫자를, 직전 숫자와 다르게 고른다) */
  const left = { '1x': 21, '2x': 13, '5x': 7, '10x': 4 };
  const seq = [];
  let last = null;
  while (seq.length < 45) {
    let pick = null;
    let best = -1;
    for (const k of Object.keys(left)) {
      if (left[k] <= 0 || k === last) continue;
      const score = (left[k] * 45) / ({ '1x': 21, '2x': 13, '5x': 7, '10x': 4 })[k];
      if (score > best) { best = score; pick = k; }
    }
    if (!pick) pick = Object.keys(left).find((k) => left[k] > 0) || '1x';
    seq.push(pick);
    left[pick] -= 1;
    last = pick;
  }
  const out = [];
  let n = 0;
  for (let slot = 0; slot < 54; slot += 1) {
    const b = bonusAt[slot];
    const key = b || seq[n++] || '1x';
    out.push({ key, label: CRAZY_LABEL[key], color: CRAZY_COLOR[key] });
  }
  return out;
})();

class SegmentWheel {
  constructor(canvas, segments, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.segments = segments;
    this.opts = opts;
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
      ctx.textAlign = 'center'; ctx.fillStyle = this.opts.labelColor || (segments[i].key === 'loss' ? '#F6E3A3' : '#0B0710');
      ctx.font = `700 ${Math.max(5, r * (this.opts.labelScale || (segments.length > 20 ? 0.032 : 0.056)))}px Georgia, serif`;
      ctx.fillText(segments[i].label, r * (this.opts.labelRadius || 0.66), 3.4); ctx.restore();
    }
    const hub = ctx.createRadialGradient(cx - 8, cy - 10, 2, cx, cy, r * 0.28);
    hub.addColorStop(0, '#2A1F4E'); hub.addColorStop(1, '#0A0712');
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(208,169,75,.65)'; ctx.stroke();
    ctx.fillStyle = '#F6E3A3'; ctx.textAlign = 'center';
    const hubTxt = this.opts.hub || 'EVO';
    ctx.font = `700 ${Math.max(9, r * (hubTxt.length > 4 ? 0.06 : 0.07))}px Georgia, serif`;
    ctx.fillText(hubTxt, cx, cy + 4);
  }
  async spinToIndex(index) {
    return this._spin(Math.max(0, Math.min(this.segments.length - 1, Number(index) || 0)));
  }
  async spinTo(key) {
    const found = this.segments.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
    const i = found.length ? found[Math.floor(Math.random() * found.length)] : 0;
    return this._spin(i);
  }
  async _spin(i) {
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
/* ---------------- 양방(반대편 동시) 베팅 금지 --------------
   한 라운드에서 서로 반대인 두 구역에 동시에 칩을 올릴 수 없다(예: 플레이어+뱅커).
   사이드 베팅(타이·페어·보너스·수티드 타이 등)과의 조합은 그대로 허용한다.
   같은 규칙을 서버(evo-api → SQL RPC)도 다시 검사해 상충 구역이 오면
   400 opposite_bet_not_allowed 로 거절한다 — 화면을 우회해도 정산되지 않는다. */
const OPPOSITE_PAIRS = {
  baccarat: [['player|', 'banker|']],
  'lightning-baccarat': [['player|', 'banker|']],
  'xxxtreme-baccarat': [['player|', 'banker|']],
  'dragon-tiger': [['dragon|', 'tiger|'], ['even|', 'odd|']],
  'lightning-dragon-tiger': [['dragon|', 'tiger|']],
  roulette: [['color|red', 'color|black'], ['parity|even', 'parity|odd'], ['half|low', 'half|high']],
  'lightning-roulette': [['color|red', 'color|black'], ['parity|even', 'parity|odd'], ['half|low', 'half|high']],
  sicbo: [['big|', 'small|'], ['odd|', 'even|']],
  'coin-flip': [['heads|', 'tails|']],
};
const OPPOSITE_MSG = '양방 베팅은 불가능합니다';

class TableBase {
  constructor(ctx, game, cfg) {
    this.ctx = ctx;
    this.game = game;
    this.slug = game.slug;
    this.cfg = cfg;
    this.live = !!cfg.live;
    /* 룸 목록(테이블 탭) */
    cfg.rooms = roomsFor(game.slug);
    /* 룸(테이블) — 라우팅과 한도·테마만 나누고, 서버에는 기본 게임 slug 로 보낸다 */
    this.room = ctx.room || {
      no: '01', name: game.name, sub: '', min: game.min_bet, max: game.max_bet, accent: null,
    };
    this.roomAccent = this.room.accent || '';
    const serverMin = Number(game.min_bet) || 100;
    const serverMax = Number(game.max_bet) || 1000000;
    /* 최소·최대는 항상 서버(game 설정)가 기준 — 관리자 설정 변경이 그대로 적용된다 */
    this.min = serverMin;
    this.max = Math.max(serverMin, Math.min(serverMax, Number(this.room.max) || serverMax));
    this.pace = this.room.pace === 'fast' ? 0.55 : 1;
    /* 칩 선택줄 — 기본 액면 + 이 테이블 최소 금액 칩을 반드시 포함(중복 제거 · 오름차순) */
    const base = [100, 400, 500, 1000, 5000, 10000, 50000, 100000, 500000];
    const minChip = Math.max(1, Math.min(this.max, Math.round(serverMin)));
    const roomMinChip = Math.max(1, Math.min(this.max, Math.round(Number(this.room.min) || serverMin)));
    const list = [...new Set([...base, minChip, roomMinChip])]
      .filter((c) => c >= this.min && c <= this.max)
      .sort((a, b) => a - b);
    this.chips = list.length ? list : [Math.min(this.max, Math.max(1, this.min))];
    /* 기본 선택 = 이 방에서 실제로 받는 최소 금액과 같은 칩 */
    this.chip = this.chips.includes(minChip) ? minChip : this.chips[0];
    this.bets = new Map();        // key -> {type, value, label, amount}
    this.order = [];              // [{key, amount}]
    this.lastBets = null;         // 직전에 서버로 보낸 베팅(재베팅용)
    this.rebetLoaded = false;     // 서버에서 직전 라운드 베팅을 불러왔는지
    this.rebetServerTotal = 0;
    this.phase = 'idle';          // betting | locked | closed | playing | result | settled
    this.roundId = 0;
    this.timer = null;
    this.destroyed = false;
    this.pending = null;
    this.shared = [];             // 서버 공유 라운드 결과 [{no, outcome}]
    this.myRounds = {};           // round_no -> {net, bet, payout}
    this.roadUpTo = null;         // 그림장에 반영된 마지막 라운드(카드 공개 연출이 끝난 뒤에만 올린다)
    this.shoe = null;            // 바카라 슈 상태 {no, used, remaining, total, cut}
    this.betOrigin = '';          // '' | 'rebet'
    this.road = null;
    this.wheel = null;
    this.roundNo = null;
    this.shownRound = null;
    this.pendingBalance = null;   // 서버가 정산한 잔고 — 결과 공개 뒤에 화면에 반영
    this.settled = null;          // 이번 라운드 정산 {net, bet, payout, round}
    this.lastSettle = null;       // 지난 게임 정산(서버 기록에서 읽거나 방금 정산한 값)
    this.clockSkew = 0;
    this.closesAt = 0;
  }

  q(sel) { return this.host?.querySelector(sel) || null; }
  $$(sel) { return this.host ? [...this.host.querySelectorAll(sel)] : []; }
  /* 애니메이션 대기 — 빠른 테이블은 연출을 짧게 */
  wait(ms) { return wait(Math.max(60, Math.round(ms * this.pace))); }
  /* 회전·릴 틱 사운드 루프 */
  tickLoop(ms = 80) {
    const id = setInterval(() => sound.tick(), Math.max(50, Math.round(ms * this.pace)));
    return () => clearInterval(id);
  }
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
      this.road = new RoadBoard(this.q('[data-road]'), { letters: this.cfg.roadLetters, classes: this.cfg.roadClasses });
      this.road.render();
    }
    this.cfg.init?.(this);
    this.loadServerRebet();
    this.renderTotal();
    this.renderRecent();
    this.renderTrend();
    this.renderPlayers(null);
    if (this.live) {
      this.startLive();
    } else {
      this.loadPersonalHistory();
      if (this.cfg.auto) this.beginRoundLoop(); else this.enterBetting();
    }
  }

  /* 룸 이동 탭 (바카라·블랙잭·슬롯처럼 테이블이 여러 개인 게임) */
  roomTabsHTML() {
    const list = this.cfg.rooms || [];
    if (list.length < 2) return '';
    return `<div class="roomtabs" role="group" aria-label="테이블 선택">
      ${list.map((r) => `<a class="roomtab${r.id === this.room.id ? ' is-on' : ''}" href="#/game/${esc(this.slug)}/${esc(r.id)}" ${r.id === this.room.id ? 'aria-current="page"' : ''}>
        <span class="roomtab__no">T${esc(r.no)}</span><span class="roomtab__nm">${esc(r.name)}</span>
      </a>`).join('')}
    </div>`;
  }

  /* ============================================================
     베팅 칩 · 컨트롤 바 (전 게임 공통 — 바카라와 같은 시스템)
       좌: 로비 · 실행 취소 / 중앙: 겹침 칩 스택 → 1K~500K 칩 팝업
       우: ×2 · ≡ 메뉴 / 하단: 총 베팅금·잔고 + 테이블명·한도
     ============================================================ */
  chipMenuHTML() {
    return this.chips.map((c) => `<button type="button" class="chipopt" data-chip="${c}" aria-pressed="${c === this.chip}" aria-label="${fmt(c)} 칩">
      <span class="cchip cchip--${chipKey(c)}"><b>${shortChips(c)}</b></span></button>`).join('');
  }

  controlHTML() {
    const room = this.room || {};
    const name = room.name || this.game.name;
    const no = room.no || '01';
    return `
      <div class="gdock">
        ${this.cfg.auto === false && !this.cfg.live
    ? `<button type="button" class="gact" data-action>${esc(this.cfg.actionLabel || 'START')}</button>` : ''}
        <section class="gctl" aria-label="베팅 도구">
          <div class="ggrp">
            <a class="cbtn" href="#/lobby" aria-label="로비로">${icons.home}</a>
            <span class="clabel">실행 취소하다</span>
            <button type="button" class="cbtn" data-undo aria-label="직전 베팅 취소">${icons.undo}</button>
          </div>
          <div class="gchipwrap">
            <div class="gchipmenu" data-chipmenu hidden role="group" aria-label="칩 선택">${this.chipMenuHTML()}</div>
            <button type="button" class="gstack" data-chipstack aria-haspopup="true" aria-expanded="false" aria-label="칩 선택하기">
              <span data-stackface></span>
            </button>
          </div>
          <div class="ggrp ggrp--r">
            <button type="button" class="cbtn cbtn--x2" data-rebet-x2 aria-label="현재 베팅 2배 또는 이전 라운드 동일 베팅"><b data-redouble>×2</b></button>
            <span class="clabel" data-redouble-cap>2배로 하다</span>
            <button type="button" class="cbtn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">${icons.menu}</button>
          </div>
        </section>
        <section class="gfoot" aria-label="베팅 현황">
          <div class="gfoot-l">
            <span class="gline"><em>총 베팅금</em><b data-total>₩0</b><small data-betcount></small></span>
            <span class="gline"><em>잔고</em><b data-bal>₩0</b></span>
          </div>
          <div class="gfoot-r">
            <span class="gno" data-roundno>#—</span>
            <span class="gtb"><b>${esc(name)} ${esc(no)}</b><em>₩${fmt(this.min)} – ${fmt(this.max)}</em></span>
          </div>
        </section>
        ${this.menuHTML()}
      </div>`;
  }

  menuHTML() {
    return `<div class="lvctl__menu" data-tablemenu hidden role="menu" aria-label="테이블 메뉴">
      <div class="mrow">TABLE MENU</div>
      <a href="#/lobby" role="menuitem">${icons.home} 홈 <span class="mhint">로비로</span></a>
      <button type="button" role="menuitem" data-m-history>${icons.history} 배팅기록</button>
      <button type="button" role="menuitem" data-m-rules>${icons.info} 게임 방식</button>
      <hr>
      <button type="button" role="menuitem" data-rebet>${icons.refresh} 재베팅</button>
      <button type="button" role="menuitem" data-clear>${icons.x} 베팅 초기화</button>
      <button type="button" role="menuitem" data-snd>${sound.muted ? icons.soundOff : icons.soundOn} 사운드 <span data-sndstate>${sound.muted ? '꺼짐' : '켜짐'}</span></button>
    </div>`;
  }

  /* ============================================================
     ≡ 메뉴 바텀 시트 (v20.1 · 모든 게임 공용)
       화면 아래에서 190ms 로 올라오고, 시트 안에서
       메뉴 → 게임 기록 목록 → 게임 세부정보 로 전환한다.
     ============================================================ */
  openSheet() {
    document.querySelectorAll('[data-tsheet]').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'tsheet';
    el.setAttribute('data-tsheet', '');
    el.innerHTML = `
      <button type="button" class="tsheet__scrim" data-tsheet-close aria-label="메뉴 닫기" tabindex="-1"></button>
      <section class="tsheet__panel" role="dialog" aria-modal="true" aria-label="테이블 메뉴">
        <span class="tsheet__grip" aria-hidden="true"></span>
        <div class="tsheet__views" data-sheet-views></div>
      </section>`;
    document.body.appendChild(el);
    document.body.classList.add('is-locked');
    const panel = el.querySelector('.tsheet__panel');
    const views = el.querySelector('[data-sheet-views]');
    let cur = 'menu';

    const close = () => {
      if (!el.isConnected) return;
      el.classList.remove('is-open');
      document.body.classList.remove('is-locked');
      document.removeEventListener('keydown', onKey);
      this.q('[data-menu]')?.setAttribute('aria-expanded', 'false');
      setTimeout(() => el.remove(), 220);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
    /* X · 백드롭 닫기 — 시트 안쪽 화면(메뉴/목록/세부)을 다시 그려도 항상 동작하도록 위임한다.
       (기존에는 메뉴 화면의 X 가 그려진 뒤 핸들러가 붙지 않아 눌러도 닫히지 않았다) */
    el.addEventListener('click', (e) => {
      const hit = e.target.closest?.('[data-tsheet-close]');
      if (hit) { e.preventDefault(); close(); }
    });

    const openList = async () => {
      paint('list', { loading: true });
      await this.loadHistoryRows();
      if (el.isConnected) paint('list');
    };
    const sheet = {
      close,
      view: (name) => (name === 'list' ? openList() : paint(name)),
      list: openList,
    };
    this._sheet = sheet;

    const paint = (name, opts = {}) => {
      cur = name;
      panel.classList.toggle('tsheet__panel--tall', name !== 'menu');
      let html = '';
      if (name === 'menu') html = this.sheetMenuHTML();
      else if (name === 'list') html = this.sheetHistoryListHTML(opts);
      else html = this.sheetHistoryDetailHTML();
      views.innerHTML = `<div class="tsheet__view tsheet__view--in" data-sheet-view="${name}">${html}</div>`;
      views.scrollTop = 0;

      if (name === 'menu') {
        views.querySelector('[data-sheet-snd]')?.addEventListener('click', (e) => {
          const btn = e.currentTarget;
          const muted = sound.toggle();
          if (!muted) sound.click();
          btn.innerHTML = muted ? icons.soundOff : icons.soundOn;
          btn.classList.toggle('is-off', muted);
          btn.setAttribute('aria-pressed', String(!muted));
          btn.setAttribute('aria-label', `사운드 ${muted ? '켜기' : '끄기'}`);
          toast(muted ? '사운드를 껐습니다.' : '사운드를 켰습니다.', { type: 'info', timeout: 1300 });
        });
        views.querySelectorAll('[data-sheet-act]').forEach((b) => b.addEventListener('click', () => {
          const act = b.dataset.sheetAct;
          sound.click();
          if (act === 'lobby') { close(); location.hash = '#/lobby'; return; }
          if (act === 'history') { openList(); return; }
          close();
          if (act === 'rules') this.openRulesSheet();
          else if (act === 'pays') this.openPayLimitSheet();
          else if (act === 'settings') this.openSheetSettings();
          else if (act === 'support') this.openSupportSheet();
          else if (act === 'chat') this.openChatSheet();
        }));
      } else {
        views.querySelectorAll('[data-sheet-back]').forEach((b) => b.addEventListener('click', () => {
          sound.click();
          paint(b.dataset.sheetBack || 'menu');
        }));
        views.querySelectorAll('[data-tsheet-close]').forEach((b) => b.addEventListener('click', close));
      }

      if (name === 'list') {
        views.querySelectorAll('[data-hist-open]').forEach((b) => b.addEventListener('click', () => {
          sound.click();
          this._histIdx = Number(b.dataset.histOpen) || 0;
          paint('detail');
          views.querySelector('.tsheet__dbody')?.scrollTo?.({ top: 0 });
        }));
      }

      if (name === 'detail') {
        bindHistoryDetail(views);
        views.querySelector('[data-hist-copy]')?.addEventListener('click', async () => {
          const row = (this._histRows || [])[this._histIdx];
          if (!row) return;
          try {
            await navigator.clipboard.writeText(String(row.id));
            toast('게임 ID를 복사했습니다.', { type: 'ok', timeout: 1400 });
          } catch {
            toast(`게임 ID: ${row.id}`, { type: 'info', timeout: 4000 });
          }
        });
        const go = (d) => {
          const rows = this._histRows || [];
          const next = (this._histIdx || 0) + d;
          if (next < 0 || next >= rows.length) return;
          this._histIdx = next;
          sound.click();
          paint('detail');
        };
        views.querySelector('[data-hist-prev]')?.addEventListener('click', () => go(-1));
        views.querySelector('[data-hist-next]')?.addEventListener('click', () => go(1));
      }
    };

    paint('menu');
    return sheet;
  }

  /* ---------- 시트: 메뉴 ---------- */
  sheetMenuHTML() {
    return `
      <div class="tsheet__hd">
        <b>메뉴</b>
        <button type="button" class="tsheet__x" data-tsheet-close aria-label="메뉴 닫기">${icons.x}</button>
      </div>
      <div class="tsheet__grid">
        <button type="button" class="tsheet__tile" data-sheet-act="lobby"><span class="tsheet__ico">${icons.home}</span><span>로비</span></button>
        <button type="button" class="tsheet__tile" data-sheet-act="chat"><span class="tsheet__ico">${SHEET_ICO.chat}</span><span>채팅</span></button>
        <button type="button" class="tsheet__tile" data-sheet-act="support"><span class="tsheet__ico">${SHEET_ICO.support}</span><span>실시간 지원</span></button>
        <button type="button" class="tsheet__tile" data-sheet-act="history"><span class="tsheet__ico">${icons.history}</span><span>게임 기록</span></button>
        <button type="button" class="tsheet__tile" data-sheet-act="settings"><span class="tsheet__ico">${icons.settings}</span><span>설정</span></button>
        <button type="button" class="tsheet__tile" data-sheet-act="rules"><span class="tsheet__ico">${SHEET_ICO.help}</span><span>플레이 방법</span></button>
      </div>
      <div class="tsheet__ft">
        <button type="button" class="tsheet__pays" data-sheet-act="pays"><span class="tsheet__updown">${SHEET_ICO.updown}</span>지급금 &amp; 한도</button>
        <button type="button" class="tsheet__snd${sound.muted ? ' is-off' : ''}" data-sheet-snd aria-pressed="${!sound.muted}" aria-label="사운드 ${sound.muted ? '켜기' : '끄기'}">${sound.muted ? icons.soundOff : icons.soundOn}</button>
      </div>`;
  }

  /* ---------- 시트: 게임 기록 목록 ---------- */
  async loadHistoryRows() {
    try {
      const { history } = await api.history(40);
      this._histRows = (history || []).filter((r) => r && r.played_at);
    } catch {
      this._histRows = [];
    }
  }

  sheetHistoryListHTML({ loading = false } = {}) {
    const head = `
      <div class="tsheet__hd tsheet__hd--nav">
        <button type="button" class="tsheet__nav" data-sheet-back="menu" aria-label="메뉴로 돌아가기">${icons.arrowLeft}</button>
        <b class="tsheet__title"><span class="tsheet__tico">${icons.history}</span>게임 기록</b>
        <button type="button" class="tsheet__x" data-tsheet-close aria-label="닫기">${icons.x}</button>
      </div>`;
    if (loading) {
      return `${head}<div class="tsheet__hbody"><div class="tsheet__loading"><span class="spinner"></span>게임 기록을 불러오는 중…</div></div>`;
    }
    const rows = this._histRows || [];
    if (!rows.length) {
      return `${head}<div class="tsheet__hbody"><div class="tsheet__loading">아직 게임 기록이 없습니다.<br>결과가 나오면 자동으로 쌓입니다.</div></div>`;
    }
    /* 날짜별 그룹 — 합계는 그날의 베팅·결과 합 */
    const groups = [];
    rows.forEach((r, i) => {
      const d = new Date(r.played_at);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      let g = groups.find((x) => x.key === key);
      if (!g) {
        g = { key, at: d, bet: 0, net: 0, items: [] };
        groups.push(g);
      }
      g.bet += Number(r.bet_amount) || 0;
      g.net += Number(r.net_delta) || 0;
      g.items.push({ row: r, i, d });
    });
    const money = (n) => `₩${fmt(Math.abs(Math.round(n)))}`;
    const signedMoney = (n) => {
      const v = Math.round(Number(n) || 0);
      return `${v > 0 ? '+' : v < 0 ? '-' : ''}₩${fmt(Math.abs(v))}`;
    };
    const body = groups.map((g) => `
      <div class="thg__grp">
        <div class="thg__date"><span>${historyDay(g.at)}</span><b>${money(g.bet)}</b><b>${signedMoney(g.net)}</b></div>
        ${g.items.map(({ row, i, d }) => `
          <button type="button" class="thg__row" data-hist-open="${i}">
            <span class="thg__t">${historyClock(d)}</span>
            <span class="thg__n">${esc(row.game_name || row.slug || '')}</span>
            <b class="thg__b">${money(row.bet_amount)}</b>
            <b class="thg__r${(Number(row.net_delta) || 0) < 0 ? ' is-neg' : ''}">${signedMoney(row.net_delta)}</b>
          </button>`).join('')}
      </div>`).join('');
    return `${head}
      <div class="tsheet__cols"><span>베팅</span><span>결과</span></div>
      <div class="tsheet__hbody">${body}</div>`;
  }

  /* ---------- 시트: 게임 세부정보 ---------- */
  sheetHistoryDetailHTML() {
    const rows = this._histRows || [];
    const idx = Math.min(Math.max(0, Number(this._histIdx) || 0), Math.max(0, rows.length - 1));
    this._histIdx = idx;
    const r = rows[idx];
    const head = `
      <div class="tsheet__hd tsheet__hd--nav">
        <button type="button" class="tsheet__nav" data-sheet-back="list" aria-label="목록으로 돌아가기">${icons.arrowLeft}</button>
        <b class="tsheet__title">게임 세부정보</b>
        <button type="button" class="tsheet__x" data-tsheet-close aria-label="닫기">${icons.x}</button>
      </div>`;
    if (!r) return `${head}<div class="tsheet__hbody"><div class="tsheet__loading">기록이 없습니다.</div></div>`;
    return `${head}
      <div class="tsheet__dbody">
        ${historyDetailHTML(r)}
        <div class="thd__foot">
          <button type="button" class="thd__navbtn" data-hist-prev aria-label="이전 기록"${idx <= 0 ? ' disabled' : ''}>${icons.arrowLeft}</button>
          <span class="thd__footdate">${esc(dtShort(r.played_at))}</span>
          <button type="button" class="thd__navbtn" data-hist-next aria-label="다음 기록"${idx >= rows.length - 1 ? ' disabled' : ''}>${icons.arrowRight}</button>
        </div>
      </div>`;
  }

  /* 지급금 & 한도 — 배당표 · 테이블 한도 */
  openPayLimitSheet() {
    const pays = (this.cfg.pays || []).map(([n, v]) => `<div><span>${esc(n)}</span><b>${esc(v)}</b></div>`).join('');
    openModal({
      title: '지급금 & 한도',
      body: `
        <div class="sheet-pay">
          <span>테이블 한도</span>
          <b class="num">₩${fmt(this.min)} – ₩${fmt(this.max)}</b>
        </div>
        ${pays ? `<div class="rules-hd">지급 배당 · PAYOUT</div><div class="lv__pays">${pays}</div>` : ''}
        <p class="lv__tip">모든 지급은 서버가 계산하며, 화면 금액과 정산 금액은 동일합니다.</p>`,
    });
  }

  /* 설정 — 닉네임 · 사운드 · 테이블 조작 */
  openSheetSettings() {
    const nick = this.ctx?.user?.()?.nickname || this.ctx?.user?.()?.username || '—';
    const m = openModal({
      title: '설정',
      body: `
        <div class="sheet-set">
          <div class="sheet-set__row"><span>닉네임</span><b>${esc(nick)}</b></div>
          <div class="sheet-set__row"><span>사운드</span>
            <button type="button" class="btn btn--ghost btn--sm" data-set-snd aria-pressed="${!sound.muted}">${sound.muted ? '꺼짐' : '켜짐'}</button>
          </div>
          <div class="sheet-set__row"><span>테이블</span><b>${esc(this.room?.name || this.game?.name || '')} ${esc(this.room?.no || '01')}</b></div>
        </div>
        <div class="rules-hd">테이블 조작</div>
        <div class="sheet-set__acts">
          <button type="button" class="btn btn--ghost" data-set-rebet>${icons.refresh} 재베팅</button>
          <button type="button" class="btn btn--ghost" data-set-clear>${icons.x} 베팅 초기화</button>
        </div>`,
    });
    m.el.querySelector('[data-set-snd]')?.addEventListener('click', (e) => {
      const muted = sound.toggle();
      if (!muted) sound.click();
      e.currentTarget.textContent = muted ? '꺼짐' : '켜짐';
      e.currentTarget.setAttribute('aria-pressed', String(!muted));
    });
    m.el.querySelector('[data-set-rebet]')?.addEventListener('click', () => { m.close(); this.rebet?.(); });
    m.el.querySelector('[data-set-clear]')?.addEventListener('click', () => { m.close(); this.clearBets?.(true); });
  }

  /* 플레이 방법 안내 */
  openSupportSheet() {
    openModal({
      title: '실시간 지원',
      body: `<p class="sheet-note">게임 진행·지급·잔고에 대해 궁금한 점은 아래 방법으로 확인할 수 있습니다.</p>
        <ul class="rules-list">
          <li>플레이 방법·배당은 이 메뉴의 <b>플레이 방법</b>에서 바로 확인할 수 있습니다.</li>
          <li>지급·한도는 <b>지급금 &amp; 한도</b>에서 확인합니다.</li>
          <li>정산된 금액이 화면과 다르면 새로고침 후 지갑의 변동 기록을 확인해 주세요.</li>
        </ul>
        <p class="lv__tip">모든 베팅은 게임 칩으로만 진행되며 실제 금액은 오가지 않습니다.</p>`,
    });
  }

  /* 채팅 — 이 테이블은 아직 채팅을 제공하지 않는다 */
  openChatSheet() {
    toast('이 테이블의 채팅은 아직 제공되지 않습니다.', { type: 'info', title: '채팅', timeout: 2000 });
  }

  bindControls() {
    const stack = this.q('[data-chipstack]');
    const menu = this.q('[data-chipmenu]');
    const tmenu = this.q('[data-tablemenu]');
    const closeChips = () => { if (menu) menu.hidden = true; stack?.setAttribute('aria-expanded', 'false'); };
    const closeMenu = () => { if (tmenu) tmenu.hidden = true; this.q('[data-menu]')?.setAttribute('aria-expanded', 'false'); };
    this._closeChips = closeChips;
    this._closeMenu = closeMenu;

    stack?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!menu) return;
      const open = menu.hidden;
      menu.hidden = !open;
      stack.setAttribute('aria-expanded', String(open));
      closeMenu();
    });
    menu?.addEventListener('click', (e) => e.stopPropagation());
    this.$$('[data-chip]').forEach((b) => b.addEventListener('click', () => { closeChips(); this.paintChipFace(); sound.click(); }));
    this.q('[data-menu]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      closeChips();
      closeMenu();
      this.openSheet();
    });
    tmenu?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-rebet], [data-clear], a')) closeMenu();
    });
    this.q('[data-m-history]')?.addEventListener('click', () => { closeMenu(); this.openHistorySheet(); });
    this.q('[data-m-rules]')?.addEventListener('click', () => { closeMenu(); this.openRulesSheet(); });
    this.q('[data-snd]')?.addEventListener('click', (e) => {
      const muted = sound.toggle();
      if (!muted) sound.click();
      const btn = e.currentTarget;
      btn.innerHTML = `${muted ? icons.soundOff : icons.soundOn} 사운드 <span data-sndstate>${muted ? '꺼짐' : '켜짐'}</span>`;
    });
    this._outside = (e) => {
      if (!this.host?.contains(e.target)) return;
      if (!e.target.closest('[data-chipstack]') && !e.target.closest('[data-chipmenu]')) closeChips();
      if (!e.target.closest('[data-menu]') && !e.target.closest('[data-tablemenu]')) closeMenu();
    };
    document.addEventListener('click', this._outside);
    this.paintChipFace();
    this.paintChipMenu();
  }

  /* 배팅기록 시트 — 이 테이블의 최근 결과와 내 정산 내역 */
  /* 게임 기록 — ≡ 시트 안에서 목록 → 세부정보로 전환한다 */
  openHistorySheet() {
    const sheet = this.openSheet();
    sheet?.list?.();
    return sheet;
  }

  /* 게임 방식 시트 — 규칙 · 배당 */
  openRulesSheet() {
    const pays = (this.cfg.pays || []).map(([n, v]) => `<div><span>${esc(n)}</span><b>${esc(v)}</b></div>`).join('');
    const rules = (this.cfg.rules || []).map((t) => `<li>${esc(t)}</li>`).join('');
    openModal({
      title: `게임 방식 · ${this.room?.name || this.game.name}`,
      body: `
        ${rules ? `<ul class="rules-list">${rules}</ul>` : ''}
        ${pays ? `<div class="rules-hd">배당 PAYOUT</div><div class="lv__pays">${pays}</div>` : ''}
        <p class="lv__tip">${esc(this.cfg.tip || '모든 결과·지급·잔액은 서버에서 계산됩니다.')}</p>`,
    });
  }

  shellHTML() {
    const g = this.game;
    const cfg = this.cfg;
    const room = this.room;
    const accent = this.roomAccent ? ` style="--rr:${esc(this.roomAccent)}"` : '';
    return `
      <div class="lv lv--${esc(this.slug)}${cfg.hideSide ? ' lv--noside' : ''}"${accent}>
        <div class="gp__hd">
          <a class="gp__back" href="#/lobby" aria-label="로비로">${icons.arrowLeft}</a>
          <div class="gp__title">
            <span class="gp__crumb"><a href="#/lobby">로비</a> · ${esc(catLabel(g.category))} · TABLE ${esc(room.no || '01')}</span>
            <h1>${esc(room.name || g.name)} <span class="tag tag--live"><i class="dot dot--live"></i>LIVE</span></h1>
            <span class="gp__sub">${esc(g.name)}${room.sub ? ` · ${esc(room.sub)}` : ''}${room.vip ? ' · VIP' : ''}</span>
          </div>
          <div class="gp__meta">
            <span class="limit">베팅 <b>${fmt(this.min)} ~ ${fmt(this.max)}</b></span>
            <span class="limit">보유 <b data-balance-pill>${fmt(this.ctx.balance())}</b></span>
          </div>
        </div>
        ${this.roomTabsHTML()}

        <div class="lv__grid">
          <section class="lv__table">
            <div class="lvstatus">
              <span class="lvstatus__live"><i class="dot dot--live"></i>LIVE</span>
              <span class="lvstatus__name">EVO · ${esc(room.name || g.name)} · TABLE ${esc(room.no || '01')}</span>
              <span class="lvstatus__limit">${shortChips(this.min)}–${shortChips(this.max)}</span>
              <span class="lvstatus__round" data-round>READY</span>
              <span class="lvstatus__track" data-track><i data-timerbar></i></span>
              <b class="lvstatus__clock" data-clock>—</b>
            </div>
            <div class="lvstudio">
              <span class="lvstudio__spot" aria-hidden="true"></span>
              <span class="lvstudio__dealer" aria-hidden="true">${dealerSilhouette()}</span>
              <div class="lvstudio__copy">
                <span class="lvstudio__eyebrow">LIVE STUDIO · TABLE ${esc(room.no || '01')}</span>
                <b class="lvstudio__name">${esc(room.name || g.name)}</b>
                <span class="lvstudio__players"><i class="dot dot--live"></i><b data-players>—</b>명 플레이 중</span>
              </div>
              <div class="lvstudio__trend" data-trend></div>
            </div>
            <div class="lv__scene">${cfg.stage()}</div>
            <div class="lv__result" data-result hidden></div>
          </section>

          ${cfg.hideSide ? '' : `<aside class="lv__side">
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
              <div class="lvcard__sum" data-pays-sum>${(cfg.pays || []).slice(0, 3).map(([n, m]) => `<span class="paysum" data-pays-row="${esc(n)}"><span>${esc(n)}</span><b>${esc(m)}</b></span>`).join('')}</div>
              <div class="lvcard__body" data-pays-body hidden>
                <div class="lv__pays">${(cfg.pays || []).map(([n, m]) => `<div data-pays-row="${esc(n)}"><span>${esc(n)}</span><b>${esc(m)}</b></div>`).join('')}</div>
                <p class="lv__tip">${esc(cfg.tip || '모든 결과·지급·잔액은 서버에서 계산됩니다.')}</p>
              </div>
            </div>
          </aside>`}
        </div>

        ${this.controlHTML()}
      </div>`;
  }

  bindShell() {
    this.$$('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      this.chip = Number(b.dataset.chip);
      this.$$('[data-chip]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      sound.click();
    }));
    this.bindControls();
    this.q('[data-undo]')?.addEventListener('click', () => this.undo());
    this.q('[data-clear]')?.addEventListener('click', () => this.clearBets(true));
    this.q('[data-rebet]')?.addEventListener('click', () => this.rebet());
    this.q('[data-rebet-x2]')?.addEventListener('click', () => this.rebetOrDouble());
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
        toast(this.phase === 'locked' || this.phase === 'playing' || this.phase === 'closed'
          ? '베팅이 마감되었습니다. 다음 라운드를 기다려 주세요.' : '다음 라운드를 기다려 주세요.', { type: 'info', timeout: 1800 });
        el.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }], { duration: 220 });
      }
      return;
    }
    const type = el.dataset.betType || '';
    const value = el.dataset.betValue || '';
    const label = el.dataset.betLabel || type;
    const key = `${type}|${value}`;
    /* 양방 베팅 금지 — 반대편에 이미 칩이 있으면 한 칩도 받지 않는다 */
    const opp = this.oppositeBetOf(key);
    if (opp) { this.rejectOpposite(el, opp); return; }
    this.doubleSnapshot = null;
    const total = this.totalBet();
    if (total + this.chip > this.max) { toast(`최대 베팅 ${fmt(this.max)} 칩을 넘을 수 없습니다.`, { type: 'err' }); return; }
    if (total + this.chip > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    const prev = this.bets.get(key);
    this.bets.set(key, { type, value, label, amount: (prev?.amount || 0) + this.chip });
    this.order.push({ key, amount: this.chip });
    this.betOrigin = '';
    this.paintSpot(el, this.bets.get(key).amount);
    this.renderTotal();
    this.saveSlip();
    sound.chip();
    if (this.cfg.onBet) this.cfg.onBet(this);
  }

  /* ---------- 재베팅 · 2× ---------- */
  /* 마지막 라운드 베팅을 서버(DB)에서 불러온다.
     방을 나갔다 다시 들어오거나 새로고침·재로그인해도 '이전' 버튼이 살아 있게 한다. */
  async loadServerRebet() {
    const user = this.ctx?.user?.() || null;
    if (!user?.id) return;
    try {
      const out = await api.rebet(this.slug);
      if (this.destroyed || !out?.has || out.kind === 'seats') return;
      const list = (out.bets || [])
        .map((b) => ({
          type: b.bet_type || b.type || '',
          value: b.value || '',
          label: b.label || '',
          amount: Number(b.amount) || 0,
        }))
        .filter((b) => b.type && b.amount > 0);
      if (!list.length) return;
      this.lastBets = list;
      this.rebetServerTotal = Number(out.total) || list.reduce((s, b) => s + b.amount, 0);
      this.rebetLoaded = true;
      this.paintRedouble?.();
    } catch { /* 복원 실패는 조용히 무시 — 이전 버튼만 비활성 */ }
  }

  captureBets() {
    this.lastBets = [...this.bets.entries()].map(([, b]) => ({
      type: b.type, value: b.value, label: b.label, amount: b.amount,
    }));
  }

  applyBetList(list, origin = '') {
    this.clearBets(false);
    this.doubleSnapshot = null;
    let blocked = null;      // 양방 베팅으로 건너뛴 구역 안내용
    for (const b of list) {
      const key = `${b.type}|${b.value || ''}`;
      /* 이전 베팅·슬립 복원에 양쪽 구역이 함께 들어 있으면 반대편만 건너뛰다 */
      const opp = this.oppositeBetOf(key);
      if (opp) { blocked = { b, opp }; continue; }
      const prev = this.bets.get(key);
      this.bets.set(key, { type: b.type, value: b.value || '', label: b.label || b.type, amount: (prev?.amount || 0) + b.amount });
      this.order.push({ key, amount: b.amount });
      const el = this.zoneEl(key);
      if (el) this.paintSpot(el, this.bets.get(key).amount);
    }
    this.betOrigin = origin;
    this.renderTotal();
    this.saveSlip();
    if (blocked) {
      const label = blocked.opp?.label || blocked.b.label || '반대 구역';
      toast(`${OPPOSITE_MSG} ${label} 베팅은 두지 않았습니다.`, { type: 'err', title: '양방 베팅 불가', timeout: 2600 });
    }
  }

  /* 2× 자리 하나로: 베팅이 없으면 '이전 베팅', 있으면 '2배' */
  rebetOrDouble() {
    if (this.totalBet() > 0) { this.doubleBets(); return; }
    this.rebet();
  }

  rebet() {
    if (this.phase !== 'betting') { toast('베팅 시간에만 이전 베팅을 불러올 수 있습니다.', { type: 'info', timeout: 1800 }); return; }
    if (this.totalBet() > 0) { toast('이미 베팅이 있습니다. 초기화한 뒤 이전 베팅을 불러오세요.', { type: 'info', timeout: 1800 }); return; }
    const list = this.lastBets;
    if (!list || !list.length) { toast('불러올 직전 라운드 베팅이 없습니다.', { type: 'info', timeout: 1800 }); this.paintRedouble(); return; }
    const total = list.reduce((s, b) => s + b.amount, 0);
    if (total < this.min) { toast(`직전 베팅(${fmt(total)})이 이 테이블 최소 ${fmt(this.min)} 칩보다 작습니다. 직접 베팅해 주세요.`, { type: 'err' }); return; }
    if (total > this.max) { toast(`직전 베팅(${fmt(total)})이 이 테이블 최대 ${fmt(this.max)} 칩을 넘습니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast(`보유 칩이 부족합니다. 필요 ${fmt(total)} · 보유 ${fmt(this.ctx.balance())}`, { type: 'err' }); return; }
    this.applyBetList(list, 'rebet');
    sound.chip();
    toast(`이전 라운드 베팅 ${fmt(total)} 칩을 불러왔습니다.`, { type: 'ok', timeout: 2000 });
  }

  doubleBets() {
    if (this.phase !== 'betting') { toast('베팅 시간에만 사용할 수 있습니다.', { type: 'info', timeout: 1800 }); return; }
    const total = this.totalBet();
    if (!total) { toast('먼저 칩을 걸어 주세요.', { type: 'info', timeout: 1800 }); return; }
    const need = total * 2;
    if (need > this.max) { toast(`두 배로 늘리면 ${fmt(need)} 로 테이블 최대 ${fmt(this.max)} 칩을 넘습니다.`, { type: 'err' }); return; }
    if (need > this.ctx.balance()) { toast(`보유 칩이 부족해 두 배로 늘릴 수 없습니다. 필요 ${fmt(need)} · 보유 ${fmt(this.ctx.balance())}`, { type: 'err' }); return; }
    /* 실행 취소 한 번으로 2배 전체를 되돌릴 수 있게 직전 구성을 기억한다 */
    this.doubleSnapshot = [...this.bets.entries()].map(([, b]) => ({
      type: b.type, value: b.value, label: b.label, amount: b.amount,
    }));
    for (const [key, b] of [...this.bets.entries()]) {
      const add = b.amount;
      b.amount += add;
      this.order.push({ key, amount: add });
      const el = this.zoneEl(key);
      if (el) this.paintSpot(el, b.amount);
    }
    this.betOrigin = '';
    this.renderTotal();
    this.saveSlip();
    sound.chip();
    toast(`베팅을 두 배(${fmt(need)})로 늘렸습니다.`, { type: 'ok', timeout: 1500 });
  }

  undo() {
    if (this.phase !== 'betting') return;
    /* 2배 직후라면 한 구역이 아니라 2배 전체(모든 구역)를 원래대로 되돌린다 */
    if (this.doubleSnapshot) {
      const list = this.doubleSnapshot;
      this.doubleSnapshot = null;
      this.applyBetList(list, '');
      toast('2배 베팅을 취소하고 직전 베팅으로 되돌렸습니다.', { type: 'ok', timeout: 1800 });
      sound.chipBack();
      return;
    }
    const last = this.order.pop();
    if (!last) { toast('되돌릴 베팅이 없습니다.', { type: 'info', timeout: 1400 }); return; }
    const cur = this.bets.get(last.key);
    if (!cur) return;
    cur.amount -= last.amount;
    const el = this.zoneEl(last.key);
    if (cur.amount <= 0) this.bets.delete(last.key);
    if (el) this.paintSpot(el, this.bets.get(last.key)?.amount || 0);
    this.renderTotal();
    this.saveSlip();
    sound.chipBack();
  }

  clearBets(notify = false) {
    if (this.phase === 'playing' || this.phase === 'locked') return;
    this.doubleSnapshot = null;
    this.bets.clear();
    this.order = [];
    this.$$('[data-betspot]').forEach((s) => { s.innerHTML = ''; s.removeAttribute('data-amt'); });
    this.$$('[data-bet-type]').forEach((el) => { el.classList.remove('has-bet', 'is-win', 'is-lose'); });
    this.renderTotal();
    if (notify) this.clearSlip();
    if (notify) { toast('베팅을 초기화했습니다.', { type: 'ok', timeout: 1500 }); sound.chipBack(); }
  }

  zoneEl(key) {
    const [type, value] = key.split('|');
    return this.$$('[data-bet-type]').find((el) => el.dataset.betType === type && String(el.dataset.betValue || '') === value) || null;
  }

  /* ---------------- 양방 베팅 금지 ---------------- */
  /* 반대편 구역 키(없으면 null) — 예) baccarat 'player|' ↔ 'banker|' */
  oppositeKeyOf(key) {
    for (const [a, b] of OPPOSITE_PAIRS[this.slug] || []) {
      if (key === a) return b;
      if (key === b) return a;
    }
    return null;
  }

  /* 이 구역의 반대편에 이미 칩이 있으면 그 베팅을 돌려준다 */
  oppositeBetOf(key) {
    const opp = this.oppositeKeyOf(key);
    if (!opp) return null;
    const bet = this.bets.get(opp);
    return bet && bet.amount > 0 ? bet : null;
  }

  /* 반대편에 이미 걸려 있어 거절 — 안내 토스트 + 구역 흔들기 */
  rejectOpposite(el, opp) {
    const label = opp?.label || this.labelFor(opp?.type || '') || '반대 구역';
    const amount = Number(opp?.amount) || 0;
    toast(amount > 0
      ? `${OPPOSITE_MSG} ${label}에 이미 ${fmt(amount)} 칩이 있습니다.`
      : OPPOSITE_MSG, { type: 'err', title: '양방 베팅 불가', timeout: 2400 });
    el?.animate?.([
      { transform: 'translateX(0)' }, { transform: 'translateX(-4px)' },
      { transform: 'translateX(4px)' }, { transform: 'translateX(0)' },
    ], { duration: 230 });
  }

  /* ---------------- 베팅 슬립 (새로고침 복원) ----------------
     베팅은 마감까지 서버로 보내지 않으므로(잔고 변동 없음), 진행 중인 라운드의 슬립을
     브라우저에 사용자·테이블·라운드 단위로 남겨 두었다가 새로고침하면 되살린다.
     라운드가 바뀌거나 정산되면 지운다 — 이중 차감·이중 정산은 생기지 않는다. */
  slipId() {
    const u = this.ctx?.user?.() || {};
    const uid = u.id || u.username || 'guest';
    return `evo.betslip.v1.${uid}.${this.slug}.${this.room?.id || 'table-1'}`;
  }

  readSlip() {
    try {
      const raw = window.localStorage.getItem(this.slipId());
      const s = raw ? JSON.parse(raw) : null;
      return s && Array.isArray(s.bets) ? s : null;
    } catch { return null; }
  }

  saveSlip() {
    if (this.phase !== 'betting' || !this.roundNo) return;
    try {
      if (!this.bets.size) { window.localStorage.removeItem(this.slipId()); return; }
      window.localStorage.setItem(this.slipId(), JSON.stringify({
        round: this.roundNo,
        at: Date.now(),
        bets: [...this.bets.entries()].map(([, b]) => ({ type: b.type, value: b.value, label: b.label, amount: b.amount })),
      }));
    } catch { /* 저장 공간·차단 환경에서는 조용히 넘어간다 */ }
  }

  clearSlip() {
    try { window.localStorage.removeItem(this.slipId()); } catch { /* ignore */ }
  }

  /* 새로고침 후 같은 라운드의 베팅 슬립을 되살린다(마감 직전이면 되살리지 않는다) */
  restoreSlip() {
    const s = this.readSlip();
    if (!s || !s.bets.length) return false;
    if (Number(s.round) !== Number(this.roundNo)) { this.clearSlip(); return false; }
    if (this.phase !== 'betting' || this.serverNow() >= this.deadline) return false;
    const total = s.bets.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
    if (!total) { this.clearSlip(); return false; }
    if (total > this.ctx.balance()) {
      this.clearSlip();
      toast('새로고침 전 베팅은 보유 칩보다 커서 되살리지 않았습니다.', { type: 'info', timeout: 2400 });
      return false;
    }
    this.applyBetList(s.bets, 'restore');
    this.renderTotal();
    toast(`이번 라운드 베팅 ${fmt(total)} 칩을 그대로 되살렸습니다.`, { type: 'ok', timeout: 2200, title: '베팅 복원' });
    return true;
  }

  /* ---------------- 마감 안내 배너 ---------------- */
  showNoMoreBets() {
    const el = this.q('[data-nomore]');
    if (!el) return;
    clearTimeout(this._nomoreTimer);
    el.hidden = false;
    el.classList.remove('is-out');
    this._nomoreTimer = setTimeout(() => this.hideNoMoreBets(), 4200);
  }

  hideNoMoreBets() {
    const el = this.q('[data-nomore]');
    if (!el || el.hidden) return;
    el.classList.add('is-out');
    clearTimeout(this._nomoreTimer);
    this._nomoreTimer = setTimeout(() => {
      if (this.destroyed) return;
      el.hidden = true;
      el.classList.remove('is-out');
    }, 240);
  }

  /* 노치 카지노 칩 한 개 — 바카라와 같은 스타일(전 게임 공통) */
  chipEl(amount, cls = '', size = null) {
    const mix = !CHIP_TOPS.includes(amount);
    const lab = shortChips(amount);
    const fs = lab.length > 4 ? 0.21 : lab.length > 3 ? 0.25 : 0.3;
    const st = ` style="--fs:${fs}${size ? `;--cs:${size}px` : ''}"`;
    return `<span class="cchip cchip--${mix ? 'mix' : chipKey(amount)}${cls ? ` ${cls}` : ''}"${st}><b>${lab}</b></span>`;
  }

  /* 이번 라운드에 더 걸 수 있는 금액 — 잔고 − 이미 놓은 칩 */
  availableBalance() {
    return Math.max(0, Number(this.ctx?.balance?.() ?? 0) - this.totalBet());
  }

  /* 잔고로 감당할 수 없는 칩은 고를 수 없게 한다
     (어둡게 + disabled + pointer-events:none, 잔고·베팅이 바뀔 때마다 다시 계산) */
  paintChipMenu() {
    const opts = this.$$('[data-chip]');
    if (!opts.length) return;
    const avail = this.availableBalance();
    const betting = this.phase === 'betting';
    let any = false;
    opts.forEach((b) => {
      const c = Number(b.dataset.chip);
      const ok = betting && c <= avail;
      b.disabled = !ok;
      b.setAttribute('aria-disabled', String(!ok));
      b.classList.toggle('is-off', !ok);
      if (ok) any = true;
    });
    /* 고른 칩을 더 걸 수 없게 되면, 살 수 있는 가장 큰 칩으로 바꾼다 */
    const picked = opts.find((b) => Number(b.dataset.chip) === this.chip);
    if (betting && (!picked || picked.disabled)) {
      const best = this.chips.filter((c) => c <= avail).pop();
      if (best && best !== this.chip) {
        this.chip = best;
        this.paintChipFace();
      }
    }
    opts.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.chip) === this.chip)));
    this.q('[data-chipstack]')?.classList.toggle('is-poor', betting && !any);
  }

  /* 중앙 칩 스택 얼굴 — 선택 칩 + 뒤 칩 2장 */
  paintChipFace() {
    const face = this.q('[data-stackface]');
    if (!face) return;
    /* 뒤에 깔리는 칩도 지금 살 수 있는 액면에서 고른다 */
    const afford = this.chips.filter((c) => c <= this.availableBalance());
    const list = afford.length ? afford : this.chips;
    const idx = Math.max(0, list.indexOf(this.chip));
    const behind = [
      list[idx + 1] ?? list[idx - 1] ?? this.chip,
      list[idx + 2] ?? list[idx - 2] ?? this.chip,
    ];
    face.innerHTML = `${this.chipEl(behind[0], 'cchip--sh1')}${this.chipEl(behind[1], 'cchip--sh2')}${this.chipEl(this.chip)}`;
  }

  /* 구역별 칩 표시: 같은 구역 누적 → 상위 칩 조합 + 총액 */
  paintSpot(el, amount) {
    if (!el) return;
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
      spot.className = 'betspot betspot--mini';
      spot.innerHTML = this.chipEl(amount, 'is-mini', 17);
      return;
    }
    spot.className = 'betspot';
    const chips = chipStack(amount, 3);
    spot.innerHTML = `<span class="betspot__chips">${chips.map((d, i) => this.chipEl(d, i ? 'is-back' : '', 24)).join('')}</span>
      <b class="betspot__amt">${fmt(amount)}</b>`;
    const face = spot.querySelector('.cchip');
    if (face?.animate) {
      face.animate([{ transform: 'scale(.55) translateY(-10px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1.4)' });
    }
  }

  renderTotal() {
    const total = this.totalBet();
    const t = this.q('[data-total]');
    if (t) t.textContent = `₩${fmt(total)}`;
    const cnt = this.q('[data-betcount]');
    if (cnt) cnt.textContent = this.bets.size ? ` · ${this.bets.size}구역${this.betOrigin === 'rebet' ? ' · 이전 라운드' : ''}` : '';
    const bal = this.q('[data-bal]');
    if (bal) bal.textContent = `₩${fmt(this.ctx.balance())}`;
    this.paintRedouble();
    this.paintChipMenu();
  }

  /* 이전 베팅 ↔ 2배 버튼 상태 */
  paintRedouble() {
    const doubling = this.totalBet() > 0;
    const btn = this.q('[data-rebet-x2]');
    const lbl = this.q('[data-redouble]');
    const cap = this.q('[data-redouble-cap]');
    if (lbl) lbl.textContent = doubling ? '×2' : '이전';
    if (cap) cap.textContent = doubling ? '2배로 하다' : '이전 베팅';
    if (btn) {
      const canRebet = Array.isArray(this.lastBets) && this.lastBets.length > 0;
      const off = this.phase !== 'betting' && this.phase !== 'bet';
      btn.classList.toggle('is-rebet', !doubling);
      btn.disabled = off || (!doubling && !canRebet);
      btn.setAttribute('aria-disabled', String(btn.disabled));
      btn.setAttribute('aria-label', doubling ? '현재 베팅을 두 배로'
        : canRebet ? '직전 라운드 베팅을 그대로 불러오기' : '불러올 이전 라운드 베팅이 없습니다');
      btn.title = doubling ? '현재 베팅 2배' : canRebet ? '이전 라운드와 같은 베팅' : '이전 라운드 베팅 없음';
    }
  }

  syncBalance(balance) {
    if (typeof balance === 'number') this.ctx.onBalance(balance);
    this.paintChipMenu();
    const pill = this.q('[data-balance-pill]');
    if (pill) pill.textContent = fmt(this.ctx.balance());
    const bal = this.q('[data-bal]');
    if (bal) bal.textContent = `₩${fmt(this.ctx.balance())}`;
  }

  /* ---------------- 테이블 분위기 · 흐름 ---------------- */
  /* 관전 인원 — 연출용 장식 표시(실제 동시 접속자 수 아님) */
  renderPlayers(roundNo) {
    const el = this.q('[data-players]');
    if (!el) return;
    const n = roomCrowd(this.room, roundNo ?? Math.floor(Date.now() / 32000));
    el.textContent = String(n);
  }

  /* 최근 서버 결과 분포 — 실제 기록으로만 계산한다 */
  renderTrend() {
    const host = this.q('[data-trend]');
    if (!host) return;
    if (!this.cfg.trend) { host.hidden = true; return; }
    const rows = this.live ? this.shared.slice(-30) : [];
    const parts = rows.length ? this.cfg.trend(rows.map((h) => h.outcome)) : null;
    const total = (parts || []).reduce((s, p) => s + p.n, 0);
    if (!parts || !total) {
      host.hidden = false;
      host.innerHTML = '<span class="trend__hd">TABLE TREND</span><span class="trend__empty">최근 결과를 모으는 중…</span>';
      return;
    }
    host.hidden = false;
    host.innerHTML = `
      <span class="trend__hd">TABLE TREND · 최근 ${total}수</span>
      <span class="trend__bar">${parts.map((p) => (p.n ? `<i style="width:${(p.n / total) * 100}%;background:${p.color}" title="${esc(p.label)} ${p.n}"></i>` : '')).join('')}</span>
      <span class="trend__lg">${parts.map((p) => `<span><i style="background:${p.color}"></i>${esc(p.label)} <b>${Math.round((p.n / total) * 100)}%</b></span>`).join('')}</span>`;
  }

  /* ---------------- 상태 표시 ---------------- */
  setStatus(kind, msg) {
    const round = this.q('[data-round]');
    if (round && kind) round.textContent = kind;
    const track = this.q('[data-track]');
    if (track) track.classList.toggle('is-off', !String(kind).includes('BETTING'));
    /* 타이머(초)는 베팅이 열려 있을 때만 보인다 — 게임 중·결과 화면에서는 숨김 */
    const clock = this.q('[data-clock]');
    if (clock) clock.hidden = !String(kind).includes('BETTING');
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
    try {
      await this.syncLive({ initial: true });
    } catch { /* 첫 동기화 실패해도 폴링은 시작한다 */ }
    if (this.destroyed) return;
    clearInterval(this.livePoll);
    clearInterval(this.liveTick);
    this.livePoll = setInterval(() => this.syncLive({}), 700);
    this.liveTick = setInterval(() => this.tickLive(), 100);
  }

  async syncLive({ initial = false } = {}) {
    if (this.destroyed) return;
    if (this.polling) return;
    this.polling = true;
    try {
      const st = await api.live(this.slug, 60);
      this.polling = false;
      this.pollFails = 0;
      if (this.destroyed) return;
      if (st && st.stats) this.stats = st.stats;
      this.applyLive(st, initial);
    } catch (err) {
      this.polling = false;
      if (this.destroyed) return;
      if (err.isAuth) { this.ctx.onAuthError(); return; }
      /* 일시적 실패도 버리지 않고 재시도한다(놓친 라운드 = 잘못된 타이머) */
      this.pollFails = (this.pollFails || 0) + 1;
      const delay = Math.min(4000, 700 * this.pollFails);
      setTimeout(() => { if (!this.destroyed) this.syncLive({ initial: false }); }, delay);
    }
  }

  applyLive(st, initial) {
    this.clockSkew = new Date(st.server_now).getTime() - Date.now();
    const r = st.round || {};
    // 연출 중에 다음 라운드가 시작되면 연출이 끝난 뒤 반영한다
    if (this.phase === 'playing' && this.roundNo !== r.no) { this.deferred = st; return; }
    this.liveBetMs = Number(st.bet_ms) || 15000;
    this.livePeriodMs = Number(st.period_ms) || 30000;
    if (st.shoe) this.applyShoe(st.shoe);

    const isNew = this.roundNo !== r.no;
    if (isNew) {
      this.roundNo = r.no;
      this.roundId += 1;
      /* 이번 정산 표시(당첨금)는 잠깐 유지한 뒤 지난 게임 기록으로 넘긴다 */
      if (this.settled) {
        const left = Math.max(0, (this.footHoldUntil || 0) - Date.now());
        clearTimeout(this._footTimer);
        this._footTimer = setTimeout(() => {
          if (this.destroyed) return;
          this.settled = null;
          this.paintFoot?.();
        }, left + 80);
      }
      this.roundEnds = new Date(r.ends_at).getTime() - this.clockSkew;
      this.closesAt = new Date(r.closes_at).getTime() - this.clockSkew;
      /* 마감 직전에 베팅을 잠그고 그 즉시 서버로 제출 */
      this.deadline = this.closesAt - LOCK_MS;
      this.roundStarted = new Date(r.started_at).getTime() - this.clockSkew;
      this.phase = 'betting';
      /* 처음 화면에 들어왔을 때: 지난 라운드까지만 그림장에 보인다 */
      if (this.roadUpTo === null) this.roadUpTo = this.roundNo - 1;
      else if (this.roadUpTo < this.roundNo - 1) this.roadUpTo = this.roundNo - 1;   // 지나간 라운드는 확정된 기록
      this.clearStage();
      this.clearResult();
      this.clearHighlights();
      this.hideNoMoreBets();
      this.clearBets(false);
      this.setStatus('BETTING OPEN', '베팅을 받고 있습니다');
      this.paintRing?.();
      this.restoreSlip();
      this.renderPlayers(r.no);
      const rn = this.q('[data-roundno]');
      if (rn) rn.textContent = `# ${r.no}`;
      /* 늦게 받은 라운드(이미 잠금 시간)라면 바로 마감 처리 → round_closed 방지 */
      if (this.serverNow() >= this.deadline) {
        this.setStatus('NO MORE BETS', '이번 라운드는 마감 직전입니다');
        this.closeLive();
      }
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
    this.renderRoad();
    this.renderRecent();
    this.renderTrend();
  }

  /* 슈 상태 — 새 슈로 바뀌면 그림장을 새 슈 기준으로 다시 그린다 */
  applyShoe(shoe) {
    if (!shoe) return;
    const prev = this.shoe?.no;
    const rotated = prev != null && Number(shoe.no) !== Number(prev);
    this.shoe = shoe;
    if (rotated) {
      this.roadUpTo = Math.min(this.roadUpTo ?? this.roundNo - 1, this.roundNo - 1);
      const burn = shoe.burn
        ? ` · 번 카드 ${rankLabel(shoe.burn.rank)}${SUIT[SUITS[Number(shoe.burn.suit)] || 's']}`
        : '';
      toast(`새 슈 #${shoe.no} 로 교체했습니다 (${shoe.total}장 · ${shoe.cut_pct}% 사용 시 교체${burn})`, { type: 'info', timeout: 2600, title: 'SHOE' });
      /* 새 슈 = 새 그림장: 이전 슈 기록을 즉시 지운다 */
      this.renderRoad();
      this.renderStats?.();
    }
    this.renderRoadMeta();
    this.syncShoe?.();
  }

  /* 카드 공개 연출이 끝난(roadUpTo) 라운드만, 이번 슈의 기록만 */
  roadEntries() {
    const upTo = this.roadUpTo;
    if (upTo === null || upTo === undefined) return [];
    let list = (this.shared || []).filter((h) => h.no <= upTo);
    const cur = this.shoe?.no;
    if (cur !== undefined && cur !== null) {
      const tagged = list.filter((h) => h.outcome && h.outcome.shoe_no !== undefined && h.outcome.shoe_no !== null);
      if (tagged.length) list = tagged.filter((h) => Number(h.outcome.shoe_no) === Number(cur));
    }
    return list;
  }

  renderRoad() {
    if (!this.road || !this.cfg.roadEntry) return;
    this.road.set(this.roadEntries().map((h) => this.cfg.roadEntry(h.outcome)).filter(Boolean));
    this.renderRoadMeta();
  }

  renderRoadMeta() {
    const el = this.q('[data-road-meta]');
    if (!el) return;
    el.textContent = this.shoe ? `SHOE #${this.shoe.no} · ${this.shoe.used}/${this.shoe.total}장` : 'AUTO';
  }

  tickLive() {
    if (this.destroyed || !this.roundNo) return;
    this.syncShoe?.();
    const now = this.serverNow();
    const bar = this.q('[data-timerbar]');
    const clock = this.q('[data-clock]');
    if (this.phase === 'betting') {
      const left = this.deadline - now;
      if (clock) { clock.hidden = false; clock.textContent = `${Math.max(0, left / 1000).toFixed(1)}s`; }
      if (bar) bar.style.width = `${Math.max(0, Math.min(100, (left / this.liveBetMs) * 100))}%`;
      const round = this.q('[data-round]');
      if (round) round.textContent = left <= 1500 ? 'BETTING CLOSING' : 'BETTING OPEN';
      const track = this.q('[data-track]');
      if (track) track.classList.toggle('is-closing', left <= 1500);
      if (left <= 0) this.closeLive();
    } else {
      /* PLAYING / RESULT / LOCKED — 카운트다운 링·초 표시를 숨긴다 */
      if (clock) clock.hidden = true;
      if (bar) bar.style.width = '0%';
    }
  }

  async closeLive() {
    if (this.phase !== 'betting') return;
    this.phase = 'locked';
    this.setStatus('NO MORE BETS', '베팅이 마감되었습니다');
    this.showNoMoreBets();
    const bar = this.q('[data-timerbar]');
    if (bar) bar.style.width = '0%';
    const track = this.q('[data-track]');
    if (track) track.classList.remove('is-closing');
    sound.lock();
    const bets = [...this.bets.entries()].map(([key, b]) => ({ key, ...b }));
    const total = this.totalBet();
    if (!bets.length || total < this.min) {
      this.setStatus('RESULT', '결과를 기다리고 있습니다');
      // 공개 시점에 맞춰 빠르게 결과를 확인한다
      for (let i = 0; i < 10; i += 1) {
        await this.wait(240);
        if (this.destroyed || this.shownRound === this.roundNo) return;
        if (this.phase !== 'locked') return;
        await this.syncLive({});
      }
      return;
    }
    this.captureBets();
    await this.submitLive(bets, total);
  }

  async submitLive(bets, total) {
    /* 마감 시각을 이미 지났다면 보내지 않는다(서버 round_closed 대신 정직한 안내) */
    if (this.closesAt && this.serverNow() > this.closesAt - 120) {
      this.phase = 'closed';
      this.setStatus('RESULT', '결과를 기다리고 있습니다');
      toast('이번 라운드는 마감 시각을 지나 참여하지 못했습니다. 베팅은 남겨 두었습니다 — 다음 라운드에서 재베팅을 눌러 주세요.', { type: 'info', title: '마감' });
      return;
    }
    this.phase = 'playing';
    this.setStatus('PLAYING', '베팅을 정산하고 있습니다');
    const key = randKey(`evo-${this.slug}`);
    const round = this.roundNo;
    this.pending = { bets, key, round };
    this.shownRound = round;          // 이 라운드 연출은 내 응답으로만
    const payload = bets.map((b) => ({ bet_type: b.type, value: b.value, amount: b.amount }));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await api.playBets({ slug: this.slug, bets: payload, key, live: true, no_commission: this.noCommission === true });
        this.pending = null;
        this.clearSlip();
        if (this.destroyed) return;
        /* 서버 정산은 이미 끝났지만 화면의 잔고는 결과가 공개된 뒤에 바꾼다.
           베팅 중에도, 카드 공개 중에도 잔고는 그대로 → 결과 후 순액만 한 번 반영 */
        this.pendingBalance = res.balance;
        this.settled = { net: res.net, bet: res.bet, payout: res.payout, round: res.round_no ?? round };
        this.lastSettle = { net: res.net, bet: res.bet, payout: res.payout, round_no: res.round_no ?? round };
        this.myRounds[res.round_no ?? round] = { bet: res.bet, payout: res.payout, net: res.net };
        if (res.result) {
          this.shared = this.shared.filter((h) => h.no !== (res.round_no ?? round)).concat([{ no: res.round_no ?? round, outcome: res.result }])
            .sort((a, b) => a.no - b.no);
          this.renderTrend();
        }
        this.phase = 'playing';
        await this.animateRound(res);
        if (this.destroyed) return;
        this.flushBalance();
        this.roadUpTo = Math.max(this.roadUpTo ?? 0, Number(res.round_no ?? round));
        this.renderRoad();
        this.renderRecent();
        this.showResult(res);
        this.pushRecent(res);
        this.phase = 'result';
        this.setStatus(res.net > 0 ? 'WIN' : res.net === 0 ? 'PUSH' : 'NO WIN', '');
        this.footHoldUntil = Date.now() + 5200;   // 당첨금 표시를 잠시 유지(다음 라운드가 바로 와도 읽을 시간)
        this.paintFoot?.();
        if (this.deferred) { const d = this.deferred; this.deferred = null; this.applyLive(d, false); }
        return;
      } catch (err) {
        this.pending = null;
        if (this.destroyed) return;
        if (err.isAuth) { this.ctx.onAuthError(); return; }
        this.flushBalance();
        if (err.isNetwork && attempt === 0) {
          /* 같은 idempotency_key 로 한 번만 재시도(이중 차감 없음) */
          await this.wait(320);
          continue;
        }
        if (err.code === 'round_closed' || err.code === 'round_missing') {
          this.phase = 'closed';
          this.shownRound = null;
          this.clearSlip();
          this.setStatus('RESULT', '결과를 기다리고 있습니다');
          toast('서버 라운드가 이미 마감되었습니다. 베팅은 남겨 두었습니다 — 다음 라운드에서 재베팅을 눌러 주세요.', { type: 'info', title: '마감' });
          return;
        }
        this.phase = 'result';
        this.setStatus('ERROR', err.message);
        this.showError(err, bets);
        return;
      }
    }
  }

  /* 베팅 없는 관전 연출 — 잔액 변동 없음 */
  async animateShared(outcome, res) {
    if (this.shownRound === this.roundNo) return;
    this.shownRound = this.roundNo;
    this.phase = 'playing';
    this.clearBets(false);
    /* 다음 라운드가 끝나면 지난 판 당첨금 표시는 즉시 사라진다 (v20) */
    if (this.settled) {
      this.settled = null;
      this._footKey = null;
      this.paintFoot?.();
    }
    this.setStatus('PLAYING', '결과를 공개합니다');
    const round = this.roundNo;
    await this.animateRound({ result: outcome, bet: 0, payout: 0, net: 0, balance: this.ctx.balance(), spectator: true });
    if (this.destroyed) return;
    this.roadUpTo = Math.max(this.roadUpTo ?? 0, Number(round));
    this.renderRoad();
    this.renderRecent();
    if (this.roundNo !== round) { this.phase = 'result'; return; }
    if (res) this.showResult(res); else this.showSpectatorResult(outcome);
    this.phase = 'result';
    this.setStatus('ROUND CLOSED', '');
    this.paintFoot?.();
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
    this.hideNoMoreBets();
    const el = this.q('[data-result]');
    if (!el) return;
    const net = Number(res.net) || 0;
    const zones = this.zoneResults(res);
    const even = net === 0 && zones.length > 1;
    const kind = net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose';
    const title = net > 0 ? 'WIN' : net === 0 ? (even ? 'EVEN' : 'PUSH') : 'NO WIN';
    if (!res.spectator) {
      if (net > 0) sound.win(net, Number(res.bet) || 0); else if (net < 0) sound.lose();
    }
    /* v32 — 그래프·하이로우: 결과를 무대 위에 겹치지 않는 얇은 인라인 한 줄로 보여 준다 */
    if (this.cfg.compactResult) {
      const kind2 = net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose';
      const tag = net > 0 ? 'WIN' : net === 0 ? 'EVEN' : 'NO WIN';
      el.hidden = false;
      el.className = `lv__result lvr ${kind2}`;
      el.innerHTML = `<b class="lvr__tag">${tag}</b>`
        + `<span class="lvr__txt">${esc(this.resultText(res))}</span>`
        + `<b class="lvr__net">${net > 0 ? '+' : net < 0 ? '-' : ''}${fmt(Math.abs(net))}</b>`
        + `<span class="lvr__bal">지급 ${fmt(res.payout)} · 보유 ${fmt(res.balance)}</span>`;
      return;
    }
    el.hidden = false;
    el.className = `lv__result ${kind}`;
    el.innerHTML = `
      <div class="lv__result-main">
        <b>${title}</b>
        <span>${esc(this.resultText(res))}</span>
        ${zones.length > 1 ? `<div class="lv__zones">${zones.map((z) => `<span class="zlog ${z.payout > z.bet ? 'is-win' : z.payout === 0 ? 'is-lose' : 'is-push'}">${esc(z.label)} <b>${z.payout === z.bet ? '반환' : z.payout > z.bet ? `+${fmt(z.payout - z.bet)}` : z.payout > 0 ? `반환 ${fmt(z.payout)}` : `-${fmt(z.bet)}`}</b></span>`).join('')}</div>` : ''}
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
    /* 결과 공개 전에 화면을 떠나도 정산된 잔고는 앱 상태에 남긴다 */
    if (this.pendingBalance !== null && this.pendingBalance !== undefined) {
      const next = this.pendingBalance;
      this.pendingBalance = null;
      try { this.ctx.onBalance(next); } catch { /* 무시 */ }
    }
  }

  /* 정산 잔고를 화면에 반영 — 카드 공개가 끝난 뒤 호출한다 */
  flushBalance() {
    if (this.pendingBalance === null || this.pendingBalance === undefined) return;
    const next = this.pendingBalance;
    this.pendingBalance = null;
    this.syncBalance(next);
  }

  /* ---------------- 수동 게임 공통 ---------------- */
  enterBetting() {
    this.phase = 'betting';
    this.setStatus('READY', '베팅 후 시작 버튼을 눌러 주세요');
    const round = this.q('[data-round]');
    if (round) round.textContent = 'PLACE YOUR BET';
    const clock = this.q('[data-clock]');
    if (clock) clock.textContent = '—';
    this.paintChipMenu();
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
/* ============================================================
   바카라 — 빅로드 · 중국점(빅아이보이/스몰로드/바퀴벌레) · 비드플레이트
   서버 공유 라운드 기록(승자)만으로 표준 규칙을 계산해 그린다.
   ============================================================ */
const BCT_ROWS = 6;          // 빅로드 6행
const BCT_MIN_COLS = 22;     // 그림장이 비어 보이지 않도록 채우는 최소 열(데스크톱 26px×22=572px)
const SUIT_OF = ['s', 'h', 'd', 'c'];   // 서버 evo_suit(): 0♠ 1♥ 2♦ 3♣

/** 표준 에볼루션 빅로드 배치 코어 (v20)
    - 같은 결과: 같은 열에서 아래로. 바닥(마지막 행)에 닿으면 오른쪽으로 꺾여(장줄 꼬리) 같은 행에 이어 붙인다.
    - 다른 결과: **직전 장줄이 시작된 열의 바로 다음 빈 열** 맨 위에서 시작한다.
      꼬리 끝 다음 열로 건너뛰면 위쪽에 빈칸이 생기므로(이전 버그), 시작 열 기준으로 채운다.
    - 무(tie): 칸을 차지하지 않고 직전 원에 표시(연속 무는 숫자). 첫 수부터 무면 빗금만 있는 칸.
    seq: [{ w, tie, lit, pp, bp }] */
function bigRoadCore(seq, rows, { overlay = false } = {}) {
  const grid = Array.from({ length: rows }, () => []);
  const occ = (c, r) => !!(grid[r] && grid[r][c]);
  let last = null;                 // 마지막 결과 문자
  let col = -1;
  let row = -1;                    // 마지막 칸
  let startCol = -1;               // 지금 장줄이 시작된 열
  for (const e of seq) {
    if (!e) continue;
    if (e.tie) {
      if (col >= 0 && row >= 0 && occ(col, row)) grid[row][col].ties += 1;
      else if (col < 0) {
        /* 첫 라운드부터 무 — 빗금만 있는 칸. 다음 결과는 그 아래 칸에서 시작한다 */
        if (grid[0][0]) grid[0][0].ties += 1;
        else grid[0][0] = { w: 't', ties: 1, solo: true };
      }
      continue;
    }
    const w = e.w;
    if (!w) continue;
    if (last !== null && w === last) {
      if (row + 1 < rows && !occ(col, row + 1)) row += 1;      // 같은 결과 → 아래로
      else { let c = col + 1; while (occ(c, rows - 1)) c += 1; col = c; row = rows - 1; } // 용꼬리
    } else if (last === null) {
      col = 0; row = 0;
      if (overlay && grid[0][0]?.solo) row = 1;                // 첫 무 빗금 아래부터
      startCol = 0;
    } else {
      /* 새 장줄 — 직전 장줄이 시작된 열의 바로 다음 빈 열 (빈칸 0) */
      let c = startCol + 1;
      while (occ(c, 0)) c += 1;
      col = c; row = 0; startCol = c;
    }
    grid[row][col] = { w, ties: 0, pp: !!e.pp, bp: !!e.bp, lit: e.lit || 0 };
    last = w;
  }
  let nCols = 0;
  for (let c = 0; c < 400; c += 1) {
    if (grid.some((r) => r[c])) nCols = c + 1; else break;
  }
  const heights = [];
  for (let c = 0; c < nCols; c += 1) heights.push(grid.reduce((n, r) => n + (r[c] ? 1 : 0), 0));
  return { grid, nCols, heights, cols: grid, lastCol: col, lastRow: row, lastW: last, lastStart: startCol };
}

/** 다음 칸 위치 — 그 결과(같은 색/다른 색)가 나왔을 때 놓일 자리 */
function bigRoadNext(lay, pick, rows) {
  const { grid, lastCol, lastRow, lastW, lastStart } = lay;
  if (lastW === null || lastW === undefined) return { c: 0, r: grid[0]?.[0]?.solo ? 1 : 0 };
  if (lastW === pick) {
    if (lastRow + 1 < rows && !grid[lastRow + 1]?.[lastCol]) return { c: lastCol, r: lastRow + 1 };
    let c = lastCol + 1;
    while (grid[rows - 1]?.[c]) c += 1;
    return { c, r: rows - 1 };
  }
  let c = (lastStart ?? lastCol) + 1;
  while (grid[0]?.[c]) c += 1;
  return { c, r: 0 };
}

/** 서버 결과 → 빅로드 좌표(행·열). 타이는 직전 칸에 빗금으로 붙는다.
    opts.tie = 'overlay' 이면 타이가 칸을 차지하지 않고 직전 원 위의 초록 빗금이 되며,
    첫 라운드가 무여도 그 자리에 빗금만 남긴다(XXXtreme 전용). litOf 는 배당 적중(2배 이상) 표시용. */
function bacRoadLayout(outcomes, rows = BCT_ROWS, opts = {}) {
  const overlay = opts.tie === 'overlay';
  const litOf = typeof opts.litOf === 'function' ? opts.litOf : null;
  const seq = [];
  for (const o of outcomes) {
    const win = o?.winner;
    if (!win) continue;
    const w = win === 'player' ? 'p' : win === 'banker' ? 'b' : null;
    seq.push({
      w: w || '',
      tie: win === 'tie',
      pp: !!o.player_pair,
      bp: !!o.banker_pair,
      lit: litOf ? (litOf(o) || 0) : 0,
    });
  }
  return bigRoadCore(seq, rows, { overlay });
}

/** 금액 표기 — 만/억 단위 축약 (33.5만 · 70,000 · 189만) */
function fmtK(n) {
  const v = Math.round(Number(n) || 0);
  if (v >= 100000000) return `${(v / 100000000).toFixed(1).replace(/\.0$/, '')}억`;
  if (v >= 10000) return `${(v / 10000).toFixed(1).replace(/\.0$/, '')}만`;
  return fmt(v);
}

/** 구역별 참가 인원(장식) — 테이블 관전 인원과 구역 비중으로만 계산한다 */
function zonePeople(amount, total, crowd) {
  if (!amount || !total) return 0;
  const c = Math.max(0, Number(crowd) || 0);
  return Math.max(1, Math.round((c * amount) / total));
}

/** 중국점 3종 — 완성된 열만 대상으로 "k열 전과 높이가 같으면 빨강, 다르면 파랑" */
function bacChinaMarks(heights) {
  const n = heights.length;
  const build = (start, k) => {
    const out = [];
    for (let i = start; i <= n - 2; i += 1) out.push({ red: heights[i] === heights[i - k] });
    return out;
  };
  return { beb: build(2, 2), sm: build(3, 3), pig: build(4, 4) };
}

/** 다음 판 P/B 예측 3종(참고용) — 실제 기록에서 결정적으로 계산 */
function bacPredict(outcomes) {
  const seq = outcomes.map((o) => o?.winner).filter((w) => w === 'player' || w === 'banker' || w === 'tie');
  const p = [false, false, false];
  const b = [false, false, false];
  const last = seq[seq.length - 1];
  if (last === 'player') p[0] = true;
  if (last === 'banker') b[0] = true;
  const tail = seq.slice(-3);
  const pc = tail.filter((w) => w === 'player').length;
  const bc = tail.filter((w) => w === 'banker').length;
  if (pc > bc) p[1] = true; else if (bc > pc) b[1] = true;
  if (seq.length >= 9) {
    const pat = seq.slice(-4).join('|');
    for (let j = seq.length - 8; j >= 0; j -= 1) {
      if (seq.slice(j, j + 4).join('|') === pat) {
        const nxt = seq[j + 4];
        if (nxt === 'player') p[2] = true;
        else if (nxt === 'banker') b[2] = true;
        break;
      }
    }
  }
  return { p, b };
}

class BacRoads {
  constructor({ big, beads, china, tieOverlay = false, litOf = null, tailCols = 0 }) {
    this.big = big;
    this.beads = beads;
    this.china = china;
    this.tieOverlay = !!tieOverlay;   // 무를 직전 원 위 초록 빗금으로 그린다
    this.litOf = litOf;               // 배당 적중 라운드 판별(노란/빨간 테두리)
    this.tailCols = Math.max(0, Number(tailCols) || 0);   // 항상 비워 두는 오른쪽 열 수
    this.outcomes = [];
    this.folded = false;
  }

  layout() {
    return bacRoadLayout(this.outcomes, BCT_ROWS, {
      tie: this.tieOverlay ? 'overlay' : 'cell',
      litOf: this.litOf,
    });
  }

  set(outcomes) {
    this.outcomes = Array.isArray(outcomes) ? outcomes.slice(-240) : [];
    this.render();
  }

  /* 다음 판 예측 칸 — 누른 색(P/B)이면 그 결과가 놓일 자리를 계산한다 */
  nextCell() {
    if (!this.predict) return null;
    return bigRoadNext(this.layout(), this.predict, BCT_ROWS);
  }

  /* 화면 폭을 가득 채우는 최소 열 수 — 그림장이 오른쪽에 비어 보이지 않게 */
  fillCols(host, cellVar, fallback) {
    const sc = host?.parentElement;
    const avail = sc?.clientWidth || 0;
    if (!avail) return fallback;
    const cw = parseFloat(getComputedStyle(host).getPropertyValue(cellVar)) || 14;
    return Math.max(fallback, Math.ceil((avail + 1) / cw));
  }

  render() {
    const { grid, nCols, heights } = this.layout();
    const pred = this.nextCell();
    const minCols = this.big ? this.fillCols(this.big, '--rdw', BCT_MIN_COLS) : BCT_MIN_COLS;
    const cols = Math.max(nCols + this.tailCols, minCols, pred ? pred.c + 1 : 0);

    if (this.big) {
      let html = '';
      for (let r = 0; r < BCT_ROWS; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cell = grid[r]?.[c];
          if (!cell) {
            if (pred && pred.c === c && pred.r === r) {
              html += `<span class="rd__c is-pred is-pred-${this.predict}" data-predcell><i></i></span>`;
            } else html += '<span class="rd__c"></span>';
            continue;
          }
          const cls = cell.w === 'p' ? 'is-p' : cell.w === 'b' ? 'is-b' : 'is-t';
          const litVal = cell.lit || 0;
          const lit = litVal ? (Number(litVal) >= 8 ? ' is-lit is-lit-red' : ' is-lit') : '';
          if (this.tieOverlay && (cell.w === 't' || cell.ties)) {
            /* 무 — 칸을 차지하지 않고 직전 원 위에 초록 빗금을 긋고, 연속 무는 숫자로 센다 */
            const ties = cell.ties || 1;
            const solo = cell.w === 't';
            const circle = solo ? '' : '<i></i>';
            const dots = solo ? ''
              : `${cell.pp ? '<span class="rd__dot rd__dot--p"></span>' : ''}${cell.bp ? '<span class="rd__dot rd__dot--b"></span>' : ''}`;
            html += `<span class="rd__c ${cls} has-tie${solo ? ' is-solo' : ''}${lit}">`
              + `${circle}${dots}<s class="rd__tie"></s>${ties >= 2 ? `<u>${ties}</u>` : ''}</span>`;
            continue;
          }
          const ties = cell.w === 't' ? 1 : cell.ties;
          const dots = `${cell.pp ? '<span class="rd__dot rd__dot--p"></span>' : ''}${cell.bp ? '<span class="rd__dot rd__dot--b"></span>' : ''}`;
          html += `<span class="rd__c ${cls}${lit}"><i></i>${dots}${ties >= 2 ? `<u>${ties}</u>` : ''}</span>`;
        }
      }
      this.big.style.setProperty('--rcols', String(cols));
      this.big.innerHTML = html;
      const sc = this.big.parentElement;
      /* 기록이 화면 폭을 넘으면 항상 오른쪽 끝(최신)으로 — 오래된 왼쪽 열은 잘려 나간다 */
      if (sc && !this.folded) sc.scrollLeft = Math.max(0, sc.scrollWidth - sc.clientWidth);
    }

    if (this.beads) {
      /* 비드플레이트 — 흰 바탕에 정사각 칸만 까는 빈 격자.
         이번 업데이트에서는 칸 안에 결과를 그리지 않는다(요청).
         기록 자체(this.outcomes)와 칸의 data-win 은 그대로 두어, 나중에 표시만 켜면 된다. */
      const list = this.outcomes.slice();
      const sc = this.beads.parentElement;
      const h = sc?.clientHeight || 0;
      const w = sc?.clientWidth || 0;
      const rowH = (h || 96) / BCT_ROWS;
      /* 칸이 정사각형에 가깝게, 그림장 폭을 남김없이 채우는 열 수 */
      const cols = Math.max(6, Math.floor((w || rowH * 6) / rowH));
      this.beads.style.setProperty('--bdw', `${((w || rowH * cols) / cols).toFixed(2)}px`);
      let html = '';
      for (let i = 0; i < cols * BCT_ROWS; i += 1) {
        const o = list[i];
        const k = !o ? '' : o.winner === 'player' ? 'p' : o.winner === 'banker' ? 'b' : 't';
        html += k ? `<span class="bd__c" data-win="${k}"></span>` : '<span class="bd__c"></span>';
      }
      this.beads.innerHTML = html;
      this.beads.dataset.count = String(list.length);
      if (sc) { sc.scrollTop = 0; sc.scrollLeft = 0; }
    }

    const marks = bacChinaMarks(heights);
    const put = (host, list, minCells) => {
      if (!host) return;
      const fill = this.fillCols(host, '--cdw', minCells);
      const cells = Math.max(list.length + (this.predict ? 1 : 0), fill);
      let html = '';
      for (let i = 0; i < cells; i += 1) {
        const m = list[i];
        if (i === list.length && this.predict) {
          /* 다음 예상 위치 — 누른 색으로 깜빡이는 칸 */
          html += `<span class="cg__c is-pred is-pred-${this.predict}" data-predcell><i></i></span>`;
          continue;
        }
        html += m ? `<span class="cg__c${m.red ? ' is-r' : ''}"><i></i></span>` : '<span class="cg__c"></span>';
      }
      host.innerHTML = html;
      const sc = host.parentElement;
      const used = list.length + (this.predict ? 1 : 0);
      if (sc) sc.scrollLeft = used > fill ? sc.scrollWidth - sc.clientWidth : 0;
    };
    put(this.china?.beb, marks.beb, 26);
    put(this.china?.sm, marks.sm, 26);
    put(this.china?.pig, marks.pig, 26);
  }
}

/* ============================================================
   바카라
   ============================================================ */
class BaccaratTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true,
      road: false,
      pays: [
        ['플레이어', '1:1 · 2.00×'], ['뱅커', '0.95:1 · 1.95×'], ['타이', '8:1 · 9.00×'],
        ['플레이어·뱅커 페어', '11:1 · 12.00×'], ['플레이어·뱅커 보너스', '1~30:1'],
        ['퍼펙트 페어', '한쪽 25:1 · 양쪽 200:1'], ['극상의 6', '15:1'], ['이더 페어', '5:1 · 6.00×'],
      ],
      rules: [
        '플레이어(P)와 뱅커(B) 중 9에 가까운 쪽이 이깁니다. 10·J·Q·K는 0, A는 1로 계산합니다.',
        '양쪽 첫 두 장의 합이 8·9(내추럴)면 더 받지 않습니다.',
        '플레이어 합이 0~5면 한 장 더 받고, 뱅커는 플레이어 3번째 카드에 따라 규칙대로 받습니다.',
        '타이(T)가 나오면 플레이어·뱅커 베팅은 반환되고 타이 베팅만 8:1로 지급됩니다.',
        '통계 바의 0% 버튼으로 수수료를 끄면(OFF=5%) 뱅커 1.95배·극상의 6 숨김, 켜면(ON) 뱅커 1:1(6으로 승리하면 0.5:1 = 1.5배)·극상의 6(15:1) 사용.',
        '플레이어·뱅커 보너스 베팅은 본 베팅(플레이어+뱅커+타이) 합계의 50%까지만 걸 수 있습니다.',
        '그림장의 BEB·SR·CP은 빅아이보이·스몰로드·바퀴벌레 중국점입니다. 그림장은 가로로 밀어 2페이지(확대 비드플레이트)로 전환됩니다.',
      ],
      tip: '사이드 베팅은 서버가 카드·무늬로 판정합니다. 타이에서 플레이어·뱅커 베팅은 반환됩니다.',
      init: (s) => s.initBoard(),
      clearStage: (s) => s.resetStage(),
      animate: (s, res) => s.animateDeal(res),
      resultText: (res) => {
        const r = res.result || {};
        const w = { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner] || '—';
        const tags = [];
        if (r.player_pair) tags.push('P페어');
        if (r.banker_pair) tags.push('B페어');
        if (r.perfect_pair) tags.push('퍼펙트');
        if (r.winner === 'banker' && r.banker_total === 6) tags.push('극상의 6');
        return `P ${r.player_total} : ${r.banker_total} B · ${w} 승${tags.length ? ` · ${tags.join(' ')}` : ''}`;
      },
    });
    /* 기본 선택 칩 — v31: 이 방의 최소 금액 칩(공통 규칙)을 그대로 쓴다.
       (예전에는 바카라만 10,000 을 기본으로 잡았으나, 최소 금액 칩 기본 선택으로 통일) */
    this.revealed = { player: [], banker: [] };
    this.shared = [];
    this.boardReady = false;
    this.noCommission = true;     // 통계 바 0% = 노커미션 모드 (기본 ON)
    this.predict = null;          // 다음 판 예측: null | 'p' | 'b'
    this.page = 0;                // 그림장 1·2 페이지
  }

  /* ---------------- 마크업 ---------------- */
  shellHTML() {
    const g = this.game;
    const room = this.room;
    const name = room?.name || g.name;
    const no = room?.no || '01';
    const zone = (type, cls, label, odds, sub) => `
      <button type="button" class="bct__zone ${cls}" data-bet-type="${type}" data-bet-label="${label}" aria-label="${label}${odds ? ` ${odds}` : ''} 베팅">
        <span class="bct__pct" data-pct style="--v:0"><b>0%</b></span>
        <span class="bct__zinfo"><b data-zoneamt></b></span>
        <span class="bct__zlabel">${label}${odds ? `<i>${odds}</i>` : ''}</span>
        <span class="bct__spot" data-betspot></span>
        ${sub ? `<span class="bct__zsub">${sub}</span>` : ''}
      </button>`;
    const side = (type, cls, nm, od) => `
      <button type="button" class="bct__side ${cls}" data-bet-type="${type}" data-bet-label="${nm}" aria-label="${nm} ${od} 베팅">
        <span class="bct__side-nm">${nm}</span><span class="bct__side-od">${od}</span>
        <span class="bct__spot bct__spot--side" data-betspot></span>
      </button>`;
    const hand = (k, tag) => `
      <div class="bct__hand bct__hand--${k === 'player' ? 'p' : 'b'}" data-cards="${k}">
        <div class="bct__slots"><span class="bct__slot" data-slot="0"></span><span class="bct__slot" data-slot="1"></span><span class="bct__slot bct__slot--bonus" data-slot="2"></span></div>
        <b class="bct__score is-empty" data-score="${k}"></b>
        <span class="bct__pair" data-pair="${k}" hidden>PAIR</span>
      </div>`;
    return `
    <div class="lv lv--baccarat">
      <div class="bct" data-bct>
        <section class="bct__stage" data-stage aria-label="라이브 바카라 무대">
          <div class="bct__room" aria-hidden="true">
            <span class="bct__wall"></span>
            <span class="bct__arch"></span>
            <span class="bct__pillar bct__pillar--l"></span>
            <span class="bct__pillar bct__pillar--r"></span>
            <span class="bct__curtain bct__curtain--l"></span>
            <span class="bct__curtain bct__curtain--r"></span>
            <span class="bct__chair"></span>
          </div>
          <span class="bct__dealer" aria-hidden="true">${dealerPortrait()}</span>
          <div class="bct__felt" aria-hidden="true"></div>
          <div class="bct__hands">
            ${hand('player', 'P')}
            ${hand('banker', 'B')}
          </div>
          <div class="bct__shoe" data-shoe aria-hidden="true">
            <span class="bct__shoe-cards"><i></i><i></i><i></i></span>
            <span class="bct__shoe-body"><span class="bct__shoe-lamp"></span><span class="bct__shoe-label">SHOE</span></span>
          </div>
          <div class="bct__topbar">
            <a class="bct__back" href="#/lobby" aria-label="로비로 돌아가기">${icons.arrowLeft}</a>
            <span class="bct__live"><i class="dot dot--live"></i>LIVE</span>
            <b data-round>—</b>
            <span data-clock>—</span>
          </div>
          <div class="bct__ring" data-ring aria-label="다음 라운드까지 남은 시간">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="ring__bg" cx="50" cy="50" r="45"></circle>
              <circle class="ring__fg" data-ringarc cx="50" cy="50" r="45"></circle>
            </svg>
            <b data-ringnum>—</b>
          </div>
          <div class="bct__nomore" data-nomore hidden aria-live="assertive">
            <b>NO MORE BETS</b>
            <span>베팅 마감</span>
          </div>
          <div class="bct__result" data-result hidden></div>
        </section>

        <section class="bct__board" aria-label="그림장" data-pages-host data-page-on="0">
          <div class="bct__pgclip">
            <div class="bct__pages" data-pages>
              <div class="bct__page" data-page="0">
                <div class="bct__roadcard">
                  <div class="bct__roadaside">
                    <div class="bct__bigroad">
                      <div class="bct__bigscroll" data-bigscroll><div class="rd" data-bigroad></div></div>
                    </div>
                    <div class="bct__china" data-chinawrap>
                      <div class="cg cg--beb"><div class="cgscroll"><div class="cg__cells" data-china="beb"></div></div></div>
                      <div class="cg cg--sm"><div class="cgscroll"><div class="cg__cells" data-china="small"></div></div></div>
                      <div class="cg cg--pig"><div class="cgscroll"><div class="cg__cells" data-china="pig"></div></div></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="bct__statbar">
            <button type="button" class="bst__fee is-on" data-fee-toggle aria-pressed="true" title="뱅커 수수료 토글 · 0% = 노커미션(극상의 6 사용)">
              <b data-fee>0%</b>
            </button>
            <b class="bst__n" data-hands>#—</b>
            <span class="bst__c bst__c--p"><i>P</i><b data-cnt-p>0</b></span>
            <span class="bst__c bst__c--b"><i>B</i><b data-cnt-b>0</b></span>
            <span class="bst__c bst__c--t"><i>T</i><b data-cnt-t>0</b></span>
            <button type="button" class="bst__pred bst__pred--p" data-pred-p aria-pressed="false" aria-label="플레이어 다음 칸 예측">
              <b>P</b><i></i><i></i><i></i>
            </button>
            <button type="button" class="bst__pred bst__pred--b" data-pred-b aria-pressed="false" aria-label="뱅커 다음 칸 예측">
              <b>B</b><i></i><i></i><i></i>
            </button>
            <button type="button" class="bst__fold" data-roadfold aria-expanded="true" aria-label="중국점 접기" title="중국점 접기/펼치기">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14l6-6 6 6"/><path d="M6 19l6-6 6 6"/></svg>
            </button>
          </div>
        </section>

        <section class="bct__bets" aria-label="베팅 구역">
          <div class="bct__main">
            ${zone('player', 'bct__zone--p', '플레이어', '', '')}
            ${zone('tie', 'bct__zone--t', '무', '8:1', '')}
            ${zone('banker', 'bct__zone--b', '뱅커', '', '')}
          </div>
          <div class="bct__row bct__row--quad">
            ${side('player_pair', 'is-p', '플레이어 페어', '11:1')}
            ${side('player_bonus', 'is-p', '플레이어 보너스', '1~30:1')}
            ${side('banker_bonus', 'is-b', '뱅커 보너스', '1~30:1')}
            ${side('banker_pair', 'is-b', '뱅커 페어', '11:1')}
          </div>
          <div class="bct__row bct__row--tri">
            ${side('perfect_pair', 'is-bronze', '퍼펙트 페어 하나', '25:1')}
            ${side('super_six', 'is-purple', '극상의 6', '15:1')}
            ${side('either_pair', 'is-bronze', '이더 페어', '5:1')}
          </div>
        </section>

        <section class="bct__ctrl" aria-label="베팅 도구">
          <div class="bct__grp">
            <a class="cbtn" href="#/lobby" aria-label="로비로">${icons.home}</a>
            <span class="clabel">실행 취소하다</span>
            <button type="button" class="cbtn" data-undo aria-label="직전 베팅 취소">${icons.undo}</button>
          </div>
          <div class="bct__chipwrap">
            <div class="bct__chipmenu" data-chipmenu hidden role="group" aria-label="칩 선택">${this.chipMenuHTML()}</div>
            <button type="button" class="bct__stack" data-chipstack aria-haspopup="true" aria-expanded="false" aria-label="칩 선택하기">
              <span data-stackface></span>
            </button>
            <span class="bct__lock" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/></svg>
            </span>
          </div>
          <div class="bct__grp bct__grp--r">
            <button type="button" class="cbtn cbtn--x2" data-rebet-x2 aria-label="현재 베팅 2배 또는 이전 베팅">
              <b data-redouble>×2</b>
            </button>
            <span class="clabel" data-redouble-cap>2배로 하다</span>
            <button type="button" class="cbtn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
            </button>
          </div>
        </section>

        ${this.menuHTML()}

        <div class="bct__foot">
          <div class="bct__foot-l">
            <span class="bct__footmain" aria-live="polite" aria-atomic="true">
              <em data-footlabel>총 베팅금</em><b data-total>₩0</b><small data-betcount></small>
            </span>
            <span><em>잔고</em><b data-bal>₩0</b></span>
          </div>
          <div class="bct__foot-r">
            <span class="bct__footno" data-roundno>#—</span>
            <span class="bct__foottb"><b>${esc(name)} ${esc(no)}</b><em>₩${fmt(this.min)} - ${fmt(this.max)}</em></span>
          </div>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 바인딩 ---------------- */
  bindShell() {
    super.bindShell();
    /* 수수료 0% / 5% 토글 (노커미션 모드) */
    this.q('[data-fee-toggle]')?.addEventListener('click', () => { sound.click(); this.setCommission(!this.noCommission); });
    /* 다음 판 P/B 예측 버튼 */
    this.q('[data-pred-p]')?.addEventListener('click', (e) => { e.stopPropagation(); sound.click(); this.setPredict('p'); });
    this.q('[data-pred-b]')?.addEventListener('click', (e) => { e.stopPropagation(); sound.click(); this.setPredict('b'); });
    /* 그림장 좌우 스와이프 · 도트 전환 */
    this.bindPager();
    /* 중국점 영역은 확대 없이 그대로 보여 준다(기록은 계속 쌓인다) */
    /* 중국점 접기/펼치기 */
    this.q('[data-chinatoggle]')?.addEventListener('click', (e) => {
      const w = this.q('[data-chinawrap]');
      const b = e.currentTarget;
      if (!w) return;
      w.hidden = !w.hidden;
      b.setAttribute('aria-expanded', String(!w.hidden));
      if (!w.hidden && this.road) this.road.render();
      sound.click();
    });
    /* 그림장 접기/펼치기 — 통계 바 버튼 */
    this.q('[data-roadfold]')?.addEventListener('click', (e) => {
      const card = this.q('.bct__roadcard');
      const folded = !card?.classList.contains('is-fold');
      card?.classList.toggle('is-fold', folded);
      e.currentTarget.classList.toggle('is-fold', folded);
      e.currentTarget.setAttribute('aria-expanded', String(!folded));
      e.currentTarget.setAttribute('aria-label', folded ? '중국점 펼치기' : '중국점 접기');
      this.boardFolded = folded;
      if (this.road) { this.road.folded = folded; this.road.render(); }
      sound.click();
    });
  }

  initBoard() {
    this.road = new BacRoads({
      big: this.q('[data-bigroad]'),
      beads: this.q('[data-bead]'),
      china: {
        beb: this.q('[data-china="beb"]'),
        sm: this.q('[data-china="small"]'),
        pig: this.q('[data-china="pig"]'),
      },
    });
    this.road.set([]);
    this.boardReady = true;
    this.paintChipFace();
    this.paintZoneAmounts();
    this.renderTotal();
    this.setCommission(this.noCommission, { announce: false });
    this.renderDetail();
    this.paintFoot();
  }

  /* ============================================================
     수수료 0%/5% 토글 (노커미션 모드)
       ON  : 뱅커 2.00x · 극상의 6(15:1) 표시·베팅 가능
       OFF : 뱅커 1.95x · 극상의 6 숨김(칩이 올라가 있으면 제거)
     ============================================================ */
  setCommission(on, { announce = true } = {}) {
    this.noCommission = !!on;
    const btn = this.q('[data-fee-toggle]');
    if (btn) {
      btn.setAttribute('aria-pressed', String(this.noCommission));
      btn.classList.toggle('is-on', this.noCommission);
      btn.classList.toggle('is-off', !this.noCommission);
    }
    const fee = this.q('[data-fee]');
    if (fee) fee.textContent = this.noCommission ? '0%' : '5%';
    this.$$('[data-bet-type="super_six"]').forEach((el) => { el.hidden = !this.noCommission; });
    this.q('.bct__row--tri')?.classList.toggle('is-two', !this.noCommission);
    const odds = this.q('[data-banker-odds]');
    if (odds) odds.textContent = this.noCommission ? '1:1 · 6 승리 0.5:1' : '1:1 · 1.95x';
    this.$$('[data-pays-row="뱅커"] b').forEach((b) => { b.textContent = this.noCommission ? '1:1 · 6→0.5:1 (1.5×)' : '1.95×'; });
    this.$$('[data-pays-row="극상의 6"]').forEach((el) => { el.hidden = !this.noCommission; });
    if (!this.noCommission) {
      const key = 'super_six|';
      const cur = this.bets.get(key);
      if (cur) {
        this.bets.delete(key);
        this.order = this.order.filter((o) => o.key !== key);
        const el = this.zoneEl(key);
        if (el) this.paintSpot(el, 0);
        toast(`수수료 모드에서는 극상의 6을 쓸 수 없어 ${fmt(cur.amount)} 칩 베팅을 취소했습니다.`, { type: 'info', timeout: 2600 });
      }
    }
    this.renderTotal();
    if (announce) {
      toast(this.noCommission
        ? '노커미션 모드 — 뱅커 1:1(6으로 승리 시 0.5:1), 극상의 6(15:1) 사용 가능'
        : '수수료 모드 — 뱅커 1.95배(5%), 극상의 6 숨김',
      { type: 'ok', timeout: 2200 });
    }
  }

  /* ============================================================
     그림장 2페이지 — 좌우 스와이프 / 마우스 드래그 / 휠 / 도트·탭
     ============================================================ */
  bindPager() {
    const wrap = this.q('[data-pages]');
    const host = this.q('[data-pages-host]');
    if (!wrap) return;
    this.page = 0;
    /* v20: 비드플레이트 페이지를 없애 페이지는 1장(빅로드·중국점)뿐이다 */
    const maxPage = Math.max(0, wrap.children.length - 1);
    if (!maxPage) { host?.setAttribute('data-page-on', '0'); return; }
    const apply = (animate = true) => {
      if (!wrap.clientWidth) return;
      wrap.style.transition = animate ? 'transform .34s cubic-bezier(.2,.8,.2,1)' : 'none';
      wrap.style.transform = `translateX(${-this.page * wrap.clientWidth}px)`;
      this.$$('[data-goto]').forEach((d) => {
        const on = Number(d.dataset.goto) === this.page;
        d.classList.toggle('is-on', on);
        d.setAttribute('aria-selected', String(on));
      });
      host?.setAttribute('data-page-on', String(this.page));
    };
    this.applyPage = apply;
    this.gotoPage = (i) => { this.page = Math.max(0, Math.min(maxPage, i)); apply(); };
    this.$$('[data-goto]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      sound.click();
      this.gotoPage(Number(b.dataset.goto));
    }));

    let sx = 0; let sy = 0; let dx = 0; let tracking = false; let axis = null; let blocked = false;
    const onDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      tracking = true; sx = e.clientX; sy = e.clientY; dx = 0; axis = null; blocked = false;
    };
    const onMove = (e) => {
      if (!tracking) return;
      dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (axis === null) {
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
        axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
        /* 그림장이 아직 그 방향으로 스크롤될 수 있으면 스크롤을 우선한다(끝에 닿으면 페이지 전환) */
        const sc = e.target.closest?.('.bct__bigscroll, .cgscroll');
        if (axis === 'x' && e.pointerType !== 'mouse' && sc) {
          const room = sc.scrollWidth - sc.clientWidth;
          if (dx < 0 ? sc.scrollLeft < room - 2 : sc.scrollLeft > 2) blocked = true;
        }
      }
      if (axis !== 'x' || blocked) return;
      e.preventDefault();
      wrap.style.transition = 'none';
      wrap.style.transform = `translateX(${-this.page * wrap.clientWidth + dx}px)`;
    };
    const onUp = () => {
      if (!tracking) return;
      tracking = false;
      this._pagerDragged = axis === 'x' && Math.abs(dx) > 8;
      if (axis === 'x' && !blocked && Math.abs(dx) > 46) this.gotoPage(this.page + (dx < 0 ? 1 : -1));
      else if (axis === 'x') apply();
    };
    const onWheel = (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      if (this._wheelAt && Date.now() - this._wheelAt < 360) return;
      this._wheelAt = Date.now();
      e.preventDefault();
      this.gotoPage(this.page + (e.deltaX > 0 ? 1 : -1));
    };
    const onResize = () => { apply(false); this.road?.render(); };
    wrap.addEventListener('pointerdown', onDown);
    wrap.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    wrap.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);
    /* 처음 한 번만 — 그림장을 밀어 2페이지로 넘어간다는 안내 */
    try {
      if (!sessionStorage.getItem('evo.bac.swipehint')) {
        sessionStorage.setItem('evo.bac.swipehint', '1');
        setTimeout(() => toast('그림장을 옆으로 밀면 비드플레이트가 열립니다.', { type: 'info', timeout: 2800 }), 1400);
      }
    } catch { /* 저장 불가 */ }
    this._pagerCleanup = () => {
      wrap.removeEventListener('pointerdown', onDown);
      wrap.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      wrap.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
    };
  }

  /* 다음 판 P/B 예측 — 누른 색의 다음 칸이 깜빡인다 */
  setPredict(side) {
    this.predict = this.predict === side ? null : side;
    const on = (v) => this.predict === v;
    [['[data-pred-p]', 'p'], ['[data-pred-b]', 'b']].forEach(([sel, v]) => {
      const el = this.q(sel);
      if (!el) return;
      el.classList.toggle('is-active', on(v));
      el.setAttribute('aria-pressed', String(on(v)));
    });
    if (this.road) { this.road.predict = this.predict; this.road.render(); }
    if (this.predict) {
      toast(this.predict === 'p' ? '플레이어(P) 예측 — 다음 칸이 파랗게 깜빡입니다' : '뱅커(B) 예측 — 다음 칸이 빨갛게 깜빡입니다',
        { type: 'ok', timeout: 1700 });
    }
  }

  /* 2페이지 — 비드플레이트(6줄 빈 격자). 기록 수는 격자에만 반영되고 숫자는 띄우지 않는다. */
  renderDetail() {}

  destroy() {
    document.removeEventListener('click', this._outside);
    this._pagerCleanup?.();
    super.destroy();
  }

  /* ---------------- 칩 ---------------- */
  paintSpot(el, amount) {
    const spot = el?.querySelector('[data-betspot]');
    if (!spot) return;
    if (!amount) {
      spot.innerHTML = '';
      el.classList.remove('has-bet');
      return;
    }
    el.classList.add('has-bet');
    const big = el.classList.contains('zb') || el.classList.contains('bct__zone');
    spot.innerHTML = this.chipEl(amount, '', big ? 38 : 22);
    const chip = spot.firstElementChild;
    if (chip?.animate) {
      chip.animate([{ transform: 'scale(.55) translateY(-10px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1.4)' });
    }
  }

  /* ---------------- 금액 · 비율 ---------------- */
  paintZoneAmounts() {
    const set = (type, amount, total) => {
      const el = this.q(`[data-bet-type="${type}"]`);
      if (!el) return;
      const amt = el.querySelector('[data-zoneamt]');
      if (amt) amt.textContent = amount > 0 ? `₩ ${fmtK(amount)}` : '';
      const ring = el.querySelector('[data-pct]');
      const pct = total > 0 ? Math.round((amount / total) * 100) : 0;
      if (ring) {
        ring.style.setProperty('--v', String(pct));
        const b = ring.querySelector('b');
        if (b) b.textContent = `${pct}%`;
      }
    };
    const p = this.bets.get('player|')?.amount || 0;
    const b = this.bets.get('banker|')?.amount || 0;
    const t = this.bets.get('tie|')?.amount || 0;
    const total = p + b + t;
    set('player', p, total);
    set('banker', b, total);
    set('tie', t, total);
  }

  renderTotal() {
    this.paintRedouble();
    this.paintZoneAmounts();
    this.paintChipMenu();
    this.paintFoot();
  }

  /* ============================================================
     하단 바 — 총 베팅금 ↔ 당첨금
       베팅 중  : 총 베팅금 (이번 라운드 합계)
       결과 공개 뒤: 당첨금 (이번 라운드 순액) — 다음 라운드가 끝나거나
                    방을 다시 들어오면 즉시 초기화된다(v20)
     ============================================================ */
  footState() {
    const t = this.totalBet();
    /* v20: 지난 판 당첨금은 방을 다시 들어오거나 다음 라운드가 끝나면 즉시 지운다.
       이미 다음 라운드에 칩을 걸었다면(t>0) 언제나 총 베팅금을 보여 준다. */
    if (this.settled && (this.phase === 'result' || this.phase === 'settled'
        || (t === 0 && Date.now() < (this.footHoldUntil || 0)))) {
      return {
        key: 'won', label: '당첨금', net: Number(this.settled.net) || 0,
        sub: `지급 ₩${fmt(this.settled.payout)}`,
      };
    }
    return {
      key: 'bet', label: '총 베팅금', total: t,
      sub: this.bets.size ? `${this.bets.size}구역${this.betOrigin === 'rebet' ? ' · 이전 라운드' : ''}` : '',
    };
  }

  paintFoot() {
    const host = this.q('.bct__footmain');
    if (!host) return;
    const label = host.querySelector('[data-footlabel]');
    const val = host.querySelector('[data-total]');
    const sub = host.querySelector('[data-betcount]');
    if (!label || !val) return;
    const bal = this.q('[data-bal]');
    if (bal) bal.textContent = `₩${fmt(this.ctx.balance())}`;
    const st = this.footState();
    const changed = this._footKey !== st.key;
    this._footKey = st.key;
    host.dataset.state = st.key;
    label.textContent = st.label;
    let txt = '₩0';
    let tone = '';
    if (st.key === 'bet') {
      txt = `₩${fmt(st.total)}`;
    } else if (st.net === null || st.net === undefined) {
      txt = '—';
    } else {
      const n = Number(st.net) || 0;
      txt = `${n > 0 ? '+' : n < 0 ? '-' : ''}₩${fmt(Math.abs(n))}`;
      tone = n > 0 ? 'win' : n < 0 ? 'lose' : 'push';
    }
    val.textContent = txt;
    val.classList.toggle('is-win', tone === 'win');
    val.classList.toggle('is-lose', tone === 'lose');
    val.classList.toggle('is-push', tone === 'push');
    if (sub) sub.textContent = st.sub ? ` · ${st.sub}` : '';
    if (changed) {
      label.animate?.([{ opacity: .25, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }],
        { duration: 220, easing: 'ease-out' });
      val.animate?.([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
        { duration: 280, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
    }
  }

  /* 무대 좌측 오버레이는 없앴다(지난 결과 문구 제거) — 무대에는 딜러·카드·슈만 남는다 */

  syncBalance(balance) {
    super.syncBalance(balance);
    const bal = this.q('[data-bal]');
    if (bal) bal.textContent = `₩${fmt(this.ctx.balance())}`;
    this.paintFoot();
  }

  clearBets(notify = false) {
    super.clearBets(notify);
    this.paintZoneAmounts();
    this.renderTotal();
  }

  clearHighlights() {
    this.$$('[data-bet-type]').forEach((el) => el.classList.remove('is-win', 'is-lose', 'is-push'));
  }

  /* ---------------- 공유 기록 → 그림장 · 통계 ---------------- */
  applySharedHistory(history) {
    const sig = history?.length ? `${history.length}:${history[history.length - 1].no}` : '0';
    if (sig === this.historySig) return;
    this.historySig = sig;
    this.shared = (history || []).slice();
    this.renderRoad();
    this.renderStats();
  }

  /* 그림장은 카드 공개 연출이 끝난 라운드까지만, 이번 슈 기록만 그린다 */
  renderRoad() {
    if (!this.road) return;
    this.road.set(this.roadEntries().map((h) => h.outcome).filter(Boolean));
    this.renderRoadMeta();
    this.renderStats();
  }

  /* 이번 슈에서 끝난 게임 수 — 서버 슈 집계(p·b·t)를 그대로 쓴다.
     (그림장은 최근 기록만 그리므로, 기록 길이와 무관하게 P+B+T = # 이 되게 한다)
     아직 그림장에 올리지 않은(공개 중인) 라운드는 서버 집계에 이미 들어 있으므로 빼 준다
     — 카드가 다 열리기 전에 결과가 숫자로 새지 않게. */
  baccaratCounts() {
    const sh = this.shoe || {};
    const p = Number(sh.p); const b = Number(sh.b); const t = Number(sh.t);
    if (sh.p !== undefined && sh.p !== null && Number.isFinite(p)
        && Number.isFinite(b) && Number.isFinite(t)) {
      let out = { p, b, t };
      const upTo = this.roadUpTo;
      if (upTo !== null && upTo !== undefined) {
        for (const h of this.shared || []) {
          if (Number(h.no) > Number(upTo) && h.outcome?.winner) {
            const w = h.outcome.winner;
            if (w === 'player') out.p = Math.max(0, out.p - 1);
            else if (w === 'banker') out.b = Math.max(0, out.b - 1);
            else if (w === 'tie') out.t = Math.max(0, out.t - 1);
          }
        }
      }
      return out;
    }
    const outs = this.roadEntries().map((h) => h.outcome).filter(Boolean);
    return {
      p: outs.filter((o) => o.winner === 'player').length,
      b: outs.filter((o) => o.winner === 'banker').length,
      t: outs.filter((o) => o.winner === 'tie').length,
    };
  }

  renderStats() {
    /* 카드 공개가 끝난(그림장에 올라간) 라운드만 집계한다 — 공개 중 결과 누출 방지 */
    const rows = this.roadEntries();
    const outs = rows.map((h) => h.outcome).filter(Boolean);
    const setTxt = (sel, v) => { const el = this.q(sel); if (el) el.textContent = String(v); };
    const counts = this.baccaratCounts();
    const { p: pc, b: bc, t: tc } = counts;
    this.paintRoundNo();
    setTxt('[data-cnt-p]', pc);
    setTxt('[data-cnt-b]', bc);
    setTxt('[data-cnt-t]', tc);
    const pred = bacPredict(outs);
    const paint = (sel, arr) => {
      const host = this.q(sel);
      if (!host) return;
      host.querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('is-on', !!arr[i]));
    };
    paint('[data-pred-p]', pred.p);
    paint('[data-pred-b]', pred.b);
    /* 오른쪽 세로 최근 결과 열은 v20에서 없버렸다 — 빅로드만 깔끔하게 보이도록 */
    this.renderDetail();
    this.setBetLock();
    this.paintFoot();
  }

  /* ---------------- 카운트다운 링 ---------------- */
  tickLive() {
    super.tickLive();
    this.paintRing();
    this.setBetLock();
  }

  /* 이번 슈 안에서 몇 번째 게임인지 (새 슈가 나오면 #1부터 다시 센다)
     서버 evo_live_state 의 shoe.rounds(이번 슈에서 이미 끝난 게임 수)를 기준으로 하므로
     그림장에 그려진 수와 상관없이 서버 기록과 항상 같은 번호가 된다. */
  shoeHand() {
    const sh = this.shoe;
    if (!sh) return null;
    const settled = (this.shared || []).some((h) => Number(h.no) === Number(this.roundNo) && h.outcome)
      || (this.roadUpTo != null && this.roundNo != null && this.roadUpTo >= this.roundNo);
    const rounds = Number(sh.rounds);
    const hand = Number.isFinite(rounds)
      ? Math.max(1, rounds + (settled ? 0 : 1))
      : Math.max(1, this.roadEntries().length + (settled ? 0 : 1));
    return { shoe: Number(sh.no) || null, hand, label: `#${hand}` };
  }

  /* 상단·하단 라운드 표기 — 이번 슈에서 끝난 게임 수(P+B+T)와 정확히 같게 (#52) */
  paintRoundNo() {
    const c = this.baccaratCounts();
    const label = `#${c.p + c.b + c.t}`;
    const tip = `이번 슈에서 끝난 게임 수 (P ${c.p} + B ${c.b} + T ${c.t})`;
    const stat = this.q('[data-hands]');
    if (stat) {
      stat.textContent = label;
      stat.title = tip;
    }
    /* P/B/T 도 같은 순간에 같이 써 준다 — # 만 한 라운드 먼저 올라가 보이는 순간을 없앤다 */
    const setTxt = (sel, v) => { const el = this.q(sel); if (el) el.textContent = String(v); };
    setTxt('[data-cnt-p]', c.p);
    setTxt('[data-cnt-b]', c.b);
    setTxt('[data-cnt-t]', c.t);
    const foot = this.q('[data-roundno]');
    if (foot) {
      const t = new Date(this.serverNow());
      const hh = String(t.getHours()).padStart(2, '0');
      const mm = String(t.getMinutes()).padStart(2, '0');
      const ss = String(t.getSeconds()).padStart(2, '0');
      foot.textContent = `${label} ${hh}:${mm}:${ss}`;
      foot.title = tip;
    }
  }

  /* 베팅이 닫히면 칩 선택기·칩 트레이 전체를 시각적으로 멈추고 입력을 막는다 */
  setBetLock(force = false) {
    const locked = this.phase !== 'betting';
    if (!force && this._betLocked === locked) return;
    this._betLocked = locked;
    this.q('[data-bct]')?.classList.toggle('is-betlocked', locked);
    const stack = this.q('[data-chipstack]');
    if (stack) {
      stack.disabled = locked;
      stack.setAttribute('aria-disabled', String(locked));
    }
    /* 칩은 '베팅 잠금'과 '잔고 부족' 둘 다에 걸린다 — 한 곳에서 다시 계산한다 */
    this.paintChipMenu();
    const menu = this.q('[data-chipmenu]');
    if (locked && menu) {
      menu.hidden = true;
      this.q('[data-chipstack]')?.setAttribute('aria-expanded', 'false');
    }
    this.$$('[data-bet-type]').forEach((z) => z.classList.toggle('is-locked', locked));
    ['[data-undo]', '[data-rebet-x2]'].forEach((sel) => {
      const el = this.q(sel);
      if (el) el.disabled = locked;
    });
  }

  applyLive(st, initial) {
    super.applyLive(st, initial);
    this.paintRoundNo();
    this.setBetLock();
    this.paintFoot();
  }

  paintRing() {
    if (!this.roundNo) return;
    const ring = this.q('[data-ring]');
    const arc = this.q('[data-ringarc]');
    const num = this.q('[data-ringnum]');
    this.paintRoundNo();
    if (!ring || !arc || !num) return;
    /* 카운트다운 링은 BETTING OPEN(베팅 접수)일 때만 보인다 */
    ring.hidden = this.phase !== 'betting';
    if (this.phase !== 'betting') return;
    const now = this.serverNow();
    let left = 0;
    let span = 1;
    if (this.phase === 'betting') {
      left = Math.max(0, this.deadline - now);
      span = this.liveBetMs || 20000;
    } else if (this.roundEnds) {
      left = Math.max(0, this.roundEnds - now);
      span = Math.max(1000, (this.livePeriodMs || 30000) - (this.liveBetMs || 20000));
    }
    const secs = Math.max(0, Math.ceil(left / 1000));
    num.textContent = String(secs > 99 ? 99 : secs);
    const C = 2 * Math.PI * 44;
    const frac = Math.max(0, Math.min(1, left / span));
    arc.style.strokeDasharray = `${(C * frac).toFixed(2)} ${C.toFixed(2)}`;
    ring.classList.toggle('is-closing', secs <= 5);
  }

  /* ---------------- 결과 연출 ---------------- */
  resetStage() {
    ['player', 'banker'].forEach((k) => {
      const box = this.q(`[data-cards="${k}"]`);
      if (box) {
        box.querySelectorAll('.pcard-move, .pcard, .c3d').forEach((c) => c.remove());
        const host = box.querySelector('.bct__slots');
        if (host) {
          host.innerHTML = '<span class="bct__slot" data-slot="0"></span><span class="bct__slot" data-slot="1"></span>'
            + '<span class="bct__slot bct__slot--bonus" data-slot="2"></span>';
        }
      }
      const sc = this.q(`[data-score="${k}"]`);
      if (sc) { sc.textContent = ''; sc.classList.add('is-empty'); sc.classList.remove('is-pop', 'is-final'); }
      const pr = this.q(`[data-pair="${k}"]`);
      if (pr) { pr.hidden = true; }
    });
    this.clearHighlights();
    this.revealed = { player: [], banker: [] };
    this.syncShoe();
  }

  /* 까기 강도: 스피드(quick) · 그랜드/VIP/살롱(drama) · 기본(standard) */
  squeezeProfile() {
    const q = this.room?.squeeze;
    if (q) return q;
    if (this.room?.vip) return 'drama';
    return this.pace < 1 ? 'quick' : 'standard';
  }

  syncShoe() {
    const shoe = this.q('[data-shoe]');
    if (shoe) {
      shoe.classList.toggle('is-live', this.phase === 'betting');
      /* 남은 카드 수는 화면에 숫자로 띄우지 않는다(내부 상태만 title 로 남긴다) */
      if (this.shoe) {
        shoe.title = `슈 #${this.shoe.no} · ${this.shoe.used}/${this.shoe.total}장 사용`;
        shoe.classList.toggle('is-low', Number(this.shoe.remaining) <= 60);
      }
    }
  }

  slotFor(side, i) {
    const box = this.q(`[data-cards="${side}"]`);
    if (!box) return null;
    const slots = [...box.querySelectorAll('.bct__slot')];
    if (!slots[i]) {
      const sp = document.createElement('span');
      sp.className = i === 2 ? 'bct__slot bct__slot--bonus' : 'bct__slot';
      sp.dataset.slot = String(i);
      box.querySelector('.bct__slots')?.appendChild(sp);
      return sp;
    }
    return slots[i];
  }

  async animateDeal(res) {
    const r = res.result || {};
    const p = r.player_cards || [];
    const b = r.banker_cards || [];
    const ps = r.player_suits || [];
    const bs = r.banker_suits || [];
    const pBox = this.q('[data-cards="player"]');
    const bBox = this.q('[data-cards="banker"]');
    if (!pBox || !bBox) return;
    this.clearHighlights();
    this.revealed = { player: [], banker: [] };
    this.syncScore('player');
    this.syncScore('banker');

    const seq = [];
    const maxLen = Math.max(p.length, b.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (p[i] !== undefined) seq.push({ side: 'player', i, card: p[i], suit: SUIT_OF[ps[i]] ?? this.suitFor('player', i, p[i]) });
      if (b[i] !== undefined) seq.push({ side: 'banker', i, card: b[i], suit: SUIT_OF[bs[i]] ?? this.suitFor('banker', i, b[i]) });
    }

    const profile = this.squeezeProfile();
    for (const it of seq) {
      const slot = this.slotFor(it.side, it.i);
      if (!slot) continue;
      await this.dealFromShoe(it, slot, profile);
      await this.peelCard(slot.querySelector('.pcard'), profile);
      if (this.destroyed) return;
      slot.classList.add('is-filled');
      this.revealed[it.side].push(it.card);
      this.syncScore(it.side);
      this.syncPair(it.side);
      await this.wait(80);
    }
    await this.wait(90);
    this.syncScore('player', true);
    this.syncScore('banker', true);
    this.highlightZones(res);
  }

  /* 1) 슈에서 슬롯으로 날아와 놓인다 */
  async dealFromShoe(it, slot, profile) {
    const bonus = it.i === 2;   // 3번째(보너스) 카드는 가로로 눕혀 놓는다
    slot.innerHTML = `<span class="pcard-move"><span class="pcard-rot${bonus ? ' is-rot' : ''}">${peelCardHTML(it.card, it.suit)}</span></span>`;
    const card = slot.querySelector('.pcard');
    const move = slot.querySelector('.pcard-move');
    if (!card || !move) return;
    const shoe = this.q('[data-shoe]');
    const cardBox = move.getBoundingClientRect();
    const shoeBox = shoe ? shoe.getBoundingClientRect() : null;
    const ox = shoeBox ? (shoeBox.left + 2) - cardBox.left : (cardBox.width + 120);
    const oy = shoeBox ? (shoeBox.top + shoeBox.height * 0.4) - cardBox.top : -14;
    shoe?.classList.add('is-dealing');
    setTimeout(() => shoe?.classList.remove('is-dealing'), 360);
    const base = profile === 'drama' ? 360 : profile === 'quick' ? 220 : 280;
    const ms = Math.max(200, Math.round(base * this.pace));
    move.style.opacity = '0';
    move.style.transform = `translate(${ox}px, ${oy}px) rotate(19deg) scale(.84)`;
    const anim = move.animate([
      { transform: `translate(${ox}px, ${oy}px) rotate(19deg) scale(.84)`, opacity: 0 },
      { opacity: 1, offset: 0.12 },
      { transform: `translate(${ox * 0.4}px, ${oy * 0.4 - 12}px) rotate(6deg) scale(1.03)`, offset: 0.62 },
      { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
    ], { duration: ms, easing: 'cubic-bezier(.33,.72,.22,1)', fill: 'forwards' });
    try { await anim.finished; } catch { /* 취소됨 */ }
    anim.cancel();
    move.style.opacity = '';
    move.style.transform = '';
    if (this.destroyed) return;
    sound.tick();
  }

  /* 2) 모서리에서 뒷면을 벗겨 공개 (까기) */
  async peelCard(card, profile) {
    if (!card) return;
    const back = card.querySelector('.pcard__back');
    const curl = card.querySelector('.pcard__curl');
    if (!back) return;
    const dur = { quick: 340, standard: 460, drama: 620 }[profile] || 460;
    const keys = {
      quick: [[0, 0], [58, 96], [100, 210]],
      standard: [[0, 0], [40, 62], [58, 74], [100, 210]],
      drama: [[0, 0], [26, 40], [46, 60], [68, 72], [100, 210]],
    }[profile] || [[0, 0], [40, 62], [58, 74], [100, 210]];
    const mask = keys.map(([off, p]) => ({
      offset: off / 100,
      clipPath: `polygon(${p}% 0%, 100% 0%, 100% 100%, 0% 100%, 0% ${p}%)`,
    }));
    card.classList.add('is-peeling');
    sound.card();
    const backAnim = back.animate(mask, { duration: dur, easing: 'cubic-bezier(.42,.06,.3,1)', fill: 'forwards' });
    const curlAnim = curl?.animate([
      { opacity: 0, transform: 'scale(.35)' },
      { opacity: 1, transform: 'scale(1)', offset: 0.14 },
      { opacity: 1, offset: 0.78 },
      { opacity: 0, transform: 'translate(5%,5%) scale(1.04)' },
    ], { duration: dur, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'forwards' });
    const cardAnim = card.animate([
      { transform: 'none' },
      { transform: 'translateY(-2px) rotate(-1.2deg) scale(1.02)', offset: 0.32 },
      { transform: 'translateY(0) rotate(-.4deg) scale(1)', offset: 0.72 },
      { transform: 'none' },
    ], { duration: dur, easing: 'ease-out' });
    const all = [backAnim, cardAnim, curlAnim].filter(Boolean);
    try { await Promise.all(all.map((a) => a.finished)); } catch { /* 취소됨 */ }
    card.classList.add('is-open');
    card.classList.remove('is-peeling');
    all.forEach((a) => { try { a.cancel(); } catch { /* noop */ } });
  }

  syncScore(side, final = false) {
    const el = this.q(`[data-score="${side}"]`);
    if (!el) return;
    const cards = this.revealed?.[side] || [];
    const txt = cards.length ? String(bacTotal(cards)) : '';
    el.classList.toggle('is-empty', !cards.length);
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
    if (!badge) return;
    if (cards.length >= 2 && cards[0] === cards[1]) badge.hidden = false;
  }

  /* 서버 판정(베팅별 payout)으로 구역 결과 표시 */
  highlightZones(res) {
    const zones = res.result?.bets || [];
    zones.forEach((z) => {
      const el = this.zoneEl(`${z.bet_type}|${z.value || ''}`);
      if (!el) return;
      el.classList.remove('is-win', 'is-lose', 'is-push');
      el.classList.add(z.payout > z.bet ? 'is-win' : z.payout === 0 ? 'is-lose' : 'is-push');
    });
    const w = res.result?.winner;
    if (w) this.q(`[data-bet-type="${w}"]`)?.classList.add('is-win');
    this.syncShoe();
  }

  labelFor(type) {
    return {
      player: '플레이어', banker: '뱅커', tie: '타이',
      player_pair: '플레이어 페어', banker_pair: '뱅커 페어',
      player_bonus: '플레이어 보너스', banker_bonus: '뱅커 보너스',
      perfect_pair: '퍼펙트 페어', super_six: '극상의 6', either_pair: '이더 페어',
    }[type] || type;
  }

  /* ============================================================
     보너스 베팅 한도 — 본 베팅(플레이어+뱅커+타이) 합계의 50% 이하
     ============================================================ */
  mainTotal() {
    return (this.bets.get('player|')?.amount || 0)
      + (this.bets.get('banker|')?.amount || 0)
      + (this.bets.get('tie|')?.amount || 0);
  }

  bonusTotal() {
    return (this.bets.get('player_bonus|')?.amount || 0)
      + (this.bets.get('banker_bonus|')?.amount || 0);
  }

  addChip(el) {
    const type = el.dataset.betType || '';
    if (this.phase === 'betting' && (type === 'player_bonus' || type === 'banker_bonus')) {
      const main = this.mainTotal();
      if (main <= 0) {
        toast('보너스 베팅은 본 베팅(플레이어·뱅커·타이)을 먼저 걸어야 합니다.', { type: 'err', timeout: 2400 });
        return;
      }
      const allow = Math.floor(main / 2);
      const room = allow - this.bonusTotal();
      if (room <= 0) {
        /* 이미 50% 한도에 도달한 뒤 추가로 걸 때만 안내한다 */
        toast(`보너스 베팅은 본 베팅 합계의 50%까지입니다. 본 베팅 ${fmt(main)} → 보너스 최대 ${fmt(allow)}`, { type: 'err', timeout: 2600 });
        return;
      }
      /* 한도를 넘는 첫 베팅은 안내 없이 조용히 한도까지만 받는다 */
      const add = Math.min(this.chip, room);
      const key = `${type}|`;
      const prev = this.bets.get(key);
      const total = this.totalBet();
      if (total + add > this.max) { toast(`최대 베팅 ${fmt(this.max)} 칩을 넘을 수 없습니다.`, { type: 'err' }); return; }
      if (total + add > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
      this.doubleSnapshot = null;
      this.bets.set(key, { type, value: '', label: el.dataset.betLabel || type, amount: (prev?.amount || 0) + add });
      this.order.push({ key, amount: add });
      this.betOrigin = '';
      this.paintSpot(el, this.bets.get(key).amount);
      this.renderTotal();
      sound.chip();
      return;
    }
    super.addChip(el);
    if (type === 'player' || type === 'banker' || type === 'tie') this.clampBonus();
  }

  /* 본 베팅이 줄어 50%를 넘게 되면 보너스 칩을 자동으로 줄인다 */
  clampBonus() {
    const allow = Math.floor(this.mainTotal() / 2);
    const before = this.bonusTotal();
    if (before <= allow) return;
    let cut = before - allow;
    for (const key of ['player_bonus|', 'banker_bonus|']) {
      if (cut <= 0) break;
      const b = this.bets.get(key);
      if (!b) continue;
      const take = Math.min(b.amount, cut);
      b.amount -= take;
      cut -= take;
      if (b.amount <= 0) this.bets.delete(key);
      const el = this.zoneEl(key);
      if (el) this.paintSpot(el, this.bets.get(key)?.amount || 0);
    }
    this.order = [...this.bets.entries()].map(([key, b]) => ({ key, amount: b.amount }));
    this.renderTotal();
    toast(`본 베팅이 줄어 보너스 베팅을 ${fmt(before - this.bonusTotal())} 칩 줄였습니다. (본 베팅의 50% 한도)`, { type: 'info', timeout: 2400 });
  }

  undo() {
    super.undo();
    this.clampBonus();
  }

  applyBetList(list, origin = '') {
    super.applyBetList(list, origin);
    this.clampBonus();
  }

  /* ---------------- 결과 배너 ---------------- */
  showResult(res) {
    this.hideNoMoreBets();
    const el = this.q('[data-result]');
    if (!el) return;
    const net = Number(res.net) || 0;
    const zones = (res.result?.bets || []).map((z) => ({
      ...z,
      label: this.bets.get(`${z.bet_type}|${z.value || ''}`)?.label || this.labelFor(z.bet_type),
    }));
    const kind = net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose';
    const title = net > 0 ? 'WIN' : net === 0 ? (zones.length > 1 ? 'EVEN' : 'PUSH') : 'NO WIN';
    if (!res.spectator) { if (net > 0) sound.win(net, Number(res.bet) || 0); else if (net < 0) sound.lose(); }
    this.shownAt = Date.now();
    el.hidden = false;
    el.className = `bct__result ${kind}`;
    el.innerHTML = `
      <div class="bct__result-main">
        <b>${title} · ${esc(this.resultText(res))}</b>
        ${zones.length ? `<div class="lv__zones">${zones.map((z) => `<span class="zlog ${z.payout > z.bet ? 'is-win' : z.payout === 0 ? 'is-lose' : 'is-push'}">${esc(z.label)} <b>${z.payout === z.bet ? '반환' : z.payout > z.bet ? `+${fmt(z.payout - z.bet)}` : `-${fmt(z.bet)}`}</b></span>`).join('')}</div>` : ''}
      </div>
      <div class="bct__result-amt">
        <b>${net > 0 ? '+' : net < 0 ? '-' : ''}${fmt(Math.abs(net))}</b>
        <span>지급 ${fmt(res.payout)} · 보유 ${fmt(res.balance)}</span>
      </div>`;
  }

  showSpectatorResult(outcome) {
    this.hideNoMoreBets();
    const el = this.q('[data-result]');
    if (!el) return;
    el.hidden = false;
    el.className = 'bct__result is-push bct__result--spec';
    el.innerHTML = `<div class="bct__result-main"><b>결과 · ${esc(this.resultText({ result: outcome }))}</b><span>베팅 없이 지나간 라운드</span></div>
      <div class="bct__result-amt"><b>—</b><span>&nbsp;</span></div>`;
  }

  clearResult() {
    const el = this.q('[data-result]');
    if (!el) return;
    const clear = () => { el.hidden = true; el.innerHTML = ''; el.className = 'bct__result'; };
    /* 결과가 방금 떴다면 다음 라운드가 시작돼도 잠깐 더 보여 준다(읽을 시간 확보) */
    const age = Date.now() - (this.shownAt || 0);
    clearTimeout(this._resTimer);
    if (this.shownAt && age < 3500) {
      this._resTimer = setTimeout(clear, 3500 - age);
      return;
    }
    clear();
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
      roadClasses: { a: 'is-d', b: 'is-g', t: 'is-e' },
      roadEntry: (r) => (r?.winner ? { w: r.winner === 'dragon' ? 'a' : r.winner === 'tiger' ? 'b' : 't' } : null),
      trend: (rows) => trendFrom(rows, (o) => o?.winner, [
        ['dragon', 'DRAGON', '#F0603C'], ['tiger', 'TIGER', '#4F8BFF'], ['tie', 'TIE', '#37D99B'],
      ]),
      pays: [['드래곤', '1:1 · 2.00×'], ['타이거', '1:1 · 2.00×'], ['타이', '11:1 · 12.00×'],
        ['수티드 타이', '50:1 · 51.00×'], ['이븐·오드', '0.95:1 · 1.95×']],
      rules: [
        '드래곤과 타이거에 카드 한 장씩 놓고 높은 쪽이 이깁니다. A가 가장 낮고 K가 가장 높습니다.',
        '같은 값이면 타이이며, 드래곤·타이거 베팅은 절반만 반환되고 타이 베팅은 11:1로 지급됩니다.',
        '무늬까지 같으면 수티드 타이 — 수티드 타이 베팅은 50:1로 지급됩니다.',
        '이븐·오드는 두 카드 값의 합이 짝·홀인지에 베팅하며 0.95:1로 지급됩니다.',
      ],
      tip: '드래곤과 타이거 중 높은 카드가 이깁니다. 타이에서 D/T 베팅은 절반이 반환됩니다.',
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
              <span>타이<small>TIE</small></span><b>12.00×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="dtz dtz--tiger" data-bet-type="tiger" data-bet-label="타이거">
              <span>타이거<small>TIGER</small></span><b>2.00×</b><span class="betspot" data-betspot></span>
            </button>
          </div>
          <div class="dt2__zones dt2__zones--side">
            <button type="button" class="dtz dtz--suited" data-bet-type="suited_tie" data-bet-label="수티드 타이">
              <span>수티드 타이<small>SUITED TIE</small></span><b>51.00×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="dtz dtz--even" data-bet-type="even" data-bet-label="이븐">
              <span>이븐<small>EVEN</small></span><b>1.95×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="dtz dtz--odd" data-bet-type="odd" data-bet-label="오드">
              <span>오드<small>ODD</small></span><b>1.95×</b><span class="betspot" data-betspot></span>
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
        if (dc) { sound.card(); dc.classList.add('c3d--open'); await s.wait(520); }
        if (tc) { sound.card(); tc.classList.add('c3d--open'); await s.wait(360); }
        s.q('[data-rank="dragon"]').textContent = rankLabel(r.dragon_card);
        s.q('[data-rank="tiger"]').textContent = rankLabel(r.tiger_card);
        if (r.suited_tie) s.q('.dtz--suited')?.classList.add('is-win');
        if (r.dragon_card && r.tiger_card && (r.dragon_card + r.tiger_card) % 2 === 0) s.q('.dtz--even')?.classList.add('is-win');
        else s.q('.dtz--odd')?.classList.add('is-win');
        s.q(`.dtz--${r.winner}`)?.classList.add('is-win');
        s.$$('.dtz').forEach((z) => { if (!z.classList.contains('is-win')) z.classList.add('is-lose'); });
      },
      resultText(res) {
        const r = res.result || {};
        const w = { dragon: '드래곤', tiger: '타이거', tie: '타이' }[r.winner] || '—';
        return `${rankLabel(r.dragon_card)} : ${rankLabel(r.tiger_card)} · ${w}${r.suited_tie ? ' (수티드 타이)' : ''}`;
      },
    });
  }

  /* 하단 # — 실제 진행된 게임 수(D+T+T)와 같게 표시한다(예전엔 라운드 번호 끝 4자리였다) */
  paintGameCount() {
    const foot = this.q('[data-roundno]');
    if (!foot) return;
    const n = (this.shared || []).filter((h) => h?.outcome?.winner).length;
    const t = new Date(this.serverNow());
    const p = (x) => String(x).padStart(2, '0');
    foot.textContent = `# ${n} ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
    foot.title = '지금까지 진행된 게임 수 (D+T+T)';
  }

  applyLive(st, initial) {
    super.applyLive(st, initial);
    this.paintGameCount();
  }
}

/* ============================================================
   룰렛
   ============================================================ */
class RouletteTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true,
      trend: (rows) => trendFrom(rows, (o) => o?.color, [
        ['red', 'RED', '#E0443F'], ['black', 'BLACK', '#5A6270'], ['green', 'ZERO', '#1FA87A'],
      ]),
      pays: [['컬러 · 홀짝 · 하프', '2×'], ['더즌 · 컬럼', '3×'], ['숫자', '36×']],
      rules: [
        '유러피언(싱글 제로) 룰렛입니다. 0은 초록, 나머지 1~36은 빨강·검정으로 나뉩니다.',
        '숫자·컬러·홀짝·하프·더즌·컬럼에 동시에 베팅할 수 있습니다.',
        '0이 나오면 컬러·홀짝·하프·더즌·컬럼 베팅은 지급되지 않습니다.',
      ],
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
        const stopBall = sound.roulette();
        await s.wheel.spinTo(n);
        stopBall();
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
   슈퍼 식보 (Super Sic Bo) — 에볼루션 라이브 영상 1:1 (v21)
     · 상단 최근 합계 히스토리 바 · 딜러/붉은 테이블/황금 받침대 유리 돔
     · 우상단 원형 카운트다운(15→0, 5초 이하 적색)
     · 흰색 베팅판 10줄을 390×844 한 화면에 (세로 스크롤 0)
     · 마감 → 돔 줌인 → 주사위 흔들기 → 금색 슈퍼 배당 → 결과 점등(2.5초+)
     · 하단 독: 실행취소 · 칩 · ×2 · ≡ (홈/트로피 버튼 없음)
   ============================================================ */
const SICBO_SUM_ODDS = {
  4: '50:1', 5: '20:1', 6: '15:1', 7: '12:1', 8: '8:1', 9: '6:1', 10: '6:1',
  11: '6:1', 12: '6:1', 13: '8:1', 14: '12:1', 15: '15:1', 16: '20:1', 17: '50:1',
};
const SICBO_COMBOS = [[1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [2, 3], [2, 4], [2, 5], [2, 6],
  [3, 4], [3, 5], [3, 6], [4, 5], [4, 6], [5, 6]];
const SICBO_SINGLE_KO = ['하나', '둘', '셋', '넷', '다섯', '여섯'];
const sdieHTML = (v, cls = '') => `<span class="sdie${cls ? ` ${cls}` : ''}">${pipHTML(v)}</span>`;

/* 딜러 — 영상과 같은 구도(붉은 드레스·긴 흑발·테이블에 앉은 모습)의 일러스트 */
function sicboDealerSVG() {
  const u = `sbd${(sicboDealerSVG.n = (sicboDealerSVG.n || 0) + 1)}`;
  return `<svg viewBox="0 0 200 170" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${u}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5D6BC"/><stop offset=".6" stop-color="#E5BD9B"/><stop offset="1" stop-color="#C99773"/></linearGradient>
      <linearGradient id="${u}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B1A15"/><stop offset="1" stop-color="#0C0705"/></linearGradient>
      <linearGradient id="${u}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B8172C"/><stop offset=".55" stop-color="#8C1021"/><stop offset="1" stop-color="#560813"/></linearGradient>
    </defs>
    <ellipse cx="100" cy="168" rx="76" ry="9" fill="rgba(0,0,0,.32)"/>
    <path d="M100 6c25 0 41 19 41 44 0 32-15 56-41 56s-41-24-41-56C59 25 75 6 100 6Z" fill="url(#${u}h)"/>
    <path d="M88 84h24v26c0 7-5 12-12 12s-12-5-12-12Z" fill="#D7AC88"/>
    <path d="M100 108c-27 0-47 13-56 35-3 8-5 15-6 23h124c-1-8-3-15-6-23-9-22-29-35-56-35Z" fill="url(#${u}d)"/>
    <path d="M63 125c-11 6-18 17-21 29l17 6 13-31Z" fill="#9C1225"/>
    <path d="M137 125c11 6 18 17 21 29l-17 6-13-31Z" fill="#9C1225"/>
    <path d="M100 108c-9 0-16 3-22 8 6 6 13 9 22 9s16-3 22-9c-6-5-13-8-22-8Z" fill="#E8C3A2" opacity=".35"/>
    <path d="M100 23c17 0 28 12 28 31 0 9-3 18-8 25-5 7-12 11-20 11s-15-4-20-11c-5-7-8-16-8-25 0-19 11-31 28-31Z" fill="url(#${u}s)"/>
    <path d="M100 19c18 0 28 13 29 28-4-7-9-12-15-14-2 3-6 5-10 6 3-2 5-5 6-9-11 6-26 7-35 3-2 3-3 8-3 13-2-2-4-3-5-6 2-12 11-21 23-21Z" fill="url(#${u}h)"/>
    <path d="M84 50c3-2 6-2 9 0M107 50c3-2 6-2 9 0" stroke="#3A2418" stroke-width="1.7" fill="none" stroke-linecap="round"/>
    <path d="M85 57c2.4-2 5.6-2 8 0-1.8 2.4-6 2.4-8 0ZM107 57c2.4-2 5.6-2 8 0-1.8 2.4-6 2.4-8 0Z" fill="#241509"/>
    <path d="M100 58v8l3 1" stroke="#C08F6B" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <path d="M92 78c4.6 2.6 11.4 2.6 16 0" stroke="#A64B3C" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <path d="M86 88c4 4 9 6 14 6s10-2 14-6" stroke="rgba(120,20,20,.25)" stroke-width="6" fill="none" stroke-linecap="round"/>
  </svg>`;
}

class SicboTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true,
      hideSide: true,
      trend: (rows) => trendFrom(rows, (o) => (o?.triple ? 'triple' : (Number(o?.total) >= 11 ? 'big' : 'small')), [
        ['big', 'BIG', '#F0A33C'], ['small', 'SMALL', '#4F8BFF'], ['triple', 'TRIPLE', '#37D99B'],
      ]),
      pays: [['낮은 수 4~10 · 홀 · 짝 · 높은 수 11~17', '1:1'], ['모든 트리플', '30:1'],
        ['각 더블', '8:1'], ['각 트리플', '150:1'],
        ['합계 4·17', '50:1'], ['합계 5·16', '20:1'], ['합계 6·15', '15:1'], ['합계 7·14', '12:1'],
        ['합계 8·13', '8:1'], ['합계 9·12 · 10·11', '6:1'],
        ['두 주사위 조합', '5:1'], ['싱글 1개·2개·3개', '1:1 · 2:1 · 3:1'],
        ['슈퍼 배당(무작위)', '최대 1,000x']],
      rules: [
        '에볼루션 슈퍼 식보와 같은 배당입니다. 주사위 3개의 합으로 결과가 정해집니다.',
        '낮은 수(4~10)·높은 수(11~17)·홀·짝은 1:1이며, 트리플이 나오면 지급되지 않습니다.',
        '합계는 4·17 50:1, 5·16 20:1, 6·15 15:1, 7·14 12:1, 8·13 8:1, 9·12·10·11 6:1입니다.',
        '더블은 8:1, 지정 트리플은 150:1, 모든 트리플은 30:1, 두 주사위 조합은 5:1입니다.',
        '싱글은 그 눈이 1개 1:1, 2개 2:1, 3개 3:1입니다.',
        '마감 직후 0~9칸에 10x~1,000x 슈퍼 배당이 무작위로 붙습니다. 낮은 수·높은 수·홀·짝에는 붙지 않습니다.',
        '슈퍼 배당이 붙은 칸이 적중하면 그 배율이 기본 배당을 대신합니다. 예) 지정 트리플 888x는 150:1 대신 888배 지급.',
      ],
      tip: '칸을 탭할 때마다 칩이 쌓입니다. 슈퍼 배당 칸이 적중하면 그 배율(Nx)로 지급됩니다. 모든 결과·지급·잔액은 서버가 계산합니다.',
    });
    this.root = null;
    this._stripKey = '';
  }

  /* ---------------- 셸 ---------------- */
  shellHTML() {
    const room = this.room || {};
    const name = room.name || this.game.name || '슈퍼 식보';
    const no = room.no || '01';
    const cell = (type, value, label, inner, extra = '') => `
      <button type="button" class="sbz2 is-small-zone${extra ? ` ${extra}` : ''}" data-bet-type="${type}"${value ? ` data-bet-value="${value}"` : ''} data-bet-label="${esc(label)}">
        ${inner}<span class="betspot" data-betspot></span>
      </button>`;

    const top = [
      cell('small', '', '낮은 수', '<b>낮은 수</b><small>4 - 10</small>', 'sbz2--half'),
      cell('odd', '', '홀', '<b class="sbz2__ko">홀</b>', 'sbz2--simple'),
      cell('any_triple', '', '모든 트리플', '<b class="sbz2__any">모든<br>트리플</b>', 'sbz2--any'),
      cell('even', '', '짝', '<b class="sbz2__ko">짝</b>', 'sbz2--simple'),
      cell('big', '', '높은 수', '<b>높은 수</b><small>11 - 17</small>', 'sbz2--half'),
    ].join('');

    const doubles = Array.from({ length: 6 }, (_, i) => cell('double', String(i + 1), `더블 ${i + 1}`,
      `<span class="sbz2__dice">${sdieHTML(i + 1, 'sdie--xs')}${sdieHTML(i + 1, 'sdie--xs')}</span>`, 'sbz2--dbl')).join('');

    const triples = Array.from({ length: 6 }, (_, i) => cell('specific_triple', String(i + 1), `트리플 ${i + 1}`,
      `<span class="sbz2__tridice">${sdieHTML(i + 1, 'sdie--xs')}${sdieHTML(i + 1, 'sdie--xs')}${sdieHTML(i + 1, 'sdie--xs')}</span>`, 'sbz2--tri')).join('');

    const sums = [4, 5, 6, 7, 8, 9, 10].map((n) => cell('sum', String(n), `합계 ${n}`,
      `<b>${n}</b><small>${SICBO_SUM_ODDS[n]}</small>`, 'sbz2--sum')).join('')
      + [11, 12, 13, 14, 15, 16, 17].map((n) => cell('sum', String(n), `합계 ${n}`,
        `<b>${n}</b><small>${SICBO_SUM_ODDS[n]}</small>`, 'sbz2--sum')).join('');

    const combos = SICBO_COMBOS.map(([a, b]) => cell('combination', `${a}-${b}`, `조합 ${a}·${b}`,
      `<span class="sbz2__dice">${sdieHTML(a, 'sdie--xxs')}${sdieHTML(b, 'sdie--xxs')}</span>`, 'sbz2--combo')).join('');

    const singles = [1, 2, 3, 4, 5, 6].map((n) => cell('single', String(n), `싱글 ${n}`,
      `<b>${SICBO_SINGLE_KO[n - 1]}</b>${sdieHTML(n, 'sdie--sm')}`, 'sbz2--single')).join('');

    return `
      <div class="sbv" data-phase="betting">
        <div class="sbv__strip" data-strip aria-label="최근 합계"></div>

        <section class="sbv__studio">
          <div class="sbv__bg" aria-hidden="true"></div>
          <div class="sbv__dealer" aria-hidden="true">${sicboDealerSVG()}</div>
          <div class="sbv__table" aria-hidden="true"></div>
          <a class="sbv__back" href="#/lobby" aria-label="로비로">${icons.arrowLeft}</a>
          <div class="sbv__ring" data-ring aria-label="베팅 마감까지 남은 시간">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle class="sbv__ringbg" cx="24" cy="24" r="20"></circle>
              <circle class="sbv__ringfg" cx="24" cy="24" r="20" data-ringarc></circle>
            </svg>
            <b data-ringnum>15</b>
          </div>
          <div class="sbv__domewrap">
            <div class="sbv__pedestal" aria-hidden="true"></div>
            <div class="sbv__dome">
              <div class="sbv__glass" aria-hidden="true"></div>
              <div class="sbv__dice" aria-hidden="true">
                ${[0, 1, 2].map((i) => `<span class="sdie sdie--dome" data-die="${i}">${pipHTML(1)}</span>`).join('')}
              </div>
            </div>
            <div class="sbv__bigdice" data-result-dice aria-hidden="true"></div>
          </div>
          <div class="sbv__banner" data-nomore hidden>NO MORE BETS</div>
          <div class="sbv__res" data-result hidden></div>
        </section>

        <section class="sbv__board" aria-label="슈퍼 식보 베팅판">
          <div class="sbv__caps">
            <span class="sbv__cap sbv__cap--l">1:1 · 트리플일 경우 자리 됨</span>
            <b class="sbv__cap-mid">30:1</b>
            <span class="sbv__cap sbv__cap--r">1:1 · 트리플일 경우 자리 됨</span>
          </div>
          <div class="sbv__row sbv__row--top">${top}</div>
          <div class="sbv__lbl">8:1 각 더블</div>
          <div class="sbv__row sbv__row--dbl">${doubles}</div>
          <div class="sbv__lbl">150:1 각 트리플</div>
          <div class="sbv__row sbv__row--tri">${triples}</div>
          <div class="sbv__row sbv__row--sum">${sums}</div>
          <div class="sbv__lbl">두 개의 주사위 5:1</div>
          <div class="sbv__row sbv__row--combo">${combos}</div>
          <div class="sbv__lbl sbv__lbl--single"><span>1:1 싱글</span><span>2:1 더블</span><span>3:1 트리플</span></div>
          <div class="sbv__row sbv__row--single">${singles}</div>
        </section>

        <div class="sbv__dock">
          <section class="gctl" aria-label="베팅 도구">
            <div class="ggrp sbv__betools">
              <span class="clabel">실행 취소하다</span>
              <button type="button" class="cbtn" data-undo aria-label="직전 베팅 취소">${icons.undo}</button>
            </div>
            <div class="gchipwrap sbv__betools">
              <div class="gchipmenu" data-chipmenu hidden role="group" aria-label="칩 선택">${this.chipMenuHTML()}</div>
              <button type="button" class="gstack" data-chipstack aria-haspopup="true" aria-expanded="false" aria-label="칩 선택하기"><span data-stackface></span></button>
            </div>
            <div class="ggrp ggrp--r">
              <button type="button" class="cbtn cbtn--x2 sbv__betools" data-rebet-x2 aria-label="현재 베팅 2배 또는 이전 라운드 동일 베팅"><b data-redouble>×2</b></button>
              <span class="clabel sbv__betools" data-redouble-cap>2배로 하다</span>
              <button type="button" class="cbtn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">${icons.menu}</button>
            </div>
          </section>
          ${this.menuHTML()}
        </div>

        <div class="sbv__foot">
          <div class="gfoot-l">
            <span class="gline"><em data-footlabel>총 베팅금</em><b data-total>₩0</b><small data-betcount></small></span>
            <span class="gline"><em>잔고</em><b data-bal>₩0</b></span>
          </div>
          <div class="gfoot-r">
            <span class="gno" data-roundno>#—</span>
            <span class="gtb"><b>${esc(name)} ${esc(no)}</b><em>₩${fmt(this.min)} – ${fmt(this.max)}</em></span>
          </div>
        </div>
      </div>`;
  }

  mount(host) {
    document.body.classList.add('is-sicbo');
    super.mount(host);
    this.root = this.q('.sbv');
    this.paintRing(15);
  }

  destroy() {
    document.body.classList.remove('is-sicbo');
    super.destroy();
  }

  /* ---------------- 상단 최근 합계 바 ---------------- */
  renderRecent() {
    const host = this.q('[data-strip]');
    if (!host) return;
    const rows = (this.live ? this.shared : []).slice(-15).reverse();
    if (!rows.length) {
      host.innerHTML = '<span class="sbv__sc is-empty">—</span>';
      return;
    }
    host.innerHTML = rows.map((h) => {
      const o = h.outcome || {};
      const total = Number(o.total);
      const cls = o.triple ? 'is-triple' : (total >= 11 ? 'is-high' : 'is-low');
      const fresh = Number(h.no) === Number(this.roundNo) && this.phase !== 'betting';
      return `<span class="sbv__sc ${cls}${fresh ? ' is-fresh' : ''}" data-no="${h.no}" title="주사위 ${(o.dice || []).join('·')} · 합 ${total}">${Number.isFinite(total) ? total : '·'}</span>`;
    }).join('');
  }

  /* 슈퍼 배당이 붙은 칸이 있으면 상단 바 첫 칸에 그 사실을 표시한다 */
  paintStripSuper(keys) { this._superKeys = keys; }

  /* ---------------- 원형 카운트다운 ---------------- */
  paintRing(secs) {
    const ring = this.q('[data-ring]');
    const num = this.q('[data-ringnum]');
    const arc = this.q('[data-ringarc]');
    if (!ring) return;
    if (!Number.isFinite(secs)) return;
    const total = Math.max(1, Math.round((this.liveBetMs || 15000) / 1000));
    const left = Math.max(0, Math.min(total, secs));
    const C = 2 * Math.PI * 20;
    if (arc) {
      arc.style.strokeDasharray = String(C);
      arc.style.strokeDashoffset = String(C * (1 - left / total));
    }
    if (num) num.textContent = String(Math.max(0, Math.ceil(left)));
    ring.classList.toggle('is-urgent', left <= 5);
    ring.hidden = false;
  }

  tickLive() {
    if (this.destroyed || !this.roundNo) return;
    const now = this.serverNow();
    if (this.phase === 'betting') {
      const left = this.closesAt - now;
      this.paintRing(left / 1000);
      if (now >= this.deadline) this.closeLive();
    } else {
      const ring = this.q('[data-ring]');
      if (ring) ring.hidden = true;
    }
  }

  applyLive(st, initial) {
    super.applyLive(st, initial);
    if (this.destroyed) return;
    if (this.phase === 'betting') {
      const ring = this.q('[data-ring]');
      if (ring) ring.hidden = false;
      const last = st?.last?.outcome || (st?.round?.phase === 'reveal' ? st.round.outcome : null);
      if (last && !this._shownStatic) {
        this._shownStatic = true;
        this.setDieFaces(last.dice || [1, 1, 1]);
      }
    }
  }

  clearStage() {
    this._shownStatic = false;
    this.root?.classList.remove('is-rolling', 'is-zoom');
    this.$$('[data-die]').forEach((d, i) => {
      d.style.transform = '';
      d.style.animationDelay = '';
      d.innerHTML = pipHTML(1 + ((i * 2) % 6));
    });
    const big = this.q('[data-result-dice]');
    if (big) { big.innerHTML = ''; big.classList.remove('is-on'); }
    this.$$('.sbz2').forEach((z) => z.classList.remove('is-win', 'is-lose', 'is-super', 'is-hit', 'is-dim'));
    this.$$('.sbz2__mult').forEach((m) => m.remove());
    const ring = this.q('[data-ring]');
    if (ring) ring.hidden = false;
    this.paintRing((this.liveBetMs || 15000) / 1000);
  }

  /* ---------------- 결과 표시 ---------------- */
  showResult(res) {
    const el = this.q('[data-result]');
    if (!el) return;
    if (res.spectator) { el.hidden = true; el.innerHTML = ''; return; }
    const net = Number(res.net) || 0;
    const kind = net > 0 ? 'is-win' : net === 0 ? 'is-push' : 'is-lose';
    if (net > 0) sound.win(net, Number(res.bet) || 0); else if (net < 0) sound.lose();
    el.hidden = false;
    el.className = `sbv__res ${kind}`;
    el.innerHTML = `<b>${net > 0 ? 'WIN' : net === 0 ? 'PUSH' : 'NO WIN'}</b>
      <span>${net > 0 ? '+' : net < 0 ? '-' : ''}₩${fmt(Math.abs(net))}</span>`;
  }

  showSpectatorResult() {
    const el = this.q('[data-result]');
    if (el) { el.hidden = true; el.innerHTML = ''; }
  }

  /* 영상과 같이 ×2 버튼은 항상 ×2 로 보인다(베팅이 없으면 누를 때 이전 베팅을 불러온다) */
  paintRedouble() {
    const btn = this.q('[data-rebet-x2]');
    const lbl = this.q('[data-redouble]');
    const cap = this.q('[data-redouble-cap]');
    if (lbl) lbl.textContent = '×2';
    if (cap) cap.textContent = '2배로 하다';
    if (btn) {
      btn.classList.remove('is-rebet');
      btn.setAttribute('aria-label', this.totalBet() > 0 ? '현재 베팅을 두 배로' : '직전 라운드 베팅을 그대로 불러오기');
    }
  }

  /* ---------------- 정산 유지: 하단 바를 당첨금으로 ---------------- */
  footState() {
    const t = this.totalBet();
    if (this.settled && (this.phase === 'result' || (t === 0 && Date.now() < (this.footHoldUntil || 0)))) {
      return { key: 'won', label: '당첨금', net: Number(this.settled.net) || 0, sub: `지급 ₩${fmt(this.settled.payout)}` };
    }
    return { key: 'bet', label: '총 베팅금', total: t, sub: this.bets.size ? `${this.bets.size}구역` : '' };
  }

  paintFoot() {
    const label = this.q('[data-footlabel]');
    const val = this.q('[data-total]');
    const sub = this.q('[data-betcount]');
    if (!label || !val) return;
    const st = this.footState();
    label.textContent = st.label;
    if (st.key === 'bet') {
      val.textContent = `₩${fmt(st.total)}`;
      val.classList.remove('is-win', 'is-lose', 'is-push');
    } else {
      const n = Number(st.net) || 0;
      val.textContent = `${n > 0 ? '+' : n < 0 ? '-' : ''}₩${fmt(Math.abs(n))}`;
      val.classList.toggle('is-win', n > 0);
      val.classList.toggle('is-lose', n < 0);
      val.classList.toggle('is-push', n === 0);
    }
    if (sub) sub.textContent = st.sub ? ` · ${st.sub}` : '';
  }

  renderTotal() {
    super.renderTotal();
    this.paintFoot();
  }

  /* ---------------- 주사위 ---------------- */
  setDieFaces(dice) {
    const els = this.$$('[data-die]');
    els.forEach((d, i) => {
      d.innerHTML = pipHTML(Number(dice[i]) || 1);
      d.style.transform = '';
    });
  }

  setResultDice(dice) {
    const box = this.q('[data-result-dice]');
    if (!box) return;
    if (!dice) { box.innerHTML = ''; box.classList.remove('is-on'); return; }
    box.innerHTML = [0, 1, 2].map((i) => sdieHTML(dice[i] || 1, 'sdie--big')).join('');
    box.classList.add('is-on');
  }

  /* ---------------- 슈퍼 배당 칸 ---------------- */
  supKey(sp) {
    const t = String(sp?.t || '');
    const v = String(sp?.v ?? '');
    if (t === 'combination') return `combination|${v}`;
    return `${t}|${v}`;
  }

  async revealSupers(list) {
    const items = (list || []).filter((sp) => sp && Number(sp.m) > 1);
    this._superKeys = new Set(items.map((sp) => this.supKey(sp)));
    for (const sp of items) {
      const key = this.supKey(sp);
      const [type, value] = key.split('|');
      const el = this.$$('.sbz2').find((z) => z.dataset.betType === type
        && String(z.dataset.betValue || '') === value);
      if (el) {
        el.classList.add('is-super');
        const badge = document.createElement('b');
        badge.className = 'sbz2__mult';
        badge.textContent = `${sp.m}x`;
        el.appendChild(badge);
        el.animate?.([
          { filter: 'brightness(2.2)' }, { filter: 'brightness(1)' },
        ], { duration: 420, easing: 'ease-out' });
        sound.tick();
      }
      await this.wait(150);
    }
  }

  /* 결과로 적중한 칸만 밝게 남기고 나머지 칸은 전부 어둡게 딤 처리한다(영상과 같음) */
  winKeys(r) {
    const dice = (r.dice || []).map(Number);
    const total = Number(r.total ?? dice.reduce((a, b) => a + b, 0));
    const win = new Set();
    if (r.triple) {
      win.add('any_triple|');
      win.add(`specific_triple|${dice[0]}`);
      win.add(`sum|${total}`);
    } else {
      if (total >= 4 && total <= 10) win.add('small|');
      if (total >= 11 && total <= 17) win.add('big|');
      win.add(total % 2 ? 'odd|' : 'even|');
      win.add(`sum|${total}`);
    }
    const uniq = [...new Set(dice)].sort((a, b) => a - b);
    for (let i = 0; i < uniq.length; i += 1) {
      for (let j = i + 1; j < uniq.length; j += 1) win.add(`combination|${uniq[i]}-${uniq[j]}`);
    }
    const counts = {};
    dice.forEach((d) => { counts[d] = (counts[d] || 0) + 1; });
    Object.entries(counts).forEach(([n, c]) => { if (c >= 2) win.add(`double|${n}`); });
    uniq.forEach((n) => win.add(`single|${n}`));
    return win;
  }

  highlightWinners(r) {
    const win = this.winKeys(r);
    this.$$('.sbz2').forEach((z) => {
      const key = `${z.dataset.betType}|${String(z.dataset.betValue || '')}`;
      const hit = win.has(key);
      z.classList.remove('is-lose');
      z.classList.toggle('is-win', hit);
      z.classList.toggle('is-dim', !hit);
      if (hit) {
        z.animate?.([
          { transform: 'scale(.94)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' },
        ], { duration: 460, easing: 'cubic-bezier(.2, .9, .3, 1.4)' });
      }
    });
  }

  /* ---------------- 연출 5단계 ---------------- */
  async animateRound(res) { await this.animate(res); }

  async animate(res) {
    const s = this;
    const r = res.result || {};
    const dice = (r.dice || [1, 1, 1]).map((n) => Number(n) || 1);
    const supers = Array.isArray(r.super) ? r.super : [];
    s.root = s.root || s.q('.sbv');
    s.$$('.sbz2').forEach((z) => z.classList.remove('is-win', 'is-lose', 'is-hit', 'is-dim'));
    s.$$('.sbz2__mult').forEach((m) => m.remove());
    s.$$('.sbz2').forEach((z) => z.classList.remove('is-super'));
    s.setResultDice(null);

    /* 1) 마감 — 칩·실행취소·×2 숨기고 돔으로 줌인 */
    s.root?.classList.add('is-rolling');
    sound.lock();
    await s.wait(90);
    s.root?.classList.add('is-zoom');
    await s.wait(430);

    /* 2) 주사위 흔들기 */
    const tick = s.tickLoop(120);
    const shake = setInterval(() => sound.diceShake(), 280);
    const spin = setInterval(() => {
      s.$$('[data-die]').forEach((d) => {
        d.innerHTML = pipHTML(1 + Math.floor(Math.random() * 6));
        d.style.transform = `rotate(${(Math.random() * 70 - 35).toFixed(0)}deg) translateY(${(Math.random() * 5 - 2.5).toFixed(1)}px)`;
      });
    }, 85);
    await s.wait(520);

    /* 3) 흔들리는 동안 금색 슈퍼 배당이 한 칸씩 꽂힌다 */
    await s.revealSupers(supers);
    clearInterval(spin);
    clearInterval(shake);
    tick();
    await s.wait(420);

    /* 4) 주사위 정지 + 돔 위 큰 주사위 */
    s.root?.classList.remove('is-rolling');
    s.setDieFaces(dice);
    s.setResultDice(dice);
    s.$$('[data-die]').forEach((d, i) => {
      d.animate?.([{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 260, delay: i * 70, easing: 'ease-out' });
    });
    sound.dice();
    await s.wait(260);

    /* 5) 적중 칸 점등 + 상단 기록 */
    s.highlightWinners(r);
    s.renderRecent();
    await s.wait(340);
  }
}


/* ============================================================
   크레이지 타임 (Crazy Time) — 에볼루션 영상 1:1 전면 개편 (v22)
     영상 참조: work/vid-check-5/frame_015 · 034 (베팅판)
                · 020 (마감) · 025 (톱 슬롯) · 030 (휠 줌인·정지)
   · 5단계: ① 베팅 → ② 마감(NO MORE BETS) → ③ 톱 슬롯 → ④ 휠 줌인 → ⑤ 정산
   · 다른 12개 게임·기존 회원 데이터는 건드리지 않는다(신규 클래스만 교체)
   ============================================================ */

/* 웨지 색 — 영상의 파스텔 팔레트(1=청록 · 2=금 · 5=로즈 · 10=라벤더, 보너스=티켓색) */
const CT_WEDGE = {
  '1x': ['#8ADBD1', '#3F9C92'],
  '2x': ['#F3CE74', '#B98D33'],
  '5x': ['#EDA9B5', '#B96C7C'],
  '10x': ['#BCADE0', '#7E70B4'],
  coin_flip: ['#3A7DB8', '#16456B'],
  cash_hunt: ['#2F9160', '#175A36'],
  pachinko: ['#B2419C', '#6E1D63'],
  crazy_time: ['#C43A2C', '#7C1C15'],
};
const CT_NUM = { '1x': '1', '2x': '2', '5x': '5', '10x': '10' };
const CT_SHORT = { '1x': '1x', '2x': '2x', '5x': '5x', '10x': '10x', coin_flip: 'COIN', cash_hunt: 'CASH', pachinko: 'PACH', crazy_time: 'CRAZY' };
const CT_STRIP_LABEL = { '1x': '1', '2x': '2', '5x': '5', '10x': '10', coin_flip: 'COIN', cash_hunt: 'CASH', pachinko: 'PACH', crazy_time: 'CRAZY' };

/* 베팅판 8칸 — 영상 순서: 1·2 / 5·10 / COIN FLIP·PACHINKO / CASH HUNT·CRAZY TIME */
const CT_TILES = [
  { key: '1x', num: '1', tag: '1X 지급', color: '#5FD6CB', a: '#26958D', b: '#0A4B46' },
  { key: '2x', num: '2', tag: '2X 지급', color: '#F3D07A', a: '#B98D2E', b: '#4A3606' },
  { key: '5x', num: '5', tag: '5X 지급', color: '#F0AFBC', a: '#B4667A', b: '#4A1B26' },
  { key: '10x', num: '10', tag: '10X 지급', color: '#B6A8EC', a: '#6E5FAC', b: '#251F52' },
  {
    key: 'coin_flip', ticket: 'coin', color: '#2C6FA8', t2: '#123F63', label: 'COIN<br>FLIP',
    stub: '<i class="is-red"></i><i></i><i></i>', tag: '보너스 게임',
  },
  {
    key: 'pachinko', ticket: 'pach', color: '#7E2E8E', t2: '#4A1656', label: 'Pachinko', script: true,
    stub: '<i class="is-swirl"></i><i></i>', tag: '보너스 게임',
  },
  {
    key: 'cash_hunt', ticket: 'cash', color: '#2E7D4F', t2: '#154B2C', label: 'CASH<br>HUNT',
    stub: '<i class="is-tgt"></i><i></i>', tag: '보너스 게임',
  },
  {
    key: 'crazy_time', ticket: 'ct', color: '#A3242C', t2: '#61131A', label: 'CRAZY<br>TIME',
    stub: '<i></i><i></i>', tag: '보너스 게임', fan: true,
  },
];

/* 딜러 — 영상(frame_015)의 빨간 재킷 진행자 */
function crazyDealerSVG() {
  const u = `ctd${(crazyDealerSVG.n = (crazyDealerSVG.n || 0) + 1)}`;
  return `<svg viewBox="0 0 200 220" preserveAspectRatio="xMinYMax meet" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${u}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7DCC4"/><stop offset=".62" stop-color="#E6BF9D"/><stop offset="1" stop-color="#C08E6A"/></linearGradient>
      <linearGradient id="${u}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9A7040"/><stop offset=".45" stop-color="#5E3F1F"/><stop offset="1" stop-color="#2A1A0B"/></linearGradient>
      <linearGradient id="${u}j" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E74646"/><stop offset=".42" stop-color="#B81722"/><stop offset="1" stop-color="#650810"/></linearGradient>
      <linearGradient id="${u}j2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D22B33"/><stop offset="1" stop-color="#8A0F19"/></linearGradient>
      <linearGradient id="${u}p" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FBF8F1"/><stop offset="1" stop-color="#D9D2C4"/></linearGradient>
    </defs>
    <ellipse cx="98" cy="216" rx="78" ry="7" fill="rgba(0,0,0,.38)"/>
    <!-- 다리 -->
    <path d="M72 158h50l-5 58H77Z" fill="#171215"/>
    <!-- 왼팔 (마이크) -->
    <path d="M46 118c-13 14-16 34-10 52" stroke="url(#${u}j2)" stroke-width="17" stroke-linecap="round" fill="none"/>
    <circle cx="37" cy="173" r="7.5" fill="#E8C3A2"/>
    <!-- 재킷 -->
    <path d="M98 76c-31 0-54 16-60 42-3 12-4 24-4 40h128c0-16-1-28-4-40-6-26-29-42-60-42Z" fill="url(#${u}j)"/>
    <!-- 셔츠 -->
    <path d="M86 80h24l4 44-16 18-16-18Z" fill="url(#${u}p)"/>
    <path d="M98 86c4 0 6.5 2.6 6.5 6l-6.5 5-6.5-5c0-3.4 2.5-6 6.5-6Z" fill="#15100F"/>
    <path d="M93 96h10l2.6 15-7.6 7-7.6-7Z" fill="#15100F"/>
    <!-- 라펠 -->
    <path d="M86 80 70 92l16 40 8-46Z" fill="#8E0F19"/>
    <path d="M110 80l16 12-16 40-8-46Z" fill="#8E0F19"/>
    <!-- 오른팔 (몸통 옆) -->
    <path d="M150 118c12 14 14 34 8 52" stroke="url(#${u}j2)" stroke-width="17" stroke-linecap="round" fill="none"/>
    <circle cx="157" cy="173" r="7.5" fill="#E8C3A2"/>
    <!-- 목 -->
    <path d="M89 60h18v18c0 5-4 8-9 8s-9-3-9-8Z" fill="#D7AC88"/>
    <!-- 얼굴 -->
    <path d="M98 10c17 0 27 12 27 30 0 17-11 31-27 31S71 57 71 40c0-18 10-30 27-30Z" fill="url(#${u}s)"/>
    <path d="M98 6c18 0 27 13 28 27-5-8-13-12-21-11-9 1-19 0-25 4-3 2-5 6-6 10-1-4-2-7-2-11C72 13 84 6 98 6Z" fill="url(#${u}h)"/>
    <path d="M82 38c3-2 6-2 9 0M105 38c3-2 6-2 9 0" stroke="#3A2418" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <path d="M83 45c2.4-2 5.6-2 8 0-1.8 2.6-6 2.6-8 0ZM105 45c2.4-2 5.6-2 8 0-1.8 2.6-6 2.6-8 0Z" fill="#241509"/>
    <path d="M98 47v7l3 1" stroke="#C08F6B" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <path d="M92 60c4 2.4 8 2.4 12 0" stroke="#A64B3C" stroke-width="2" fill="none" stroke-linecap="round"/>
    <!-- 마이크 -->
    <rect x="33" y="150" width="6" height="20" rx="3" transform="rotate(12 36 160)" fill="#D9B45A"/>
    <ellipse cx="38" cy="148" rx="6" ry="7" fill="#F3D68C" transform="rotate(12 38 148)"/>
    <ellipse cx="36.6" cy="146.4" rx="2.4" ry="2.8" fill="#FFF3C4" transform="rotate(12 36.6 146.4)"/>
  </svg>`;
}

/* ============================================================
   크레이지 타임 전용 휠 (54칸) — 영상 1:1
   ============================================================ */
class CrazyWheel {
  constructor(canvas, segments) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.segments = segments;
    this.rot = 0;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.onResize = () => { this.resize(); this.draw(this.rot); };
    window.addEventListener('resize', this.onResize);
    this.resize();
  }

  destroy() { window.removeEventListener('resize', this.onResize); }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(140, Math.round(rect.width || 240));
    this.size = size;
    this.canvas.width = Math.round(size * this.dpr);
    this.canvas.height = Math.round(size * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.cx = size / 2;
    this.cy = size / 2;
    this.r = size / 2 - 1;
  }

  draw(rot) {
    const { ctx, cx, cy, r, segments } = this;
    if (!r) return;
    const TAU = Math.PI * 2;
    const n = segments.length;
    const seg = TAU / n;
    this.rot = rot;
    ctx.clearRect(0, 0, this.size, this.size);

    /* 골드 림 */
    const rim = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    rim.addColorStop(0, '#FFF9DF');
    rim.addColorStop(.3, '#EDD188');
    rim.addColorStop(.55, '#C39A3D');
    rim.addColorStop(.8, '#8A6520');
    rim.addColorStop(1, '#FDF0BE');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fillStyle = rim; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * .962, 0, TAU); ctx.fillStyle = '#27150A'; ctx.fill();

    const rOut = r * .905;
    const rIn = r * .40;

    for (let i = 0; i < n; i += 1) {
      const s = segments[i];
      const a0 = rot + i * seg - Math.PI / 2;
      const a1 = a0 + seg;
      const pair = CT_WEDGE[s.key] || ['#8A8A8A', '#4A4A4A'];
      const g = ctx.createRadialGradient(cx, cy, rIn, cx, cy, rOut);
      g.addColorStop(0, pair[1]);
      g.addColorStop(1, pair[0]);
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0, a1);
      ctx.arc(cx, cy, rIn, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.lineWidth = Math.max(.4, r * .004);
      ctx.stroke();

      const a = a0 + seg / 2;
      const bonus = !!CT_WEDGE[s.key] && s.key.length > 2 && !s.key.endsWith('x');

      if (bonus) {
        /* 보너스 리본 — 가운데를 따라 금색 글자를 세로로 */
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(a + Math.PI / 2);
        /* 리본 */
        ctx.beginPath();
        ctx.moveTo(-r * .028, -r * .46);
        ctx.lineTo(r * .028, -r * .46);
        ctx.lineTo(r * .028, -r * .875);
        ctx.lineTo(-r * .028, -r * .875);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,236,180,.16)';
        ctx.fill();
        /* 심볼 */
        const sr = r * .062;
        ctx.beginPath(); ctx.arc(0, -r * .46, sr, 0, TAU);
        if (s.key === 'pachinko') {
          ctx.fillStyle = '#F6E0A0'; ctx.fill();
          ctx.strokeStyle = '#C93A8B'; ctx.lineWidth = Math.max(1, r * .012);
          for (let k = 0; k < 3; k += 1) {
            ctx.beginPath();
            ctx.arc(0, -r * .46, sr * (.8 - k * .24), k * 2.1, k * 2.1 + 2.6);
            ctx.stroke();
          }
        } else if (s.key === 'coin_flip') {
          ctx.fillStyle = '#E9C25E'; ctx.fill();
          ctx.strokeStyle = '#8C5E12'; ctx.lineWidth = Math.max(.6, r * .006); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -r * .46, sr * .45, 0, TAU);
          ctx.fillStyle = '#B8232A'; ctx.fill();
        } else if (s.key === 'cash_hunt') {
          ctx.fillStyle = '#EFE6C8'; ctx.fill();
          ctx.strokeStyle = '#B8232A'; ctx.lineWidth = Math.max(1, r * .011); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, -r * .46, sr * .5, 0, TAU);
          ctx.strokeStyle = '#2E6FB8'; ctx.stroke();
        } else {
          ctx.fillStyle = '#F3D68C'; ctx.fill();
          ctx.beginPath(); ctx.arc(0, -r * .46, sr * .5, 0, TAU);
          ctx.fillStyle = '#B8232A'; ctx.fill();
        }
        /* 이름 (바깥 → 가운데, 휠 위쪽에서 아래로 읽힌다) */
        const word = CT_SHORT[s.key] || '';
        const d0 = r * .868;
        const d1 = r * .575;
        const step = (d0 - d1) / Math.max(1, word.length);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.max(3.6, r * .052)}px Georgia, "Times New Roman", serif`;
        ctx.fillStyle = '#FFF3CE';
        ctx.shadowColor = 'rgba(0,0,0,.75)';
        ctx.shadowBlur = r * .018;
        for (let j = 0; j < word.length; j += 1) ctx.fillText(word[j], 0, -(d0 - step * (j + .5)));
        ctx.shadowBlur = 0;
        ctx.restore();
      } else {
        /* 숫자 명패 (모서리 둥근 사각 + 흰 숫자) */
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(a + Math.PI / 2);
        ctx.translate(0, -r * .745);
        const w = r * .036;
        const h = r * .046;
        const rad = Math.max(1, r * .014);
        ctx.beginPath();
        ctx.moveTo(-w + rad, -h);
        ctx.arcTo(w, -h, w, h, rad);
        ctx.arcTo(w, h, -w, h, rad);
        ctx.arcTo(-w, h, -w, -h, rad);
        ctx.arcTo(-w, -h, w, -h, rad);
        ctx.closePath();
        ctx.fillStyle = 'rgba(12,8,18,.92)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,244,214,.55)';
        ctx.lineWidth = Math.max(.4, r * .0045);
        ctx.stroke();
        ctx.fillStyle = '#FFFDF6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const fs = Math.max(4, r * (s.key === '10x' ? .048 : .06));
        ctx.font = `700 ${fs}px Georgia, "Times New Roman", serif`;
        ctx.fillText(CT_NUM[s.key] || '', 0, 0.2);
        ctx.restore();
      }
    }

    /* 페그 */
    for (let i = 0; i < n; i += 1) {
      const a = rot + i * seg - Math.PI / 2;
      const pr = r * .932;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * pr, cy + Math.sin(a) * pr, Math.max(.7, r * .009), 0, TAU);
      ctx.fillStyle = '#F6E3A8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,80,20,.7)';
      ctx.lineWidth = Math.max(.3, r * .003);
      ctx.stroke();
    }

    /* 허브 */
    const hr = r * .315;
    const hub = ctx.createRadialGradient(cx - hr * .3, cy - hr * .38, hr * .1, cx, cy, hr);
    hub.addColorStop(0, '#B02A32');
    hub.addColorStop(.55, '#7C1219');
    hub.addColorStop(1, '#3A070C');
    ctx.beginPath(); ctx.arc(cx, cy, hr, 0, TAU); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = Math.max(1, r * .022); ctx.strokeStyle = '#E7C36A'; ctx.stroke();
    ctx.lineWidth = Math.max(.5, r * .008); ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.arc(cx, cy, hr * .88, 0, TAU); ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F6DD9A';
    ctx.font = `700 ${r * .085}px Georgia, "Times New Roman", serif`;
    ctx.fillText('CRAZY', cx, cy - r * .028);
    ctx.font = `700 ${r * .072}px Georgia, "Times New Roman", serif`;
    ctx.fillText('TIME', cx, cy + r * .072);
  }

  async spinTo(key, dur = 3400, turns = 5) {
    const idxs = this.segments.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
    const i = idxs.length ? idxs[Math.floor(Math.random() * idxs.length)] : 0;
    return this.spinToIndex(i, dur, turns);
  }

  async spinToIndex(i, dur = 3400, turns = 5) {
    const TAU = Math.PI * 2;
    const seg = TAU / this.segments.length;
    const from = this.rot;
    const target = -(i + .5) * seg;
    let delta = (target - from) % TAU;
    if (delta < 0) delta += TAU;
    delta += TAU * turns;
    const t0 = performance.now();
    let lastPeg = -1;
    await new Promise((resolve) => {
      const frame = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - p, 3.4);
        const rot = from + delta * e;
        this.draw(rot);
        /* 플래퍼가 페그를 지날 때마다 틱 — 회전이 빨라지면 저절로 촘촘해진다 */
        const peg = Math.floor((((rot % TAU) + TAU) % TAU) / seg);
        if (peg !== lastPeg) { if (lastPeg >= 0) sound.tick(); lastPeg = peg; }
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }
}

class CrazyTimeTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true,
      hideSide: true,
      trend: (rows) => trendFrom(rows, (o) => {
        const seg = o?.segment;
        if (!seg) return null;
        if (CRAZY_BONUS.has(seg) || seg === 'crazy_time') return 'bonus';
        return 'num';
      }, [['num', '숫자', '#5FC9BC'], ['bonus', '보너스', '#D267C4']]),
      pays: [
        ['1 · 2 · 5 · 10 (숫자)', '1:1 · 2:1 · 5:1 · 10:1'],
        ['COIN FLIP', '보너스 · 평균 ×11'], ['CASH HUNT', '보너스 · 평균 ×23'],
        ['PACHINKO', '보너스 · 평균 ×23'], ['CRAZY TIME', '보너스 · 평균 ×40'],
        ['TOP SLOT', '×2 · ×5 · ×10 · ×50 (같은 구역이면 지급에 곱)'],
      ],
      rules: [
        '에볼루션 크레이지 타임과 같은 54칸 휠입니다: 1×21 · 2×13 · 5×7 · 10×4 · 코인플립 4 · 캐시헌트 2 · 파친코 2 · 크레이지타임 1.',
        '숫자 구역은 나온 숫자만큼 지급합니다(1→1:1 · 2→2:1 · 5→5:1 · 10→10:1).',
        'TOP SLOT이 한 구역에 2~50× 배율을 배정하고(붙지 않을 수도 있습니다), 휠이 같은 구역에 멈추면 당첨금에 그 배율이 곱해집니다.',
        '4종 보너스는 보너스 게임에서 배율이 정해지며, 같은 구역이 TOP SLOT에 배정됐다면 보너스 배율에도 곱해집니다.',
        '보너스 게임은 서버가 결과를 확정합니다. 시간 안에 고르지 않으면 자동으로 정산됩니다.',
      ],
      tip: '8개 구역에 동시에 베팅할 수 있습니다. 모든 결과·지급·잔액은 서버가 계산합니다.',
      init: (s) => {
        s.wheel = new CrazyWheel(s.q('[data-wheel]'), CRAZY_SEGMENTS);
        s.wheel.draw(0);
        s.resetTopSlot();
        s.renderToks();
        s.paintRing(Number(s.liveBetMs || 22000) / 1000);
        setTimeout(() => s.restoreBonus(), 900);
      },
      animate: (s, res) => s.animate(s, res),
      clearStage: (s) => s.clearStage(),
    });
    this._bonusBox = null;
    this._tsTimer = null;
  }

  /* ---------------- 셸 ---------------- */
  shellHTML() {
    const room = this.room || {};
    const name = room.name || this.game.name || '크레이지 타임';
    const no = room.no || '01';
    const tiles = CT_TILES.map((t) => {
      if (t.num) {
        return `<button type="button" class="ctv__tile" data-bet-type="${t.key}" data-bet-label="${t.num}"
            style="--tl:${t.color};--tl-a:${t.a};--tl-b:${t.b}" aria-label="${t.num} 배팅">
            <span class="ctv__spark ctv__spark--l" aria-hidden="true"></span>
            <span class="ctv__crest"><b>${t.num}</b></span>
            <span class="ctv__spark ctv__spark--r" aria-hidden="true"></span>
            <span class="ctv__tag">${t.tag}</span>
            <span class="betspot" data-betspot></span>
          </button>`;
      }
      const fan = t.fan
        ? `<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M12 12 0 2h24Z" fill="#F3D68C"/><path d="M12 11 4 4h16Z" fill="#C93A8B"/><path d="M12 10 7 5.5h10Z" fill="#F3D68C"/></svg>`
        : '';
      return `<button type="button" class="ctv__tile ctv__tile--ticket" data-bet-type="${t.key}" data-bet-label="${esc(t.label.replace(/<br>/g, ' '))}"
          style="--tk:${t.color};--tk2:${t.t2}" aria-label="${esc(t.label.replace(/<br>/g, ' '))} 배팅">
          <span class="ctv__stub" aria-hidden="true">${t.stub}</span>
          <span class="ctv__ink${t.script ? ' is-script' : ''}">${fan}<b>${t.label}</b></span>
          <span class="ctv__tag">${t.tag}</span>
          <span class="betspot" data-betspot></span>
        </button>`;
    }).join('');

    return `
      <div class="ctv" data-phase="betting">
        <div class="ctv__strip" data-strip aria-label="최근 결과"></div>

        <section class="ctv__studio" aria-label="크레이지 타임 라이브 스튜디오">
          <div class="ctv__dealer" aria-hidden="true">${crazyDealerSVG()}</div>
          <div class="ctv__sign" aria-hidden="true">CRAZY TIME</div>

          <div class="ctv__ts" data-topslot aria-label="톱 슬롯">
            <div class="ctv__ts-wins">
              <div class="ctv__ts-win"><div class="ctv__ts-reel is-seg" data-reel-seg><b>READY</b></div></div>
              <div class="ctv__ts-win"><div class="ctv__ts-reel is-mult" data-reel-mult><b>—</b></div></div>
            </div>
          </div>

          <div class="ctv__wheelwrap" data-wheelwrap>
            <canvas data-wheel width="600" height="600" aria-label="크레이지 타임 휠"></canvas>
            <span class="ctv__ptr" aria-hidden="true">
              <svg viewBox="0 0 40 92" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="ctvPtrGold" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stop-color="#7E540F"/><stop offset=".22" stop-color="#E8BE63"/>
                    <stop offset=".5" stop-color="#FFF3C6"/><stop offset=".78" stop-color="#D8A744"/>
                    <stop offset="1" stop-color="#6E470A"/>
                  </linearGradient>
                  <linearGradient id="ctvPtrNeedle" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stop-color="#8E0B12"/><stop offset=".35" stop-color="#F0343C"/>
                    <stop offset=".55" stop-color="#FF6A5E"/><stop offset=".8" stop-color="#C81420"/>
                    <stop offset="1" stop-color="#6C060C"/>
                  </linearGradient>
                </defs>
                <!-- 금색 브래킷(12시 고정대) -->
                <path d="M7 3h26l-2.6 24H9.6Z" fill="#3A1F04" stroke="#3A1F04" stroke-width="4.6" stroke-linejoin="round"/>
                <path d="M7 3h26l-2.6 24H9.6Z" fill="url(#ctvPtrGold)" stroke="#FFEFC0" stroke-width="1" stroke-linejoin="round"/>
                <path d="M11.6 8.6h16.8" stroke="#FFFDF0" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>
                <path d="M10.8 22.6h18.4" stroke="#5A3906" stroke-width="1.4" opacity=".7"/>
                <!-- 금색 고리(축) -->
                <rect x="12.4" y="21.6" width="15.2" height="6.4" rx="2.4" fill="url(#ctvPtrGold)" stroke="#3A1F04" stroke-width="1.6"/>
                <!-- 빨간 바늘 침 -->
                <path d="M17.4 26h5.2l-.9 58.6c-.05 2.2-1.6 3.4-1.7 3.4s-1.65-1.2-1.7-3.4Z"
                      fill="#3A0508" stroke="#3A0508" stroke-width="3.4" stroke-linejoin="round"/>
                <path d="M17.4 26h5.2l-.9 58.6c-.05 2.2-1.6 3.4-1.7 3.4s-1.65-1.2-1.7-3.4Z"
                      fill="url(#ctvPtrNeedle)" stroke="#FFD9C8" stroke-width=".7" stroke-linejoin="round"/>
                <path d="M18.5 28.4h1.2l-.5 55.2c-.02.9-.2 1.4-.3 1.4Z" fill="#FFF3EE" opacity=".75"/>
                <!-- 끝단 다이아몬드 -->
                <path d="M20 78.6l2.9 4.4-2.9 6.4-2.9-6.4Z" fill="url(#ctvPtrGold)" stroke="#3A1F04" stroke-width="1.2" stroke-linejoin="round"/>
              </svg>
            </span>
          </div>

          <a class="ctv__back" href="#/lobby" aria-label="로비로">${icons.arrowLeft}</a>

          <div class="ctv__ring" data-ring aria-label="베팅 마감까지 남은 시간">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle class="ctv__ringbg" cx="24" cy="24" r="20"></circle>
              <circle class="ctv__ringfg" cx="24" cy="24" r="20" data-ringarc></circle>
            </svg>
            <b data-ringnum>22</b>
          </div>

          <div class="ctv__toks" data-toks aria-hidden="true"></div>
          <div class="ctv__nomore" data-nomore hidden>NO MORE BETS</div>
          <div class="ctv__result" data-result hidden></div>
        </section>

        <section class="ctv__board" aria-label="크레이지 타임 베팅판">
          ${tiles}
          <span class="ctv__disc ctv__disc--1" aria-hidden="true"></span>
          <span class="ctv__disc ctv__disc--2" aria-hidden="true"></span>
        </section>

        <div class="ctv__dock">
          <section class="gctl" aria-label="베팅 도구">
            <div class="ggrp">
              <span class="clabel">실행 취소하다</span>
              <button type="button" class="cbtn" data-undo aria-label="직전 베팅 취소">${icons.undo}</button>
            </div>
            <div class="gchipwrap">
              <div class="gchipmenu" data-chipmenu hidden role="group" aria-label="칩 선택">${this.chipMenuHTML()}</div>
              <button type="button" class="gstack" data-chipstack aria-haspopup="true" aria-expanded="false" aria-label="칩 선택하기">
                <span data-stackface></span>
              </button>
            </div>
            <div class="ggrp ggrp--r">
              <button type="button" class="cbtn cbtn--x2" data-rebet-x2 aria-label="현재 베팅 2배 또는 이전 라운드 동일 베팅"><b data-redouble>×2</b></button>
              <span class="clabel" data-redouble-cap>2배로 하다</span>
              <button type="button" class="cbtn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">${icons.menu}</button>
            </div>
          </section>
          ${this.menuHTML()}
        </div>

        <div class="ctv__foot">
          <div class="gfoot-l">
            <span class="gline"><em>총 베팅금</em><b data-total>₩0</b><small data-betcount></small></span>
            <span class="gline"><em>잔고</em><b data-bal>₩0</b></span>
          </div>
          <div class="gfoot-r">
            <span class="gno" data-roundno>#—</span>
            <span class="gtb"><b>${esc(name)} ${esc(no)}</b><em>₩${fmt(this.min)} – ${fmt(this.max)}</em></span>
          </div>
        </div>
      </div>`;
  }

  mount(host) {
    document.body.classList.add('is-crazy');
    super.mount(host);
    this.root = this.q('.ctv');
  }

  destroy() {
    document.body.classList.remove('is-crazy');
    clearInterval(this._tsTimer);
    this.hideBonus();
    this.wheel?.destroy?.();
    super.destroy();
  }

  /* ---------------- 최근 결과 바 ---------------- */
  renderRecent() {
    const host = this.q('[data-strip]');
    if (!host) return;
    const rows = (this.live ? this.shared : []).slice(-13).reverse();
    if (!rows.length) {
      host.innerHTML = '<span class="ctv__sc is-empty">—</span>';
      return;
    }
    host.innerHTML = rows.map((h) => {
      const o = h.outcome || {};
      const seg = o.segment || '';
      const cls = CRAZY_BONUS.has(seg) || seg === 'crazy_time' ? 'is-b' : `is-${seg}`;
      const fresh = Number(h.no) === Number(this.roundNo) && this.phase !== 'betting';
      const label = CT_STRIP_LABEL[seg] || '·';
      const top = o.top?.target === seg && Number(o.top.mult) > 1 ? ` · 톱슬롯 ×${o.top.mult}` : '';
      return `<span class="ctv__sc ${cls}${fresh ? ' is-fresh' : ''}" title="${esc(segmentKo(seg) + top)}">${esc(label)}</span>`;
    }).join('');
  }

  /* ---------------- 원형 카운트다운 ---------------- */
  paintRing(secs) {
    const ring = this.q('[data-ring]');
    const num = this.q('[data-ringnum]');
    const arc = this.q('[data-ringarc]');
    if (!ring || !Number.isFinite(secs)) return;
    const total = Math.max(1, Math.round((this.liveBetMs || 22000) / 1000));
    const left = Math.max(0, Math.min(total, secs));
    const C = 2 * Math.PI * 20;
    if (arc) {
      arc.style.strokeDasharray = String(C);
      arc.style.strokeDashoffset = String(C * (1 - left / total));
    }
    if (num) num.textContent = String(Math.max(0, Math.ceil(left)));
    ring.classList.toggle('is-urgent', left <= 5);
    ring.hidden = false;
  }

  tickLive() {
    super.tickLive();
    if (this.destroyed) return;
    const ring = this.q('[data-ring]');
    if (this.phase === 'betting') {
      const left = (this.closesAt - this.serverNow()) / 1000;
      this.paintRing(left);
      if (ring) ring.hidden = false;
    } else if (ring) {
      ring.hidden = true;
    }
  }

  applyLive(st, initial) {
    const before = this.roundNo;
    super.applyLive(st, initial);
    if (this.destroyed) return;
    if (this.roundNo !== before) {
      this.resetScene();
      /* 마지막 라운드의 톱 슬롯 결과를 마퀴에 남겨 둔다(다음 회전까지) */
      const lastTop = st?.last?.outcome?.top;
      if (lastTop?.target) this.setTopSlot(lastTop.target, Number(lastTop.mult) || 2);
    }
    const root = this.root;
    if (!root) return;
    const betting = this.phase === 'betting';
    root.classList.toggle('is-closed', !betting && this.phase !== 'result');
    if (this.phase === 'betting') this.paintRing((this.closesAt - this.serverNow()) / 1000);
  }

  resetScene() {
    this.root?.classList.remove('is-closed', 'is-slot', 'is-zoom', 'is-result');
    this.resetTopSlot();
    this.$$('.ctv__x').forEach((n) => n.remove());
    this.$$('.ctv__tile').forEach((z) => z.classList.remove('is-win', 'is-lose', 'has-bet'));
    this.$$('.ctv__tok').forEach((t) => t.remove());
    this.renderToks();
  }

  clearStage() {
    this.resetScene();
    const res = this.q('[data-result]');
    if (res) res.hidden = true;
  }

  /* ---------------- 베팅 토큰 (휠 아래 띠) ---------------- */
  renderToks() {
    const host = this.q('[data-toks]');
    if (!host) return;
    const list = [...this.bets.values()].slice(0, 6);
    host.innerHTML = list.map((b) => {
      if (b.type.length > 2 && !b.type.endsWith('x')) {
        return `<span class="ctv__tok ctv__tok--b" title="${esc(b.label)}">${esc(CT_SHORT[b.type] ? CT_SHORT[b.type][0] : 'B')}</span>`;
      }
      return `<span class="ctv__tok ctv__tok--${b.type}" title="${esc(b.label)}">${esc(this.shortAmt(b.amount))}</span>`;
    }).join('');
  }

  shortAmt(n) {
    return n >= 1000000 ? `${Math.round(n / 100000) / 10}M` : n >= 10000 ? `${Math.round(n / 1000)}K` : fmt(n);
  }

  renderTotal() {
    super.renderTotal();
    this.renderToks();
  }

  /* ---------------- 마감 ---------------- */
  async closeLive() {
    if (this.phase !== 'betting') return;
    this.root?.classList.add('is-closed');
    const ring = this.q('[data-ring]');
    if (ring) ring.hidden = true;
    return super.closeLive();
  }

  /* ---------------- 톱 슬롯 ---------------- */
  resetTopSlot() {
    clearInterval(this._tsTimer);
    const box = this.q('[data-topslot]');
    const segEl = this.q('[data-reel-seg]');
    const multEl = this.q('[data-reel-mult]');
    if (segEl) segEl.innerHTML = '<b>READY</b>';
    if (multEl) multEl.innerHTML = '<b>—</b>';
    box?.classList.remove('is-spinning', 'is-landed', 'is-match');
  }

  startTopSlot() {
    const box = this.q('[data-topslot]');
    const segEl = this.q('[data-reel-seg]');
    const multEl = this.q('[data-reel-mult]');
    if (!segEl || !multEl) return;
    const keys = Object.keys(CT_SHORT);
    const mults = [2, 2, 2, 5, 10, 50];
    box?.classList.remove('is-landed', 'is-match');
    box?.classList.add('is-spinning');
    clearInterval(this._tsTimer);
    this._tsTimer = setInterval(() => {
      const k = keys[Math.floor(Math.random() * keys.length)];
      segEl.innerHTML = `<b>${CT_SHORT[k]}</b>`;
      multEl.innerHTML = `<b>${mults[Math.floor(Math.random() * mults.length)]}x</b>`;
    }, 88);
  }

  setTopSlot(target, mult) {
    const segEl = this.q('[data-reel-seg]');
    const multEl = this.q('[data-reel-mult]');
    if (!segEl || !multEl) return;
    segEl.innerHTML = `<b>${CT_SHORT[target] || '—'}</b>`;
    multEl.innerHTML = `<b>${mult}x</b>`;
  }

  landTopSlot(seg, top) {
    clearInterval(this._tsTimer);
    const box = this.q('[data-topslot]');
    const segEl = this.q('[data-reel-seg]');
    const multEl = this.q('[data-reel-mult]');
    if (!segEl || !multEl) return;
    const target = top?.target || seg;
    const mult = Number(top?.mult) || 1;
    segEl.innerHTML = `<b>${CT_SHORT[target] || '—'}</b>`;
    multEl.innerHTML = `<b>${mult > 1 ? `${mult}x` : 'MISS'}</b>`;
    box?.classList.remove('is-spinning');
    box?.classList.add('is-landed');
    box?.classList.toggle('is-match', target === seg && mult > 1);
    this.markTop(target, mult);
    sound.reveal();
  }

  markTop(target, mult) {
    this.$$('.ctv__x').forEach((n) => n.remove());
    const zone = this.$$('.ctv__tile').find((z) => z.dataset.betType === target);
    if (!zone || !mult || mult <= 1) return;
    const b = document.createElement('b');
    b.className = 'ctv__x';
    b.textContent = `×${mult}`;
    b.setAttribute('aria-label', `톱 슬롯 ${mult}배`);
    zone.appendChild(b);
  }

  /* ---------------- 5단계 연출 ---------------- */
  async animate(s, res) {
    const r = res.result || {};
    const seg = r.segment || 'loss';
    const root = s.root;

    /* ③ 톱 슬롯 — 마퀴로 줌인 · 릴 회전 · 타겟·배율 고정 */
    s.hideNoMoreBets();
    root?.classList.add('is-slot');
    s.startTopSlot();
    await s.wait(200);
    await s.wait(1450);
    s.landTopSlot(seg, r.top);
    await s.wait(760);
    root?.classList.remove('is-slot');

    /* ④ 휠 줌인 — 회전 후 포인터 정지 (페그 틱은 CrazyWheel 이 실제 칸 통과에 맞춰 낸다) */
    root?.classList.add('is-zoom');
    await s.wait(380);
    await s.wheel.spinTo(seg, 3000, 4);
    await s.wait(600);

    /* ⑤ 결과 — 구역 점등 + 배너 */
    root?.classList.remove('is-zoom');
    root?.classList.add('is-result');
    s.markWinners(seg, res);
    s.renderRecent();
    await s.wait(480);

    if (res.bonus) {
      sound.bonus();
      await s.playBonus(res.bonus);
    } else if (CRAZY_BONUS.has(seg)) {
      await s.showBonusSpectator(seg);
    }
    await s.wait(260);
  }

  markWinners(seg, res) {
    const bets = res?.result?.bets || [];
    this.$$('.ctv__tile').forEach((z) => {
      const type = z.dataset.betType;
      const mine = bets.find((b) => b.bet_type === type);
      if (!mine) return;
      if (mine.pending) { z.classList.add('has-bet'); return; }
      z.classList.add(mine.payout > 0 ? 'is-win' : 'is-lose');
    });
    const win = this.$$('.ctv__tile').find((z) => z.dataset.betType === seg);
    if (win && !win.classList.contains('is-lose')) win.classList.add('is-win');
  }

  resultText(res) {
    const r = res.result || {};
    const seg = r.segment || 'loss';
    const hit = r.top && r.top.target === seg && Number(r.top.mult) > 1 ? ` · 톱 슬롯 ×${r.top.mult}` : '';
    return `${segmentKo(seg)}${hit}`;
  }

  /* 결과 배너 — 보너스가 정산됐다면 보너스 지급·잔고를 합쳐서 보여 준다 */
  showResult(res) {
    if (res && this._bonusBal != null) {
      res = {
        ...res,
        balance: this._bonusBal,
        payout: (Number(res.payout) || 0) + (Number(this._bonusPay) || 0),
        net: (Number(res.net) || 0) + (Number(this._bonusPay) || 0),
      };
      this._bonusPay = 0;
      this._bonusBal = null;
    }
    super.showResult(res);
  }

  clearResult() {
    this._bonusPay = 0;
    this._bonusBal = null;
    super.clearResult();
  }

  /* ---------------- 보너스 게임 ---------------- */
  bonusHost() { return this._bonusBox; }

  mountBonusBox() {
    this._bonusBox?.remove();
    const box = document.createElement('div');
    box.className = 'ctv__bonus';
    box.hidden = true;
    document.body.appendChild(box);
    this._bonusBox = box;
    return box;
  }

  async restoreBonus() {
    if (this.destroyed) return;
    try {
      const res = await api.bonusGet();
      if (res?.bonus && !this._bonusOpen) this.playBonus(res.bonus);
    } catch { /* 진행 중인 보너스 없음 */ }
  }

  hideBonus() {
    const box = this.bonusHost();
    this._bonusOpen = false;
    clearInterval(this._bonusTimer);
    if (!box) return;
    box.hidden = true;
    box.innerHTML = '';
    if (box.parentElement === document.body) { box.remove(); this._bonusBox = null; }
  }

  timerHTML() { return '<em class="ctb2__timer" data-bt>8</em>'; }

  startBonusTimer(seconds = 8, onEnd = null) {
    const box = this.bonusHost();
    let left = seconds;
    const tick = () => {
      const el = box?.querySelector('[data-bt]');
      if (el) el.textContent = String(Math.max(0, left));
      if (left <= 0) {
        clearInterval(this._bonusTimer);
        if (onEnd) onEnd();
        return;
      }
      left -= 1;
    };
    clearInterval(this._bonusTimer);
    tick();
    this._bonusTimer = setInterval(tick, 1000);
  }

  async playBonus(bonus) {
    if (this._bonusOpen) return;
    if (!bonus?.id) return;
    const box = this.mountBonusBox();
    this._bonusOpen = true;
    this._bonus = bonus;
    this._bonusPhase = this.phase;
    this.phase = 'playing';
    const seg = bonus.segment;
    const state = bonus.state || {};
    box.hidden = false;
    box.className = `ctv__bonus is-${seg}`;
    box.innerHTML = this.bonusShell(seg, bonus);
    const done = (res) => this.finishBonus(res);
    if (seg === 'coin_flip') this.runBonusCoin(box, bonus, state, done);
    else if (seg === 'cash_hunt') this.runBonusCash(box, bonus, state, done);
    else if (seg === 'pachinko') this.runBonusPach(box, bonus, state, done);
    else if (seg === 'crazy_time') this.runBonusWheel(box, bonus, state, done);
    else this.finishBonus(null);
  }

  bonusShell(seg, bonus) {
    return `<div class="ctb2 ctb2--${seg}">
      <div class="ctb2__hd"><b>BONUS GAME</b><span>${esc(segmentKo(seg))}</span>${this.timerHTML()}</div>
      <div class="ctb2__body" data-bonus-body></div>
      <div class="ctb2__ft"><b data-bonus-msg>진행 중…</b><span data-bonus-sub>베팅 ₩${fmt(bonus.bet)} · 서버 확정</span></div>
    </div>`;
  }

  async submitBonus(pick) {
    if (!this._bonus || this._bonusSent) return null;
    this._bonusSent = true;
    clearInterval(this._bonusTimer);
    try {
      const res = await api.bonusPlay(this._bonus.id, pick || {});
      return res;
    } catch (err) {
      if (err.isAuth) this.ctx.onAuthError();
      this.msg(err.message, true);
      return null;
    }
  }

  msg(text, err = false) {
    const el = this.bonusHost()?.querySelector('[data-bonus-msg]');
    if (el) { el.textContent = text; el.classList.toggle('is-err', err); }
  }

  async finishBonus(res) {
    const box = this.bonusHost();
    this._bonusOpen = false;
    this._bonusSent = false;
    clearInterval(this._bonusTimer);
    if (!box) return;
    if (res && typeof res.balance === 'number') {
      this.syncBalance(res.balance);
      /* 보너스 정산이 끝난 잔고를 이번 라운드의 최종 잔고로 고정한다
         (제출 직후의 pendingBalance 는 보너스 지급 전 값이라 덮어쓰면 안 된다) */
      this.pendingBalance = res.balance;
      this._bonusPay = Number(res.payout) || 0;
      this._bonusBal = res.balance;
    }
    const mult = Number(res?.multiplier) || 0;
    const pay = Number(res?.payout) || 0;
    const m = box.querySelector('[data-bonus-msg]');
    const sub = box.querySelector('[data-bonus-sub]');
    if (m) m.textContent = mult > 0 ? `×${mult} · ₩${fmt(pay)} 지급` : '보너스 정산 완료';
    if (sub) sub.textContent = res ? `보유 ₩${fmt(res.balance)}` : '서버 확정';
    box.classList.add('is-done');
    if (pay > 0) sound.win(); else sound.lose();
    await this.wait(2200);
    if (this.destroyed) return;
    this.hideBonus();
    this.phase = this._bonusPhase || 'result';
  }

  async showBonusSpectator(seg) {
    const box = this.mountBonusBox();
    if (!box) return;
    box.hidden = false;
    box.className = `ctv__bonus is-${seg}`;
    box.innerHTML = `<div class="ctb2"><div class="ctb2__hd"><b>BONUS GAME</b><span>${esc(segmentKo(seg))}</span></div>
      <div class="ctb2__body"><div class="ctb2__spec"><b>${esc(segmentKo(seg))}</b><span>이 구역에 베팅한 참가자만 보너스 게임에 참여합니다.</span></div></div></div>`;
    await this.wait(2200);
    if (this.destroyed) return;
    this.hideBonus();
  }

  /* 코인 플립 */
  async runBonusCoin(box, bonus, state, done) {
    const body = box.querySelector('[data-bonus-body]');
    const heads = Number(state.heads) || 0;
    const tails = Number(state.tails) || 0;
    body.innerHTML = `<div class="ctb2__coinrow">
        <div class="ctb2__side is-red" data-cf-red><b>RED</b><span>×${heads}</span></div>
        <div class="ctb2__coin" data-cf-coin><i>R</i><i class="is-b">B</i></div>
        <div class="ctb2__side is-blue" data-cf-blue><b>BLUE</b><span>×${tails}</span></div>
      </div>`;
    this.msg('코인을 던집니다…');
    const res = await this.submitBonus({});
    const coin = box.querySelector('[data-cf-coin]');
    coin?.classList.add('is-spin');
    await this.wait(1700);
    coin?.classList.remove('is-spin');
    if (res) {
      const side = res.pick?.side || (Number(res.multiplier) === heads ? 'heads' : 'tails');
      coin?.classList.add(side === 'heads' ? 'is-heads' : 'is-tails');
      box.querySelector(side === 'heads' ? '[data-cf-red]' : '[data-cf-blue]')?.classList.add('is-win');
      box.querySelector(side === 'heads' ? '[data-cf-blue]' : '[data-cf-red]')?.classList.add('is-lose');
    }
    await done(res);
  }

  /* 캐시 헌트 */
  async runBonusCash(box, bonus, state, done) {
    const body = box.querySelector('[data-bonus-body]');
    const n = Math.max(1, Number(state.count) || 108);
    body.innerHTML = `<div class="ctb2__grid" data-ch-grid>${Array.from({ length: n }, (_, i) => `<button type="button" class="ctb2__cell" data-ch="${i}"><i>?</i></button>`).join('')}</div>`;
    this.msg('목표를 고르세요 — 시간이 지나면 자동으로 선택됩니다.');
    let sent = false;
    const pickIt = async (i) => {
      if (sent) return;
      sent = true;
      const grid = box.querySelector('[data-ch-grid]');
      grid?.querySelectorAll('.ctb2__cell').forEach((c) => { c.disabled = true; c.classList.toggle('is-pick', Number(c.dataset.ch) === i); });
      const res = await this.submitBonus({ index: i });
      const cell = grid?.querySelector(`[data-ch="${res?.pick?.index ?? i}"]`);
      if (cell) { cell.innerHTML = `<i>×${res?.multiplier ?? 0}</i>`; cell.classList.add('is-win'); }
      await done(res);
    };
    body.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', () => { sound.click(); pickIt(Number(b.dataset.ch)); }));
    this.startBonusTimer(8, () => pickIt(Math.floor(Math.random() * n)));
  }

  /* 파친코 */
  async runBonusPach(box, bonus, state, done) {
    const body = box.querySelector('[data-bonus-body]');
    const slots = Array.isArray(state.slots) ? state.slots : [];
    body.innerHTML = `<div class="ctb2__pegs" data-pk-board>
        <span class="ctb2__puck" data-pk-puck></span>
        ${Array.from({ length: 30 }, (_, i) => `<i style="--x:${8 + (i * 37) % 84}%;--y:${12 + (i * 53) % 62}%"></i>`).join('')}
      </div>
      <div class="ctb2__slots">${slots.map((v, i) => `<span data-pk-slot="${i}">×${v}</span>`).join('')}</div>`;
    this.msg('퍼크가 떨어집니다…');
    const res = await this.submitBonus({});
    const idx = Number(res?.pick?.slot ?? 0);
    const board = box.querySelector('[data-pk-board]');
    const puck = box.querySelector('[data-pk-puck]');
    const target = box.querySelector(`[data-pk-slot="${idx}"]`);
    const bh = board?.clientHeight || 220;
    const tx = target && board ? (target.offsetLeft + target.offsetWidth / 2) - (board.clientWidth / 2) : 0;
    puck?.animate([
      { transform: 'translate(0,0)' },
      { transform: `translate(${tx * 0.35}px, ${bh * 0.45}px)`, offset: .5 },
      { transform: `translate(${tx * 0.8}px, ${bh * 0.8}px)`, offset: .8 },
      { transform: `translate(${tx}px, ${bh - 22}px)` },
    ], { duration: 1700, easing: 'cubic-bezier(.35,.0,.75,1)', fill: 'forwards' });
    await this.wait(1750);
    target?.classList.add('is-win');
    await done(res);
  }

  /* 크레이지 타임 월드 */
  async runBonusWheel(box, bonus, state, done) {
    const body = box.querySelector('[data-bonus-body]');
    const vals = Array.isArray(state.segments) ? state.segments : [];
    const CT_COL = { 600: '#C9A227', 150: '#A3242C', 60: '#8A4A9E', 40: '#6E3A9C', 25: '#4E2C74', 15: '#39204F' };
    const segs = (vals.length ? vals : Array.from({ length: 64 }, () => 15)).map((v, i) => ({
      key: String(i), label: `${v}×`, color: CT_COL[Number(v)] || (i % 2 ? '#3B1F55' : '#5A2A73'),
    }));
    body.innerHTML = `<div class="ctb2__wheel"><canvas width="620" height="620"></canvas>
        <div class="ctb2__flaps">
          <button type="button" class="ctb2__flap is-red" data-flap="red"><b>RED</b></button>
          <button type="button" class="ctb2__flap is-blue" data-flap="blue"><b>BLUE</b></button>
          <button type="button" class="ctb2__flap is-yellow" data-flap="yellow"><b>YELLOW</b></button>
        </div></div>`;
    const wheel = new SegmentWheel(body.querySelector('canvas'), segs, {
      hub: 'CRAZY TIME', labelScale: 0.042, labelRadius: 0.7, labelColor: '#FFF1C6',
    });
    wheel.draw(0);
    this.msg('플래퍼를 선택하세요 — 시간이 지나면 자동 선택됩니다.');
    let sent = false;
    const pickIt = async (flap) => {
      if (sent) return;
      sent = true;
      body.querySelectorAll('[data-flap]').forEach((b) => { b.disabled = true; b.classList.toggle('is-on', b.dataset.flap === flap); });
      const res = await this.submitBonus({ flap });
      const idx = Number(res?.pick?.segment ?? 0);
      await wheel.spinToIndex(idx);
      await done(res);
    };
    body.querySelectorAll('[data-flap]').forEach((b) => b.addEventListener('click', () => { sound.click(); pickIt(b.dataset.flap); }));
    this.startBonusTimer(8, () => pickIt(['red', 'blue', 'yellow'][Math.floor(Math.random() * 3)]));
  }
}

const sumOdds = (n) => ({ 4: 63, 17: 63, 5: 32, 16: 32, 6: 19, 15: 19, 7: 13, 14: 13, 8: 9, 13: 9, 9: 8, 12: 8 }[n] || 7);

/* ============================================================
   블랙잭 (수동 HIT / STAND)
   ============================================================ */
/* ============================================================
   블랙잭 — 1~5자리 에볼루션 테이블 (v14)
     승인 시안(evo-bj-v3-betting / evo-bj-v2-play) 1:1
     · 5개 자리(PP · 메인 + · 21+3)에 원하는 만큼 베팅 → DEAL
     · 자리별 2장 → 자리 순서대로 HIT/STAND/DOUBLE/SPLIT → 딜러 17까지
     · 자리별·사이드별 지급을 합산해 라운드 종료 후 순액 1회 반영(바카라와 같은 모델)
   ============================================================ */
const BJ_SEATS = [1, 2, 3, 4, 5];
const BJ_SIDE_LABEL = { perfect_pair: 'PP', twenty_one_three: '21+3' };

class BlackjackTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false, actionLabel: 'DEAL · 게임 시작', hideSide: true,
      pays: [
        ['블랙잭', '3:2'], ['승리', '1:1'], ['푸시', '반환'], ['인슈어런스', '2:1'],
        ['퍼펙트 페어 · 믹스드', '6:1'], ['퍼펙트 페어 · 컬러', '12:1'], ['퍼펙트 페어 · 퍼펙트', '25:1'],
        ['21+3 · 플러시', '5:1'], ['21+3 · 스트레이트', '10:1'], ['21+3 · 쓰리 오브 어 카인드', '30:1'],
        ['21+3 · 스트레이트 플러시', '40:1'], ['21+3 · 수티드 트립스', '100:1'],
      ],
      rules: [
        '원하는 자리를 탭해 1자리만, 또는 최대 5자리까지 동시에 베팅할 수 있습니다.',
        '자리마다 두 장을 받고 1번 자리부터 차례로 HIT / STAND / DOUBLE / SPLIT 를 진행합니다.',
        'A는 1 또는 11, J·Q·K는 10입니다. 8덱으로 진행하고 딜러는 17 이상이면 멈춥니다(S17).',
        '처음 두 장이 A+10(블랙잭)이면 3:2로 지급합니다. 승리 1:1, 비기면 반환됩니다.',
        'DOUBLE DOWN은 각 자리의 첫 두 장에서만, 베팅을 2배로 올리고 한 장만 받습니다. 스플릿한 손패는 더블할 수 없습니다.',
        'SPLIT은 같은 값의 두 장을 자리마다 1회 나눕니다. A 스플릿은 한 장씩 받고 끝납니다.',
        '딜러 업카드가 A면 인슈어런스를 제안합니다. 보험금은 자리별 본 베팅의 절반 합계이고, 딜러 블랙잭이면 2:1로 지급합니다.',
        '퍼펙트 페어: 자리의 첫 두 장이 같은 숫자 — 믹스드 6:1, 컬러 12:1, 퍼펙트 25:1.',
        '21+3: 자리의 두 장 + 딜러 업카드 — 플러시 5:1, 스트레이트 10:1, 트립스 30:1, 스트레이트 플러시 40:1, 수티드 트립스 100:1.',
        '사이드 베팅은 자리별 본 베팅을 넘을 수 없습니다.',
      ],
      tip: '결과·지급·잔액은 모두 서버에서 계산되고, 정산은 라운드가 끝날 때 순액으로 한 번만 반영됩니다.',
    });
    this.slots = new Map();       // seat -> {main, perfect_pair, twenty_one_three}
    this.order = [];              // 칩을 올린 순서(실행 취소용)
    this.lastSlots = null;        // 이전 라운드 베팅(재베팅)
    this.bj = null;               // 서버가 준 진행/정산 핸드
    this.phase = 'bet';
    this.busy = false;
    this.settledInfo = null;
    this.handNo = this.loadHandNo();
  }

  /* ---------------- 상태 ---------------- */
  q(sel) { return this.host?.querySelector(sel) || null; }
  $$(sel) { return this.host ? [...this.host.querySelectorAll(sel)] : []; }

  loadHandNo() {
    try { return Math.max(1, Number(localStorage.getItem('evo.bj.handno') || 1)); } catch { return 1; }
  }
  bumpHandNo() {
    this.handNo = (this.handNo % 99) + 1;
    try { localStorage.setItem('evo.bj.handno', String(this.handNo)); } catch { /* 무시 */ }
  }
  handLabel() { return `#08-${String(this.handNo).padStart(2, '0')}`; }

  slot(seat) {
    if (!this.slots.has(seat)) this.slots.set(seat, { main: 0, perfect_pair: 0, twenty_one_three: 0 });
    return this.slots.get(seat);
  }
  slotTotal(s) { return (s.main || 0) + (s.perfect_pair || 0) + (s.twenty_one_three || 0); }
  totalBet() { let t = 0; for (const s of this.slots.values()) t += this.slotTotal(s); return t; }
  /* 이번 라운드에 이미 걸린 금액 — 서버는 베팅 때 잔고를 차감하지 않고(순액 1회 정산)
     bet_amount 로만 들고 있으므로, 화면의 '보유 잔고'는 잔고 - 이 금액으로 보여 준다. */
  committedBet() {
    if (this.phase === 'bet') return this.totalBet();
    if (this.phase === 'settled') return 0;
    return Number(this.bj?.bet) || this.totalBet();
  }
  availBalance() {
    return Math.max(0, (Number(this.ctx.balance()) || 0) - this.committedBet());
  }
  /* 서버가 돌려준 자리별 베팅(더블·스플릿 반영)을 칩 표시에 그대로 맞춘다.
     더블·스플릿으로 베팅이 2배가 된 자리는 칩을 두 장으로 포개(stack: 2) 보여 준다. */
  syncSlotsFromHand(hand) {
    const seats = Array.isArray(hand?.seats) ? hand.seats : [];
    if (!seats.length) return;
    const next = new Map();
    for (const s of seats) {
      const seatNo = Number(s.seat) || 0;
      if (!seatNo) continue;
      const hands = Array.isArray(s.hands) && s.hands.length ? s.hands : null;
      const main = hands
        ? hands.reduce((n, h) => n + (Number(h.bet) || 0), 0)
        : (Number(s.bet) || 0);
      const side = s.side_bets || {};
      const doubled = Boolean(s.doubled)
        || (hands ? hands.some((h) => Boolean(h.doubled)) : false)
        || (hands ? hands.length > 1 : false);
      next.set(seatNo, {
        main,
        perfect_pair: Number(side.perfect_pair) || 0,
        twenty_one_three: Number(side.twenty_one_three) || 0,
        stack: doubled ? 2 : 1,
      });
    }
    if (next.size) this.slots = next;
    this.doubleSnapshot = null;
  }
  /* 서버 응답 직후 호출 — 자리 칩·총 베팅금·잔고를 한 번에 다시 그린다 */
  applyServerHand(hand) {
    this.syncSlotsFromHand(hand);
    this.paintSeatBets();
    this.paintBar();
  }
  betSeats() {
    return BJ_SEATS.filter((n) => (this.slots.get(n)?.main || 0) > 0)
      .map((n) => {
        const s = this.slots.get(n);
        const side = {};
        if (s.perfect_pair > 0) side.perfect_pair = s.perfect_pair;
        if (s.twenty_one_three > 0) side.twenty_one_three = s.twenty_one_three;
        return { seat: n, bet: s.main, side_bets: side };
      });
  }
  sideTotalOf(s) { return (s.perfect_pair || 0) + (s.twenty_one_three || 0); }
  chipText(v) { return shortChips(v).toLowerCase(); }

  /* ---------------- 셸 ---------------- */
  shellHTML() {
    const room = this.room || {};
    const name = room.name || '스피드 블랙잭';
    const seats = BJ_SEATS.map((n) => `
      <div class="bjv__seat bjv__seat--${n}" data-seatbox="${n}">
        <div class="bjv__handtags" data-handtags="${n}" hidden></div>
        <div class="bjv__seatcards" data-seatcards="${n}"></div>
        <div class="bjv__cluster">
          <button type="button" class="bjv__side" data-chipseat="${n}" data-chipfield="perfect_pair" aria-label="${n}번 자리 퍼펙트 페어 베팅">PP</button>
          <button type="button" class="bjv__main" data-chipseat="${n}" data-chipfield="main" aria-label="${n}번 자리 본 베팅"><span class="bjv__stack" data-mainstack aria-hidden="true"></span><i class="bjv__seatno">${n}</i><span class="bjv__mainamt">+</span></button>
          <button type="button" class="bjv__side" data-chipseat="${n}" data-chipfield="twenty_one_three" aria-label="${n}번 자리 21+3 베팅">21+3</button>
        </div>
        <div class="bjv__score" data-score="${n}" hidden>0</div>
        <div class="bjv__sideres" data-sideres="${n}" hidden></div>
      </div>`).join('');

    return `
      <div class="bjv" data-phase="bet">
        <div class="bjv__stage">
          <div class="bjv__hud">
            <span class="bjv__pill" data-hudpill><i></i><b data-hudlabel>PLACE YOUR BETS</b></span>
            <span class="bjv__no" data-handno>${this.handLabel()}</span>
          </div>
          <div class="bjv__dealer" aria-hidden="true">${dealerPortrait()}</div>
          <div class="bjv__shoe">SHOE · 8D</div>
          <div class="bjv__felt">
            <div class="bjv__ribbon">BLACKJACK PAYS 3 TO 2 · DEALER STANDS ON ALL 17</div>
            <div class="bjv__dealerzone">
              <div class="bjv__dcards" data-dealer-cards></div>
              <span class="bjv__dscore" data-dealer-score hidden>—</span>
            </div>
          </div>
          <div class="bjv__seats">${seats}</div>
        </div>

        <div class="bjv__panel">
          <div class="bjv__banner" data-banner><b>PLACE YOUR BETS</b></div>
          <div class="bjv__hint" data-hint>원하는 자리를 탭해 1~5자리 베팅</div>
          <button type="button" class="bjv__deal" data-deal>DEAL · 게임 시작</button>
          <div class="bjv__actions" data-actions hidden>
            <button type="button" class="bjv__act bjv__act--hit" data-hit><span>+</span><b>HIT</b></button>
            <button type="button" class="bjv__act bjv__act--stand" data-stand><span>-</span><b>STAND</b></button>
            <div class="bjv__subs">
              <button type="button" class="bjv__act bjv__act--sub" data-double>DOUBLE<small>2배 · 1장</small></button>
              <button type="button" class="bjv__act bjv__act--sub" data-split>SPLIT<small>나누기</small></button>
            </div>
          </div>
          <div class="bjv__insbox" data-ins hidden>
            <b>INSURANCE?</b>
            <span data-ins-text>딜러 A 업카드 · 보험금 ₩0 · 2:1</span>
            <div class="bjv__insbtns">
              <button type="button" class="bjv__insyes" data-ins-yes>인슈어런스 받기</button>
              <button type="button" class="bjv__insno" data-ins-no>거절</button>
            </div>
          </div>
          <div class="bjv__summary" data-summary hidden></div>
        </div>

        <div class="bjv__dock" data-dock>
          <section class="gctl" aria-label="베팅 도구">
            <div class="ggrp">
              <a class="cbtn" href="#/lobby" aria-label="로비로">${icons.home}</a>
              <span class="clabel">실행 취소하다</span>
              <button type="button" class="cbtn" data-undo aria-label="직전 칩 취소">${icons.undo}</button>
            </div>
            <div class="gchipwrap">
              <div class="gchipmenu" data-chipmenu hidden role="group" aria-label="칩 선택">${this.chipMenuHTML()}</div>
              <button type="button" class="gstack" data-chipstack aria-haspopup="true" aria-expanded="false" aria-label="칩 선택"><span data-stackface></span></button>
            </div>
            <div class="ggrp ggrp--r">
              <button type="button" class="cbtn cbtn--x2" data-rebet-x2 aria-label="현재 베팅 2배 또는 이전 라운드 동일 베팅"><b data-redouble>×2</b></button>
              <span class="clabel" data-redouble-cap>2배로 하다</span>
              <button type="button" class="cbtn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">${icons.menu}</button>
            </div>
          </section>
          ${this.menuHTML()}
        </div>

        <div class="bjv__bar">
          <div class="gfoot-l">
            <span class="gline"><em data-barlabel>총 베팅금</em><b data-bartotal>₩0</b><small data-barsub></small></span>
            <span class="gline"><em>잔고</em><b data-bal>₩0</b></span>
          </div>
          <div class="gfoot-r">
            <span class="gno" data-roundno># 08-01</span>
            <span class="gtb"><b>${esc(name)}</b><em>₩${fmt(this.min)} - ${fmt(this.max)}</em></span>
          </div>
        </div>
      </div>`;
  }

  /* ---------------- 마운트 ---------------- */
  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bind();
    this.paintChipFace();
    this.paintDock();
    this.paintBar();
    this.resetTable();
    this.layoutSeats();
    requestAnimationFrame(() => this.layoutSeats());
    this._onResize = () => this.layoutSeats();
    window.addEventListener('resize', this._onResize);
    this.restore();
    this.loadServerRebet();
    this.loadPersonalHistory();
  }

  /* 자리 좌표 — 1번(오른쪽 끝) → 5번(왼쪽 끝). 펠트의 둥근 아래 아치를 따라
     칩 클러스터가 테이블 안쪽에만 놓이도록 계산한다(모바일·데스크톱 공통). */
  layoutSeats() {
    const felt = this.q('.bjv__felt');
    const seatsEl = this.q('.bjv__seats');
    if (!felt || !seatsEl) return;
    const fr = felt.getBoundingClientRect();
    const sr = seatsEl.getBoundingClientRect();
    if (!fr.width || !sr.height) return;
    const rx = fr.width / 2;
    const ry = fr.height * 0.30;            /* .bjv__felt 의 아래 모서리 반경(30%) */
    const cx = fr.left + fr.width / 2;
    /* 1번이 오른쪽 끝, 5번이 왼쪽 끝 */
    const fracs = { 1: 0.845, 2: 0.6725, 3: 0.5, 4: 0.3275, 5: 0.155 };
    const RESERVE = 40;                     /* 칩 아래 점수·사이드 결과 배지 자리 */
    for (const n of BJ_SEATS) {
      const el = this.q(`[data-seatbox="${n}"]`);
      if (!el) continue;
      const half = (el.querySelector('.bjv__cluster')?.offsetWidth || 70) / 2;
      const x = sr.left + sr.width * fracs[n];
      const xe = x < cx ? x - half : x + half;   /* 테이블 가운데에서 먼 쪽 가장자리 */
      const dx = Math.min(rx, Math.abs(xe - cx));
      const by = ry * (1 - Math.sqrt(Math.max(0, 1 - (dx / rx) ** 2)));
      el.style.left = `${((x - sr.left) / sr.width) * 100}%`;
      el.style.bottom = `${((by + RESERVE) / sr.height) * 100}%`;
      el.style.transform = 'translateX(-50%)';
    }
  }

  bind() {
    /* 자리 탭 — 본 베팅 / 사이드 */
    this.$$('[data-chipseat]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.placeChip(Number(b.dataset.chipseat), b.dataset.chipfield);
    }));

    this.q('[data-deal]')?.addEventListener('click', () => this.onDeal());
    this.q('[data-hit]')?.addEventListener('click', () => this.hit());
    this.q('[data-stand]')?.addEventListener('click', () => this.stand());
    this.q('[data-double]')?.addEventListener('click', () => this.double());
    this.q('[data-split]')?.addEventListener('click', () => this.split());
    this.q('[data-ins-yes]')?.addEventListener('click', () => this.insurance(true));
    this.q('[data-ins-no]')?.addEventListener('click', () => this.insurance(false));

    /* 하단 독 — 바카라와 같은 공용 컨트롤(칩 스택·≡ 메뉴·실행 취소) */
    this.bindControls();
    this.q('[data-undo]')?.addEventListener('click', () => this.undoBet());
    this.q('[data-rebet-x2]')?.addEventListener('click', () => this.rebetOrDouble());
    /* 칩 선택 — 공용 칩 메뉴 */
    this.$$('[data-chip]').forEach((b) => b.addEventListener('click', () => {
      this.chip = Number(b.dataset.chip);
      this.$$('[data-chip]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      this.paintChipFace();
      sound.click();
    }));

    this.paintChipMenu();
  }

  /* 공용 ≡ 메뉴의 재베팅·초기화를 블랙잭 자리 베팅에 연결
     — 라운드가 끝난 결과 화면에서도 '이전'을 바로 누를 수 있게, 먼저 베팅 대기로 되돌린다. */
  rebetOrDouble() {
    if (this.phase === 'settled') this.resetTable();     /* 결과 화면 → 베팅 대기(자리 칩은 지난 라운드 것) */
    if (this.phase !== 'bet') { toast('베팅 시간에만 사용할 수 있습니다.', { type: 'info', timeout: 1600 }); return; }
    if (this.totalBet() > 0) this.doubleAll();
    else this.rebet(true);
  }

  clearBets(notify = false) { this.clearSlots(notify); }

  /* ---------------- 칩 · 베팅 ---------------- */
  paintChipMenu() {
    const avail = Math.max(0, this.ctx.balance() - this.totalBet());
    this.$$('[data-chip]').forEach((b) => {
      const c = Number(b.dataset.chip);
      const ok = this.phase === 'bet' && c <= avail;
      b.disabled = !ok;
      b.setAttribute('aria-disabled', String(!ok));
      b.classList.toggle('is-off', !ok);
    });
    if (this.phase === 'bet' && !this.chips.includes(this.chip)) {
      const best = this.chips.filter((c) => c <= avail).pop();
      if (best) { this.chip = best; this.paintChipFace(); }
    }
    this.$$('[data-chip]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.chip) === this.chip)));
  }

  paintChipFace() {
    const face = this.q('[data-stackface]');
    if (!face) return;
    const list = this.chips;
    const idx = Math.max(0, list.indexOf(this.chip));
    const behind = [list[idx + 1] ?? list[idx - 1] ?? this.chip, list[idx + 2] ?? list[idx - 2] ?? this.chip];
    const chip = (v, cls, lab) => `<span class="cchip cchip--${chipKey(v)} ${cls}"><b>${lab}</b></span>`;
    face.innerHTML = chip(behind[0], 'cchip--sh1', this.chipText(behind[0]))
      + chip(behind[1], 'cchip--sh2', this.chipText(behind[1]))
      + chip(this.chip, '', this.chipText(this.chip));
  }

  paintDock() {
    const betting = this.phase === 'bet';
    ['[data-undo]', '[data-chipstack]'].forEach((sel) => {
      const el = this.q(sel);
      if (el) el.disabled = !betting;
    });
    this.paintRedouble();
    this.q('[data-dock]')?.classList.toggle('is-locked', !betting && this.phase !== 'settled');
  }

  /* 하단 ×2/이전 버튼 — 베팅이 있으면 '×2', 없으면 '이전'(직전 라운드 베팅 복원).
     라운드 종료(결과) 화면에서도 '이전'은 살아 있어 바로 다음 판 베팅을 걸 수 있다.
     (기존에는 공용 paintRedouble 이 lastBets 를 보는데 블랙잭은 lastSlots 를 써서
      라운드가 끝나면 버튼이 비활성으로 덮여 눌리지 않았다) */
  paintRedouble() {
    const btn = this.q('[data-rebet-x2]');
    const lbl = this.q('[data-redouble]');
    const cap = this.q('[data-redouble-cap]');
    const canRebet = Array.isArray(this.lastSlots) && this.lastSlots.length > 0;
    /* 결과 화면의 자리 칩은 방금 끝난 라운드의 베팅이라 '새 베팅'으로 세지 않는다 → '이전' */
    const doubling = this.phase !== 'settled' && this.totalBet() > 0;
    if (lbl) lbl.textContent = doubling ? '×2' : '이전';
    if (cap) cap.textContent = doubling ? '2배로 하다' : '이전 베팅';
    if (!btn) return;
    const live = this.phase === 'bet' || this.phase === 'settled';
    btn.classList.toggle('is-rebet', !doubling);
    btn.disabled = !live || (!doubling && !canRebet);
    btn.setAttribute('aria-disabled', String(btn.disabled));
    btn.setAttribute('aria-label', doubling ? '현재 자리 베팅을 두 배로'
      : canRebet ? '직전 라운드와 같은 자리 베팅 불러오기' : '불러올 이전 라운드 베팅이 없습니다');
    btn.title = doubling ? '현재 자리 베팅 2배'
      : canRebet ? '직전 라운드와 같은 자리 베팅' : '이전 라운드 베팅 없음';
  }

  placeChip(seat, field) {
    if (this.phase !== 'bet') {
      toast(this.phase === 'playing' || this.phase === 'insurance'
        ? '게임이 진행 중입니다. 이번 핸드를 끝낸 뒤 베팅해 주세요.' : '결과를 확인한 뒤 다음 핸드에서 베팅해 주세요.', { type: 'info', timeout: 1800 });
      return;
    }
    const s = this.slot(seat);
    const total = this.totalBet();
    const chip = this.chip;
    if (total + chip > this.max) { toast(`최대 베팅 ${fmt(this.max)} 칩을 넘을 수 없습니다.`, { type: 'err' }); return; }
    if (total + chip > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    if (field !== 'main') {
      if (s.main <= 0) { toast('먼저 본 베팅(+)에 칩을 올려 주세요. 사이드 베팅은 본 베팅이 있어야 합니다.', { type: 'info', timeout: 2200 }); return; }
      if (this.sideTotalOf(s) + chip > s.main) {
        toast(`${seat}번 자리 사이드 베팅은 본 베팅(${fmt(s.main)})까지입니다.`, { type: 'err', timeout: 2200 });
        return;
      }
    }
    s[field] += chip;
    this.order.push({ seat, field, amount: chip });
    this.doubleSnapshot = null;
    this.paintSeatBets();
    this.paintBar();
    this.paintChipFace();
    this.paintChipMenu();
    sound.chip();
  }

  undoBet() {
    if (this.phase !== 'bet') return;
    if (this.doubleSnapshot) {
      this.slots = new Map(this.doubleSnapshot.map(([seat, s]) => [seat, { ...s }]));
      this.doubleSnapshot = null;
      this.order = this._orderBeforeDouble || [];
      this._orderBeforeDouble = null;
      this.paintSeatBets();
      this.paintBar();
      this.paintChipFace();
      this.paintChipMenu();
      sound.chipBack();
      toast('2배 베팅을 취소하고 직전 베팅으로 되돌렸습니다.', { type: 'ok', timeout: 1600 });
      return;
    }
    const last = this.order.pop();
    if (!last) { toast('되돌릴 칩이 없습니다.', { type: 'info', timeout: 1400 }); return; }
    const s = this.slot(last.seat);
    s[last.field] = Math.max(0, s[last.field] - last.amount);
    if (this.slotTotal(s) === 0) this.slots.delete(last.seat);
    this.paintSeatBets();
    this.paintBar();
    this.paintChipFace();
    this.paintChipMenu();
    sound.chipBack();
  }

  doubleAll() {
    if (this.phase !== 'bet') { toast('베팅 시간에만 사용할 수 있습니다.', { type: 'info', timeout: 1600 }); return; }
    const total = this.totalBet();
    if (!total) { toast('먼저 자리를 탭해 칩을 올려 주세요.', { type: 'info', timeout: 1600 }); return; }
    const need = total * 2;
    if (need > this.max) { toast(`두 배로 늘리면 ${fmt(need)} 로 최대 베팅 ${fmt(this.max)} 칩을 넘습니다.`, { type: 'err' }); return; }
    if (need > this.ctx.balance()) { toast(`보유 칩이 부족해 두 배로 늘릴 수 없습니다. 필요 ${fmt(need)} · 보유 ${fmt(this.ctx.balance())}`, { type: 'err' }); return; }
    this.doubleSnapshot = [...this.slots.entries()].map(([seat, s]) => [seat, { ...s }]);
    this._orderBeforeDouble = [...this.order];
    for (const [seat, s] of this.slots) {
      for (const f of ['main', 'perfect_pair', 'twenty_one_three']) {
        if (s[f] > 0) { this.order.push({ seat, field: f, amount: s[f] }); s[f] *= 2; }
      }
    }
    this.paintSeatBets();
    this.paintBar();
    this.paintChipFace();
    this.paintChipMenu();
    sound.chip();
    toast(`베팅을 두 배(${fmt(need)})로 늘렸습니다.`, { type: 'ok', timeout: 1500 });
  }

  /* 마지막 라운드 베팅(자리별) 복원 — 서버 저장값 사용 */
  async loadServerRebet() {
    const user = this.ctx?.user?.() || null;
    if (!user?.id) return;
    try {
      const out = await api.rebet('blackjack');
      if (this.destroyed || !out?.has) return;
      const slots = (out.kind === 'seats' ? out.bets : []).map((s) => ({
        seat: Number(s.seat) || 1,
        main: Number(s.bet ?? s.main) || 0,
        perfect_pair: Number(s.side_bets?.perfect_pair ?? s.perfect_pair) || 0,
        twenty_one_three: Number(s.side_bets?.twenty_one_three ?? s.twenty_one_three) || 0,
      })).filter((s) => s.main > 0);
      if (!slots.length) return;
      this.lastSlots = slots;
      this.rebetLoaded = true;
      this.paintDock();
    } catch { /* 복원 실패는 무시 */ }
  }

  rebet(notify = false) {
    if (this.phase !== 'bet') { toast('베팅 시간에만 이전 베팅을 불러올 수 있습니다.', { type: 'info', timeout: 1600 }); return; }
    if (this.totalBet() > 0) { toast('이미 베팅이 있습니다. 초기화한 뒤 이전 베팅을 불러오세요.', { type: 'info', timeout: 1800 }); return; }
    const list = this.lastSlots;
    if (!list || !list.length) { toast('불러올 직전 라운드 베팅이 없습니다.', { type: 'info', timeout: 1600 }); this.paintDock(); return; }
    const total = list.reduce((n, x) => n + this.slotTotal(x), 0);
    if (total < this.min) { toast(`직전 베팅(${fmt(total)})이 최소 ${fmt(this.min)} 칩보다 작습니다. 직접 베팅해 주세요.`, { type: 'err' }); return; }
    if (total > this.max) { toast(`직전 베팅(${fmt(total)})이 최대 ${fmt(this.max)} 칩을 넘습니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast(`보유 칩이 부족합니다. 필요 ${fmt(total)} · 보유 ${fmt(this.ctx.balance())}`, { type: 'err' }); return; }
    this.slots = new Map(list.map((x) => [x.seat, {
      main: Number(x.main) || 0,
      perfect_pair: Number(x.perfect_pair) || 0,
      twenty_one_three: Number(x.twenty_one_three) || 0,
      stack: 1,
    }]));
    this.order = [];
    this._stackPop = 0;
    this.paintSeatBets();
    this.paintBar();
    this.paintChipFace();
    this.paintChipMenu();
    sound.chip();
    if (notify) toast(`이전 라운드 베팅 ${fmt(total)} 칩을 불러왔습니다.`, { type: 'ok', timeout: 1800 });
  }

  clearSlots(notify = false) {
    if (this.phase !== 'bet') return;
    this.slots = new Map();
    this.doubleSnapshot = null;
    this.order = [];
    this.paintSeatBets();
    this.paintBar();
    this.paintChipFace();
    this.paintChipMenu();
    if (notify) { toast('베팅을 초기화했습니다.', { type: 'ok', timeout: 1400 }); sound.chipBack(); }
  }

  /* 자리 클러스터 · 사이드 금액 표시 */
  paintSeatBets() {
    for (const n of BJ_SEATS) {
      const box = this.q(`[data-seatbox="${n}"]`);
      if (!box) continue;
      const s = this.slots.get(n) || { main: 0, perfect_pair: 0, twenty_one_three: 0 };
      const main = box.querySelector('[data-chipfield="main"]');
      const pp = box.querySelector('[data-chipfield="perfect_pair"]');
      const t21 = box.querySelector('[data-chipfield="twenty_one_three"]');
      main.classList.toggle('has-bet', s.main > 0);
      main.querySelector('.bjv__mainamt').textContent = s.main > 0 ? this.chipText(s.main) : '+';
      this.paintChipStack(n, main, s);
      [[pp, s.perfect_pair, 'PP'], [t21, s.twenty_one_three, '21+3']].forEach(([el, amt, label]) => {
        el.classList.toggle('has-bet', amt > 0);
        el.textContent = amt > 0 ? this.chipText(amt) : label;
        if (amt > 0) el.setAttribute('data-amt', ''); else el.removeAttribute('data-amt');
      });
      box.classList.toggle('is-idle', !s.main && this.phase === 'bet');
    }
  }

  /* 자리 칩 스택 — 더블·스플릿으로 베팅이 2배가 되면 같은 금액 칩을 위로 한 장 더 포갠다.
     칩 자체(빨간 원)가 1단, 위에 얹히는 칩이 2단이고, 버튼 가운데에는 합계 금액이 남는다. */
  paintChipStack(n, main, s) {
    const stack = main?.querySelector('[data-mainstack]');
    if (!stack) return;
    const layers = s.main > 0 ? Math.max(1, Math.min(2, Number(s.stack) || 1)) : 0;
    if (stack.dataset.layers === String(layers)) return;
    stack.dataset.layers = String(layers);
    if (layers < 2) {
      stack.innerHTML = '';
      main.classList.remove('is-doubling');
      return;
    }
    const unit = Math.round(s.main / layers);
    const drop = this._stackPop === n;      /* 방금 더블로 올라온 칩만 떨어지는 모션 */
    stack.innerHTML = `<span class="bjv__stackchip${drop ? ' is-drop' : ''}"><b>${this.chipText(unit)}</b></span>`;
    if (drop) {
      this._stackPop = 0;
      main.classList.add('is-doubling');
      setTimeout(() => { if (main.isConnected) main.classList.remove('is-doubling'); }, 900);
    }
  }

  /* ---------------- 하단 바 · 배너 ---------------- */
  paintBar() {
    const label = this.q('[data-barlabel]');
    const val = this.q('[data-bartotal]');
    const sub = this.q('[data-barsub]');
    const bal = this.q('[data-bal]');
    if (bal) {
      const avail = this.availBalance();
      bal.textContent = `₩${fmt(avail)}`;
      bal.setAttribute('title', this.committedBet() > 0
        ? `베팅·보험으로 걸린 ₩${fmt(this.committedBet())}을 뺀 사용 가능 잔고` : '보유 잔고');
    }
    const pill = this.q('[data-balance-pill]');
    if (pill) pill.textContent = fmt(this.availBalance());
    if (!label || !val) return;
    val.className = '';
    const settled = this.phase === 'settled' && this.settledInfo;
    if (settled) {
      const n = Number(this.settledInfo.net) || 0;
      label.textContent = '당첨금';
      val.textContent = `${n > 0 ? '+' : n < 0 ? '-' : ''}₩${fmt(Math.abs(n))}`;
      val.className = n > 0 ? 'is-win' : n < 0 ? 'is-lose' : 'is-push';
      if (sub) sub.textContent = `지급 ₩${fmt(this.settledInfo.payout)} · 베팅 ₩${fmt(this.settledInfo.bet)}`;
    } else if (this.phase === 'bet') {
      const t = this.totalBet();
      label.textContent = '총 베팅금';
      val.textContent = `₩${fmt(t)}`;
      if (sub) sub.textContent = t > 0 ? `${this.betSeats().length}자리` : '';
    } else {
      label.textContent = '총 베팅금';
      val.textContent = `₩${fmt(Number(this.bj?.bet) || this.totalBet())}`;
      if (sub) sub.textContent = `${(this.bj?.seats || []).length}자리 · 진행 중`;
    }
    const rn = this.q('[data-roundno]');
    if (rn) rn.textContent = this.handLabel();
    const hn = this.q('[data-handno]');
    if (hn) hn.textContent = this.handLabel();
    this.paintRedouble();
  }

  setBanner(text, tone = '') {
    const el = this.q('[data-banner]');
    if (!el) return;
    el.className = `bjv__banner${tone ? ` ${tone}` : ''}`;
    el.innerHTML = text;
    const hud = this.q('[data-hudlabel]');
    if (hud) {
      hud.textContent = this.phase === 'bet' ? 'PLACE YOUR BETS'
        : this.phase === 'settled' ? 'ROUND COMPLETE' : 'BLACKJACK · IN PLAY';
    }
  }

  /* ---------------- 화면 상태 ---------------- */
  resetTable() {
    this.bj = null;
    this.busy = false;
    this.phase = 'bet';
    this.settledInfo = null;
    this.host.querySelector('.bjv')?.setAttribute('data-phase', 'bet');
    this.$$('[data-seatcards]').forEach((b) => { b.innerHTML = ''; });
    this.$$('[data-seatbox]').forEach((b) => b.classList.remove('has-cards', 'is-dim', 'is-active'));
    this.$$('[data-score]').forEach((b) => { b.hidden = true; b.className = 'bjv__score'; });
    this.$$('[data-sideres]').forEach((b) => { b.hidden = true; b.innerHTML = ''; });
    this.$$('[data-handtags]').forEach((b) => { b.hidden = true; b.innerHTML = ''; });
    const dc = this.q('[data-dealer-cards]');
    if (dc) dc.innerHTML = '';
    const ds = this.q('[data-dealer-score]');
    if (ds) ds.hidden = true;
    const hint = this.q('[data-hint]');
    if (hint) hint.hidden = false;
    this.slots = new Map();
    this.order = [];
    this.doubleSnapshot = null;
    this._dblPrev = null;
    this._stackPop = 0;
    this.setPhase('bet');
    this.paintSeatBets();
    this.paintDock();
    this.setBanner('<b>PLACE YOUR BETS</b>');
    this.paintBar();
    this.paintChipFace();
    this.paintChipMenu();
  }

  setPhase(p) {
    this.phase = p;
    this.host.querySelector('.bjv')?.setAttribute('data-phase', p);
    const deal = this.q('[data-deal]');
    const actions = this.q('[data-actions]');
    const hint = this.q('[data-hint]');
    const summary = this.q('[data-summary]');
    if (deal) {
      deal.hidden = !(p === 'bet' || p === 'settled');
      deal.classList.toggle('is-next', p === 'settled');
      deal.textContent = p === 'settled' ? '다음 핸드' : 'DEAL · 게임 시작';
      deal.disabled = p === 'bet' ? false : false;
    }
    if (actions) actions.hidden = p !== 'playing';
    if (hint) hint.hidden = p !== 'bet';
    if (summary) summary.hidden = p !== 'settled';
    const ins = this.q('[data-ins]');
    if (ins) ins.hidden = p !== 'insurance';
    this.paintDock();
    this.paintSeatBets();
    this.paintBar();
  }

  /* ---------------- 카드 그리기 ---------------- */
  suitOf(suits, i, side, card = 0) {
    const s = Array.isArray(suits) ? suits[i] : undefined;
    return SUIT_OF[s] ?? this.suitFor(side, i, card);
  }

  paintDealer(hand, { shown = null } = {}) {
    const box = this.q('[data-dealer-cards]');
    const score = this.q('[data-dealer-score]');
    if (!box) return;
    const cards = hand?.dealer_cards || [];
    const suits = hand?.dealer_suits || [];
    const total = cards.length;
    const vis = shown === null ? total : Math.max(0, Math.min(total, shown));
    const holeDown = shown === null ? !!hand?.dealer_hidden : vis < total;
    box.innerHTML = '';
    for (let i = 0; i < vis; i += 1) {
      box.insertAdjacentHTML('beforeend', cardHTML(cards[i], this.suitOf(suits, i, 'dealer', cards[i]), { open: true, delay: 0, cls: 'is-dealt' }));
    }
    if (holeDown) {
      box.insertAdjacentHTML('beforeend', cardHTML(10, 's', { open: false, delay: 0, cls: 'is-dealt' }));
    }
    if (!cards.length) { if (score) score.hidden = true; return; }
    if (score) {
      score.hidden = false;
      /* 공개된 카드만으로 계산 — 홀카드가 뒷면이면 업카드 합 + '+' */
      const shownCards = cards.slice(0, Math.max(1, vis));
      score.textContent = `${bjTotal(shownCards)}${holeDown ? '+' : ''}`;
    }
  }

  /* 딜러 점수 배지 — 카드가 한 장 공개될 때마다 바로 갱신 */
  paintDealerScore(cards) {
    const score = this.q('[data-dealer-score]');
    if (!score) return;
    score.hidden = false;
    score.textContent = String(bjTotal(cards));
    score.classList.add('is-live');
    score.animate?.([{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }

  async revealDealer(hand) {
    const box = this.q('[data-dealer-cards]');
    if (!box) return;
    const cards = hand.dealer_cards || [];
    const suits = hand.dealer_suits || [];
    const hole = box.children[1];
    if (hole && cards[1] !== undefined) {
      const tmp = document.createElement('div');
      tmp.innerHTML = cardHTML(cards[1], this.suitOf(suits, 1, 'dealer', cards[1]), { open: false, cls: 'is-dealt' });
      const fresh = tmp.firstElementChild;
      hole.replaceWith(fresh);
      await this.wait(160);
      sound.card();
      fresh.classList.add('c3d--open');
      this.paintDealerScore(cards.slice(0, 2));
      await this.wait(520);
    }
    for (let i = 2; i < cards.length; i += 1) {
      box.insertAdjacentHTML('beforeend', cardHTML(cards[i], this.suitOf(suits, i, 'dealer', cards[i]), { open: false, delay: 0, cls: 'is-dealt' }));
      await this.wait(200);
      sound.card();
      box.lastElementChild?.classList.add('c3d--open');
      this.paintDealerScore(cards.slice(0, i + 1));
      await this.wait(420);
    }
    this.paintDealerScore(cards);
  }

  /* ---------------- 게임 시작 — 한 장씩 순차 딜 ----------------
     1) 참여 자리 1번(오른쪽)부터 첫 카드 1장씩
     2) 딜러 업카드
     3) 참여 자리 1번부터 두 번째 카드 1장씩
     4) 딜러 홀카드(뒷면)
     각 카드는 뒷면으로 놓인 뒤 뒤집히고, 점수도 카드마다 즉시 갱신된다. */
  async dealAnimation(hand) {
    const seats = (hand?.seats || []).slice().sort((a, b) => Number(a.seat) - Number(b.seat));
    const dbox = this.q('[data-dealer-cards]');
    const dscore = this.q('[data-dealer-score]');
    this.$$('[data-seatcards]').forEach((b) => { b.innerHTML = ''; });
    this.$$('[data-seatbox]').forEach((b) => b.classList.remove('has-cards', 'is-active'));
    if (dbox) dbox.innerHTML = '';
    if (dscore) dscore.hidden = true;

    const cardIn = async (box, card, suit, { open = true, after = null } = {}) => {
      box.insertAdjacentHTML('beforeend', cardHTML(card, suit, { open: false, cls: 'is-dealt' }));
      const el = box.lastElementChild;
      after?.();
      await this.wait(70);
      sound.card();
      if (open) el?.classList.add('c3d--open');
      await this.wait(200);
    };

    /* 1) 자리별 첫 카드 — 1번 자리(오른쪽)부터 */
    for (const s of seats) {
      const seatNo = Number(s.seat);
      const box = this.q(`[data-seatbox="${seatNo}"]`)?.querySelector('[data-seatcards]');
      if (!box) continue;
      this.q(`[data-seatbox="${seatNo}"]`)?.classList.add('has-cards', 'is-dealing');
      const h = this.seatHand(s);
      await cardIn(box, h.cards[0], this.suitOf(h.suits, 0, 'player', h.cards[0]));
    }

    /* 2) 딜러 업카드 */
    if (dbox && hand.dealer_cards?.length) {
      await this.wait(90);
      await cardIn(dbox, hand.dealer_cards[0], this.suitOf(hand.dealer_suits, 0, 'dealer', hand.dealer_cards[0]));
      this.paintDealerScore([hand.dealer_cards[0]]);
    }

    /* 3) 자리별 두 번째 카드 */
    for (const s of seats) {
      const seatNo = Number(s.seat);
      const box = this.q(`[data-seatbox="${seatNo}"]`)?.querySelector('[data-seatcards]');
      const h = this.seatHand(s);
      if (!box || !h?.cards?.[1]) continue;
      await cardIn(box, h.cards[1], this.suitOf(h.suits, 1, 'player', h.cards[1]));
    }

    /* 4) 딜러 홀카드 — 뒷면 (정산이 끝난 핸드도 홀카드는 여기서 뒷면으로 놓고 공개 연출로 넘긴다) */
    if (dbox && (hand.dealer_hidden || (hand.dealer_cards || []).length > 1)) {
      await this.wait(80);
      /* 홀카드가 뒷면으로 놓이는 순간부터 업카드 합 + '+' 로 표시 */
      const sc = this.q('[data-dealer-score]');
      const plus = () => {
        if (!sc || !hand.dealer_cards?.length) return;
        sc.hidden = false;
        sc.textContent = `${bjTotal([hand.dealer_cards[0]])}+`;
      };
      await cardIn(dbox, 10, 's', { open: false, after: plus });
    }
    this.$$('[data-seatbox]').forEach((b) => b.classList.remove('is-dealing'));
  }

  seatHand(seat) {
    if (!seat) return null;
    if (Array.isArray(seat.hands) && seat.hands.length) {
      const hi = Math.max(0, Math.min(seat.hands.length - 1, Number(seat.active_hand) || 0));
      return seat.hands[hi];
    }
    return { cards: seat.cards || [], suits: seat.suits || [], total: seat.total };
  }

  paintSeat(seatNo, seat, { activeSeat = -1, revealed = false, animate = false } = {}) {
    const box = this.q(`[data-seatbox="${seatNo}"]`);
    if (!box) return;
    const cardsBox = box.querySelector('[data-seatcards]');
    const score = box.querySelector('[data-score]');
    const tags = box.querySelector('[data-handtags]');
    const sideres = box.querySelector('[data-sideres]');

    if (!seat) {
      cardsBox.innerHTML = '';
      box.classList.remove('has-cards', 'is-active');
      box.classList.add('is-dim', 'is-locked');
      if (score) score.hidden = true;
      if (tags) { tags.hidden = true; tags.innerHTML = ''; }
      if (sideres) { sideres.hidden = true; sideres.innerHTML = ''; }
      return;
    }

    box.classList.remove('is-dim', 'is-idle', 'is-locked');
    const isActive = seatNo === activeSeat && !revealed;
    box.classList.toggle('is-active', isActive);
    const hand = this.seatHand(seat);
    const cards = hand?.cards || [];
    cardsBox.innerHTML = '';
    cards.forEach((c, i) => {
      const anim = animate === 'all' || (animate === 'last' && i === cards.length - 1);
      cardsBox.insertAdjacentHTML('beforeend', cardHTML(c, this.suitOf(hand.suits, i, 'player', c), { open: true, delay: anim ? 0 : 0, cls: anim ? 'is-dealt' : '' }));
    });
    box.classList.toggle('has-cards', cards.length > 0);

    /* 스플릿 손패 태그 */
    if (Array.isArray(seat.hands) && seat.hands.length > 1 && tags) {
      tags.hidden = false;
      tags.innerHTML = seat.hands.map((h, i) => `<span class="bjv__htag${i === (Number(seat.active_hand) || 0) && !revealed ? ' is-on' : ''}${h.done ? ' is-done' : ''}">H${i + 1}${Number.isFinite(Number(h.total)) ? ` ${h.total}` : ''}</span>`).join('');
    } else if (tags) { tags.hidden = true; tags.innerHTML = ''; }

    if (score) {
      if (!cards.length) { score.hidden = true; }
      else {
        score.hidden = false;
        const total = Number.isFinite(Number(hand.total)) ? Number(hand.total) : bjTotal(cards);
        score.textContent = String(total);
        score.className = 'bjv__score';
        if (isActive) score.classList.add('is-active');
        if (revealed && seat.outcome) {
          if (seat.outcome === 'bust') score.classList.add('is-bust');
          else if (seat.outcome === 'win' || seat.outcome === 'dealer_bust' || seat.outcome === 'blackjack') score.classList.add('is-win');
          else if (seat.outcome === 'push') score.classList.add('is-push');
        }
      }
    }

    /* 사이드 결과 — 자리별 고정 슬롯에 한 줄씩(겹침 없음) */
    if (sideres) {
      const side = seat.side_result || {};
      const rows = [];
      for (const key of ['perfect_pair', 'twenty_one_three']) {
        const v = side[key];
        if (!v || !Number(v.bet)) continue;
        const hit = Number(v.payout) > 0;
        rows.push(`<span class="bjv__sr${hit ? ' is-win' : ''}">${BJ_SIDE_LABEL[key]} <b>${hit ? `+${fmt(v.payout - v.bet)}` : '꽝'}</b></span>`);
      }
      if (revealed && rows.length) { sideres.hidden = false; sideres.innerHTML = rows.join(''); }
      else { sideres.hidden = true; sideres.innerHTML = ''; }
    }
  }

  paintSeats(hand, { revealed = false, animate = false } = {}) {
    const seats = hand?.seats || [];
    const activeNo = seats[hand?.active_seat ?? 0]?.seat;
    const byNo = new Map(seats.map((s) => [Number(s.seat), s]));
    for (const n of BJ_SEATS) {
      const seat = byNo.get(n);
      this.paintSeat(n, seat, { activeSeat: activeNo, revealed, animate });
    }
  }

  /* ---------------- 라운드 시작 ---------------- */
  onDeal() {
    if (this.phase === 'settled') { this.resetTable(); return; }
    if (this.phase !== 'bet') return;
    this.startRound();
  }

  async startRound() {
    const seats = this.betSeats();
    if (!seats.length) { toast('베팅할 자리를 탭해 칩을 올려 주세요.', { type: 'err' }); return; }
    if (seats.length > 5) { toast('최대 5자리까지 베팅할 수 있습니다.', { type: 'err' }); return; }
    const total = this.totalBet();
    if (total < this.min) { toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' }); return; }
    if (total > this.max) { toast(`최대 베팅 ${fmt(this.max)} 칩을 넘을 수 없습니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }

    this.lastSlots = [...this.slots.entries()].map(([seat, s]) => ({ seat, ...s }));
    this.order = [];
    this.busy = true;
    this.setPhase('dealing');
    this.setBanner('<b>DEALING…</b>');
    const key = randKey('evo-blackjack');
    try {
      const res = await api.bjStartSeats(seats, key);
      this.bj = res.hand;
      this.bumpHandNo();
      await this.dealAnimation(res.hand);
      if (res.status === 'settled') {
        await this.revealDealer(res.hand);
        this.paintSeats(res.hand, { revealed: true });
        await this.finish(res, { dealerRevealed: true });
        return;
      }
      this.paintDealer(res.hand);
      this.paintSeats(res.hand);
      if (res.status === 'insurance') {
        this.setPhase('insurance');
        this.showInsurance(res.insurance);
        this.setBanner(`<b>INSURANCE?</b> 딜러 A 업카드`);
        this.busy = false;
        this.paintBar();
        return;
      }
      this.busy = false;
      this.beginPlay(res.hand);
    } catch (err) {
      this.busy = false;
      if (err.isAuth) return this.ctx.onAuthError();
      this.setPhase('bet');
      this.setBanner('<b>PLACE YOUR BETS</b>');
      toast(err.message, { type: 'err', title: '게임을 시작하지 못했습니다' });
    }
  }

  beginPlay(hand) {
    this.phase = 'playing';
    this.setPhase('playing');
    this.paintSeats(hand);
    const seatNo = hand.seats?.[hand.active_seat ?? 0]?.seat;
    this.setBanner(`<b>MAKE YOUR DECISION</b> · ${seatNo}번 자리`);
    this.paintDecisions();
  }

  paintDecisions() {
    const hand = this.bj;
    const can = (fn) => fn && !this.busy;
    const active = hand?.seats?.[hand.active_seat ?? 0];
    const h = this.seatHand(active);
    const cards = h?.cards || [];
    const two = cards.length === 2;
    const pair = two && Math.min(Number(cards[0]), 10) === Math.min(Number(cards[1]), 10);
    const avail = this.ctx.balance() - (Number(hand?.bet) || 0);
    const bet = Number(active?.bet) || 0;
    const dbl = this.q('[data-double]');
    const spl = this.q('[data-split]');
    const canDouble = two && !(Array.isArray(active?.hands) && active.hands.length) && avail >= bet;
    const canSplit = pair && !(Array.isArray(active?.hands) && active.hands.length) && avail >= bet;
    if (dbl) dbl.disabled = !can(this.phase === 'playing' && canDouble);
    if (spl) spl.disabled = !can(this.phase === 'playing' && canSplit);
    const hit = this.q('[data-hit]');
    const stand = this.q('[data-stand]');
    if (hit) hit.disabled = this.phase !== 'playing' || this.busy;
    if (stand) stand.disabled = this.phase !== 'playing' || this.busy;
  }

  showInsurance(ins) {
    const amt = Number(ins?.amount) || 0;
    const el = this.q('[data-ins-text]');
    if (el) el.textContent = `딜러 A 업카드 · 보험금 ₩${fmt(amt)} · 2:1 (딜러 블랙잭 시 ₩${fmt(amt * 3)})`;
    const yes = this.q('[data-ins-yes]');
    const no = this.q('[data-ins-no]');
    /* 보험을 한 번 처리한 뒤에도 다음 라운드의 보험 제안에 다시 답할 수 있어야 한다
       (두 버튼을 처리 중 비활성으로 잠갔다가 여기서 풀어 준다) */
    if (no) no.disabled = false;
    if (yes) yes.disabled = this.ctx.balance() - (Number(this.bj?.bet) || 0) < amt;
  }

  async insurance(accept) {
    if (!this.bj || this.bj.status !== 'insurance' || this.busy) return;
    this.busy = true;
    ['[data-ins-yes]', '[data-ins-no]'].forEach((s) => { const b = this.q(s); if (b) b.disabled = true; });
    try {
      const res = await api.bjInsurance(this.bj.id, accept);
      this.bj = res.hand;
      /* 보험 접수 → 총 베팅금·잔고를 즉시 반영 (정산이 바로 와도 공개 연출 동안 보인다) */
      this.applyServerHand(res.hand);
      if (res.status === 'settled') {
        this.paintSeats(res.hand, { animate: 'all' });
        await this.revealDealer(res.hand);
        await this.finish(res, { dealerRevealed: true });
        return;
      }
      this.busy = false;
      this.beginPlay(res.hand);
      const ins = res.insurance || res.hand?.insurance_result || {};
      if (accept) toast(`인슈어런스 접수 — 보험금 ₩${fmt(ins.bet || 0)}. 딜러 블랙잭이 아니면 보험금은 잃습니다.`, { type: 'info', timeout: 2600 });
    } catch (err) {
      this.busy = false;
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.showInsurance({ amount: this.bj?.insurance_amount || 0 });
    }
  }

  /* ---------------- 플레이 액션 ---------------- */
  async act(kind) {
    if (!this.bj || this.phase !== 'playing' || this.busy) return;
    /* 더블 — 서버 응답을 기다리지 않고, 누른 즉시 칩 한 장을 더 쌓고 총 베팅금·잔고를 2배로 보여 준다.
       (단일 자리 더블은 응답이 곧바로 정산이라, 이 선반영이 없으면 2배가 화면에 보일 구간이 없다) */
    if (kind === 'double') this.previewDouble();
    this.busy = true;
    this.paintDecisions();
    this.setBanner(`<b>${kind.toUpperCase()}</b>…`);
    try {
      const fn = { hit: api.bjHit, stand: api.bjStand, double: api.bjDouble, split: api.bjSplit }[kind];
      const res = await fn(this.bj.id);
      this.bj = res.hand;
      /* 더블·스플릿 — 서버가 돌려준 자리 베팅을 칩·총 베팅금·잔고에 바로 반영한다.
         (단일 자리 더블은 응답이 곧바로 정산이라, 이 반영이 없으면 2배가 화면에 보이지 않는다) */
      this.applyServerHand(res.hand);
      if (res.doubled) toast('DOUBLE DOWN — 베팅을 2배로 올리고 한 장 받았습니다.', { type: 'ok', timeout: 1600 });
      if (res.status === 'settled') {
        this.paintSeats(res.hand, { animate: 'last' });
        await this.revealDealer(res.hand);
        await this.finish(res, { dealerRevealed: true });
        return;
      }
      this.busy = false;
      this.phase = 'playing';
      if (res.auto_stand) {
        toast('21점 — 자동으로 STAND 했습니다.', { type: 'ok', timeout: 1400 });
      }
      this.paintSeats(res.hand, { animate: 'last' });
      this.setPhase('playing');
      const seatNo = res.hand.seats?.[res.hand.active_seat ?? 0]?.seat;
      this.setBanner(`<b>MAKE YOUR DECISION</b> · ${seatNo}번 자리`);
      this.paintDecisions();
      this.paintBar();
      sound.card();
    } catch (err) {
      if (kind === 'double') this.revertDoublePreview();
      this.busy = false;
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.setBanner('<b>MAKE YOUR DECISION</b>');
      this.paintDecisions();
    }
  }

  /* 더블 클릭 즉시 — 칩을 한 장 더 포개고 총 베팅금·가용 잔고를 2배로 먼저 반영한다.
     서버 응답(applyServerHand)이 오면 실제 값으로 확정되고, 거절되면 revertDoublePreview 로 되돌린다. */
  previewDouble() {
    const hand = this.bj;
    const seat = hand?.seats?.[hand.active_seat ?? 0];
    const h = this.seatHand(seat);
    const cards = h?.cards || [];
    if (!seat || !hand || cards.length !== 2) return false;
    if (Array.isArray(seat.hands) && seat.hands.length) return false;   /* 스플릿 손패는 더블 불가 */
    const base = Number(seat.bet) || 0;
    const seatNo = Number(seat.seat) || 0;
    if (base <= 0 || !seatNo) return false;
    if (this.ctx.balance() - (Number(hand.bet) || 0) < base) return false;

    this._dblPrev = {
      bet: Number(hand.bet) || 0,
      slots: [...this.slots.entries()].map(([k, s]) => [k, { ...s }]),
      snap: this.doubleSnapshot,
    };
    hand.bet = (Number(hand.bet) || 0) + base;
    const slot = this.slot(seatNo);
    slot.main = base * 2;
    slot.stack = 2;
    this._stackPop = seatNo;
    this.paintSeatBets();
    this.paintBar();
    this.paintChipMenu();
    this.floatDouble(seatNo, base);
    sound.chip();
    return true;
  }

  revertDoublePreview() {
    const prev = this._dblPrev;
    this._dblPrev = null;
    this._stackPop = 0;
    if (!prev || !this.bj) return;
    this.bj.bet = prev.bet;
    this.slots = new Map(prev.slots.map(([k, s]) => [k, { ...s }]));
    this.doubleSnapshot = prev.snap || null;
    this.paintSeatBets();
    this.paintBar();
    this.paintChipMenu();
  }

  /* 더블로 늘어난 금액을 자리 위에서 위로 떠오르며 한 번 보여 준다 */
  floatDouble(seatNo, amount) {
    const box = this.q(`[data-seatbox="${seatNo}"]`);
    if (!box) return;
    box.querySelectorAll('[data-dblfloat]').forEach((el) => el.remove());
    const el = document.createElement('span');
    el.className = 'bjv__dblfloat';
    el.setAttribute('data-dblfloat', '');
    el.textContent = `+${this.chipText(amount)}`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 1400);
  }

  hit() { return this.act('hit'); }
  stand() { return this.act('stand'); }
  double() { return this.act('double'); }
  split() { return this.act('split'); }

  /* ---------------- 정산 ---------------- */
  async finish(res, { dealerRevealed = false } = {}) {
    if (!this.bj && res) this.bj = res.hand;
    const hand = res.hand || this.bj;
    this.bj = hand;
    this.settledInfo = {
      net: Number(res.net) || 0,
      payout: Number(res.payout) || 0,
      bet: Number(res.bet) || 0,
    };
    this.lastSettle = { ...this.settledInfo };
    this._dblPrev = null;          /* 정산이 왔으므로 더블 선반영은 확정됐다 */
    /* 정산 잔고 — 서버(v30)는 정산을 마친 뒤 실제 DB 지갑 잔고(evo_wallets.balance)를 balance 로 돌려준다.
       응답에 balance 가 없을 때만 '직전 잔고 + 적용액(applied)'으로 계산하고,
       어느 경우든 wallet 을 한 번 더 읽어 화면 잔고를 서버 값으로 확정한다. */
    const prevBal = Number(this.ctx.balance()) || 0;
    const applied = res.applied === undefined || res.applied === null ? null : Number(res.applied);
    const serverBal = Number(res.balance);
    if (Number.isFinite(serverBal)) this.syncBalance(serverBal);
    else if (applied !== null) this.syncBalance(prevBal + applied);
    this.refreshWallet();
    this.phase = 'settled';
    this.syncSlotsFromHand(hand);   /* 더블·스플릿으로 늘어난 자리 베팅을 그대로 표시 */
    this.setPhase('settled');
    if (!dealerRevealed) this.paintDealer(hand);
    this.paintSeats(hand, { revealed: true });
    this.paintBar();
    this.paintSeatBets();
    const net = this.settledInfo.net;
    const seats = hand?.seats || [];
    /* 본 손패 기준 결과 — 사이드 베팅으로 순액이 +여도 본 손패가 지면 NO WIN */
    const seatStake = (x) => (Array.isArray(x.hands) && x.hands.length
      ? x.hands.reduce((n, h) => n + (Number(h.bet) || 0), 0)
      : (Number(x.bet) || 0));
    const mainNet = seats.reduce((n, x) => n + (Number(x.payout) || 0) - seatStake(x), 0);
    const allBust = seats.length > 0 && seats.every((x) => x.outcome === 'bust');
    const natural = seats.length === 1 && seats[0].outcome === 'blackjack';
    const dbl = seats.length === 1 && seats[0].outcome === 'dealer_blackjack';
    const title = natural ? 'BLACKJACK!'
      : allBust ? 'BUST'
        : dbl ? 'NO WIN'
          : mainNet > 0 ? 'YOU WIN' : mainNet === 0 ? 'PUSH' : 'NO WIN';
    const tone = mainNet > 0 ? 'is-win' : mainNet < 0 ? 'is-lose' : 'is-push';
    this.setBanner(`<b>${title}</b> <span>${net > 0 ? '+' : net < 0 ? '-' : ''}₩${fmt(Math.abs(net))}</span>`, tone);
    const sum = this.q('[data-summary]');
    if (sum) {
      sum.hidden = false;
      const koOf = { blackjack: '블랙잭', win: '승', dealer_bust: '승', push: '무', lose: '패', bust: '버스트' };
      const rows = seats.flatMap((s) => {
        if (Array.isArray(s.hands) && s.hands.length > 1) {
          return s.hands.map((h, i) => {
            const n = (Number(h.payout) || 0) - (Number(h.bet) || 0);
            return `<span class="bjv__sum ${n > 0 ? 'is-win' : n < 0 ? 'is-lose' : 'is-push'}">${s.seat}번 H${i + 1} ${koOf[h.outcome] || ''} <b>${n > 0 ? '+' : n < 0 ? '-' : ''}${fmt(Math.abs(n))}</b></span>`;
          });
        }
        const n = (Number(s.payout) || 0) - seatStake(s);
        return [`<span class="bjv__sum ${n > 0 ? 'is-win' : n < 0 ? 'is-lose' : 'is-push'}">${s.seat}번 ${koOf[s.outcome] || ''} <b>${n > 0 ? '+' : n < 0 ? '-' : ''}${fmt(Math.abs(n))}</b></span>`];
      });
      const side = seats.flatMap((s) => {
        const out = [];
        const sr = s.side_result || {};
        for (const key of ['perfect_pair', 'twenty_one_three']) {
          const v = sr[key];
          if (v && Number(v.payout) > 0) out.push(`<span class="bjv__sum is-win">${s.seat}번 ${BJ_SIDE_LABEL[key]} <b>+${fmt(v.payout - v.bet)}</b></span>`);
        }
        return out;
      });
      const ins = hand?.insurance_result;
      if (ins && Number(ins.bet) > 0) {
        const n = (Number(ins.payout) || 0) - (Number(ins.bet) || 0);
        rows.push(`<span class="bjv__sum ${n > 0 ? 'is-win' : 'is-lose'}">보험 <b>${n > 0 ? '+' : n < 0 ? '-' : ''}${fmt(Math.abs(n))}</b></span>`);
      }
      sum.innerHTML = rows.join('') + side.join('');
    }
    if (net > 0) sound.win(); else if (net < 0) sound.lose();
    this.busy = false;
    this.paintDock();
    clearTimeout(this._nextTimer);
    this._nextTimer = setTimeout(() => {
      if (this.destroyed || this.phase !== 'settled') return;
      this.resetTable();
    }, 10000);
  }

  /* ---------------- 진행 중 핸드 복원 ---------------- */
  async restore() {
    try {
      const res = await api.bjActive();
      this.syncBalance(res.balance);
      const hand = res.hand;
      if (!hand) { this.paintBar(); return; }
      if (hand.status !== 'playing' && hand.status !== 'insurance') return;
      this.bj = hand;
      /* 새로고침 복원 — 자리별 본/사이드 베팅을 칩으로 되살린다 */
      this.syncSlotsFromHand(hand);
      this.paintSeatBets();
      this.setPhase(hand.status === 'insurance' ? 'insurance' : 'playing');
      this.paintDealer(hand);
      this.paintSeats(hand);
      if (hand.status === 'insurance') {
        this.showInsurance({ amount: hand.insurance_amount || 0 });
        this.setBanner('<b>INSURANCE?</b> 딜러 A 업카드');
        this.busy = false;
      } else {
        const seatNo = hand.seats?.[hand.active_seat ?? 0]?.seat;
        this.setBanner(`<b>MAKE YOUR DECISION</b> · ${seatNo}번 자리`);
        this.busy = false;
        this.paintDecisions();
      }
      this.paintBar();
      toast('진행 중이던 블랙잭 핸드를 이어서 진행합니다.', { type: 'info', timeout: 2200 });
    } catch { /* 진행 중 핸드 없음 */ }
  }

  syncBalance(balance) {
    if (typeof balance === 'number') this.ctx.onBalance(balance);
    this.paintBar();
    this.paintChipMenu();
    this.paintChipFace();
  }

  /* 정산 직후 wallet 잔고를 서버에서 한 번 더 읽어 화면을 확정한다 */
  async refreshWallet() {
    try {
      const out = await api.bjActive();
      if (this.destroyed) return;
      if (typeof out?.balance === 'number') this.syncBalance(out.balance);
    } catch { /* 네트워크 실패 — 이미 반영한 값 유지 */ }
  }

  destroy() {
    clearTimeout(this._nextTimer);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('click', this._outside);
    super.destroy();
  }
}

/* ============================================================
   슬롯머신
   ============================================================ */
const SLOT_SYMS = ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'];

class SlotsTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false, actionLabel: 'SPIN · 릴 회전',
      pays: [['다이아 3', '40×'], ['세븐 3', '20×'], ['바 3', '12×'], ['벨 3', '8×'], ['레몬 3', '5×'], ['체리 3', '3×'],
        ['다이아 2', '5×'], ['세븐 2', '2×'], ['체리 1', '1×']],
      rules: [
        '베팅 금액을 올린 뒤 SPIN(또는 레버)을 누르면 릴 3개가 돌아갑니다.',
        '같은 심볼 3개가 나오면 배당표대로 지급됩니다(다이아 40배 · 세븐 20배 · 바 12배 · 벨 8배 · 레몬 5배 · 체리 3배).',
        '정확히 두 개만 같을 때는 다이아 5배 · 세븐 2배, 체리 한 개는 1배(베팅 반환)입니다. 이론 환수율 96.7%.',
      ],
      tip: '베팅 금액을 올린 뒤 SPIN 또는 레버를 누르세요. 결과·지급은 서버가 계산합니다.',
      stage: () => `
        <div class="sl2">
          <div class="sl2__marquee">${esc(this.room.marquee || this.room.sub || 'EVO SLOTS')}</div>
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
            ${[['다이아', 50], ['세븐', 25], ['바', 15], ['벨', 10], ['레몬', 6], ['체리', 4]].map(([n, m]) => `<div><span>${n} 3개</span><b>${m}×</b></div>`).join('')}
            <div><span>다이아 2개</span><b>5×</b></div><div><span>세븐 2개</span><b>2×</b></div>
          </div>
          <p class="sl2__note">${esc(this.room.name)} · 최대 40× · 배당표는 모든 슬롯 테이블이 같습니다.</p>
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
    this.captureBets();
    this.phase = 'playing';
    this.clearResult();
    this.setStatus('SPINNING', '릴이 회전합니다');
    sound.lock();
    const key = randKey('evo-slots');
    /* 서버 응답을 기다리지 않고 릴을 먼저 돌린다 — 응답·회전이 동시에 진행되어 정산이 빨라진다 */
    this.startReelSpin();
    const t0 = performance.now();
    try {
      const res = await api.play({ slug: 'slots', bet: total, choice: {}, key });
      this.syncBalance(res.balance);
      await this.landReels(res, t0);
      this.showResult(res);
      this.pushRecent(res);
      this.phase = 'result';
      this.setStatus(res.net > 0 ? 'WIN' : 'NO WIN', '');
      await this.wait(1500);
      this.clearBets(false);
      this.clearStage();
      this.enterBetting();
    } catch (err) {
      this.stopReelSpin();
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.phase = 'betting';
      this.enterBetting();
    }
  }

  /* 릴 회전 시작 — 결과를 기다리는 동안 바로 돌기 시작한다 */
  startReelSpin() {
    const strips = this.$$('[data-strip]');
    const pattern = Array.from({ length: 6 }, () => SLOT_SYMS[Math.floor(Math.random() * SLOT_SYMS.length)]);
    const cells = [...pattern, ...pattern].map((s) => `<div class="reel2__cell">${symbolSVG(s)}</div>`).join('');
    strips.forEach((strip, i) => {
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      strip.innerHTML = cells;
      strip.style.animationDelay = `-${(i * 0.11).toFixed(2)}s`;
      strip.classList.add('is-spin');
    });
  }

  stopReelSpin() {
    this.$$('[data-strip]').forEach((strip) => {
      strip.classList.remove('is-spin');
      strip.style.animationDelay = '';
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
    });
  }

  /* 결과 도착 → 빠르게 릴을 멈추고 심볼을 세운다(최소 회전 360ms 보장) */
  async landReels(res, t0 = 0) {
    const r = res.result || {};
    const reels = r.reels || ['cherry', 'cherry', 'cherry'];
    const strips = this.$$('[data-strip]');
    const cells = this.$$('[data-reel]');
    const left = Math.max(0, 360 - (performance.now() - t0));
    if (left) await this.wait(left);
    await Promise.all(strips.map((strip, i) => new Promise((done) => {
      setTimeout(() => {
        if (this.destroyed) { done(); return; }
        strip.classList.remove('is-spin');
        strip.style.animationDelay = '';
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = `<div class="reel2__cell">${symbolSVG(reels[i])}</div>`;
        try {
          strip.animate?.([
            { transform: 'translateY(-26%)', opacity: .55 },
            { transform: 'translateY(4%)', opacity: 1, offset: .62 },
            { transform: 'translateY(0)', opacity: 1 },
          ], { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1.2)' });
        } catch { /* WAAPI 미지원 환경 */ }
        done();
      }, i * 90);
    })));
    if ((r.multiplier || 0) > 0) cells.forEach((c) => c.classList.add('is-win'));
    sound.reveal?.();
  }

  async animateSlots(res) {
    this.startReelSpin();
    await this.landReels(res, performance.now());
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
      pays: [['앞면', '1.94×'], ['뒷면', '1.94×']],
      rules: [
        '동전을 던져 앞면(HEADS) 또는 뒷면(TAILS)을 맞히는 게임입니다.',
        '적중한 쪽에 1.94배가 지급되며, 양쪽에 동시에 베팅할 수도 있습니다.',
      ],
      tip: '앞면·뒷면에 동시에 베팅할 수 있습니다. 적중한 쪽만 1.94배로 지급됩니다.',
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
              <span>앞면<small>HEADS</small></span><b>1.94×</b><span class="betspot" data-betspot></span>
            </button>
            <button type="button" class="cfz" data-bet-type="tails" data-bet-label="뒷면">
              <span>뒷면<small>TAILS</small></span><b>1.94×</b><span class="betspot" data-betspot></span>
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
    this.captureBets();
    this.phase = 'playing';
    this.paintChipMenu();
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
      this.phase = 'result';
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
   ⚡ 라이트닝 계열 · 🏇 레이스 트랙
   - 서버 공유 라운드(evo_live_rounds)의 결과만으로 연출한다.
   - 라이트닝 룰렛: 럭키 넘버 1~5개(50~500×), 스트레이트 업만 배수.
   - 라이트닝/XXXtreme 바카라: 라이트닝 카드 + 라이트닝 피(20%/50%).
   - 라이트닝 드래곤 타이거: 라이트닝 수트 1개(2~8×) + 20% 피.
   - 레이스 트랙: 6마리 단승, 말별 가변 배당.
   ============================================================ */
const L_SUIT = ['♠', '♥', '♦', '♣'];
const L_RED = [false, true, true, false];
const L_NAME = ['스페이드', '하트', '다이아', '클럽'];

function lcardHTML(rank, suit, mult = 0, cls = '') {
  const rk = rankLabel(rank);
  const su = L_SUIT[suit] || '♠';
  return `<span class="lcd${L_RED[suit] ? ' is-red' : ''}${cls ? ` ${cls}` : ''}">
    <b>${esc(rk)}</b><i>${su}</i>${mult ? `<u>${mult}×</u>` : ''}</span>`;
}

function horseSVG(lane) {
  return `<svg class="rt__horse" viewBox="0 0 48 34" aria-hidden="true">
    <g class="rt__legs">
      <path d="M12 22l-3 9M18 23l-1 9M30 23l2 8M36 22l5 8" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    </g>
    <path d="M6 19c8-2 12-7 15-12l3-4 5 1 3 6 6 3 8 1-2 4-8 1-4 4-3 7h-5l2-6-7 2-5 5H9l4-6-7 1z" fill="currentColor"/>
    <circle cx="27" cy="6" r="2.4" fill="#0B1220"/>
    <path d="M31 5l4-3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <text x="14" y="14" font-family="monospace" font-size="8" font-weight="700" fill="#0B1220">${lane}</text>
  </svg>`;
}

/* ============================================================
   ⚡ 라이트닝 룰렛
   ============================================================ */
class LightningRouletteTable extends RouletteTable {
  constructor(ctx, game) {
    super(ctx, game);
    this.cfg.pays = [
      ['럭키 스트레이트 업', '50× ~ 500×'], ['스트레이트 업', '30×'],
      ['스플릿 · 스트리트', '18× · 12×'], ['컬러 · 홀짝 · 하프', '2×'], ['더즌 · 컬럼', '3×'],
    ];
    this.cfg.rules = [
      '유러피언(싱글 제로) 룰렛에 라이트닝 기능이 더해진 Evolution Lightning Roulette 룰입니다.',
      '베팅이 마감되면 0~36 중 1~5개의 럭키 넘버가 번개에 맞고, 각각 50×·100×·200×·300×·400×·500× 배당이 붙습니다.',
      '럭키 넘버에 스트레이트 업으로 베팅해 그 번호가 나오면 표시된 배당(총 반환 배수)을 받습니다.',
      '럭키가 아닌 숫자의 스트레이트 업은 29:1(총 30배)입니다. 다른 베팅은 일반 룰렛과 같습니다.',
    ];
    this.cfg.tip = '럭키 넘버는 베팅 마감 후 공개됩니다. 배수는 스트레이트 업에만 적용됩니다.';
    this.lucky = [];
  }

  mount(host) {
    super.mount(host);
    this.q('.rl2')?.insertAdjacentHTML('afterbegin', `
      <div class="lrx" data-lrx>
        <span class="lrx__tag"><i>⚡</i> LIGHTNING NUMBERS</span>
        <div class="lrx__list" data-lrx-list><span class="lrx__wait">베팅 마감 후 럭키 넘버가 공개됩니다</span></div>
      </div>`);
    this.paintLucky(null);
  }

  clearStage() {
    super.clearStage();
    this.paintLucky(null);
    this.q('.rl2')?.classList.remove('is-strike');
    this.q('.lrx__strike')?.remove();
    this.q('[data-number]')?.classList.remove('is-luckyhit');
  }

  paintLucky(list) {
    const host = this.q('[data-lrx-list]');
    this.$$('.lxbadge').forEach((b) => b.remove());
    this.$$('.rl2__num, .rl2__zero').forEach((z) => z.classList.remove('is-lucky'));
    this.q('.rl2')?.classList.remove('is-strike');
    this.q('.lrx__strike')?.remove();
    if (!host) return;
    if (!list || !list.length) {
      host.innerHTML = '<span class="lrx__wait">베팅 마감 후 럭키 넘버가 공개됩니다</span>';
      return;
    }
    const sorted = [...list].sort((a, b) => b.multiplier - a.multiplier);
    host.innerHTML = sorted.map((l, i) => `
      <span class="lrx__num${l.multiplier >= 300 ? ' is-hot' : ''}" style="animation-delay:${i * 110}ms">
        <b>${esc(l.number)}</b><i>${esc(l.multiplier)}×</i>
      </span>`).join('');
    sorted.forEach((l) => {
      const cell = this.q(`.rl2__num[data-bet-value="${esc(l.number)}"], .rl2__zero[data-bet-value="${esc(l.number)}"]`);
      if (!cell) return;
      cell.classList.add('is-lucky');
      cell.insertAdjacentHTML('beforeend', `<i class="lxbadge">${esc(l.multiplier)}×</i>`);
    });
  }

  async animateRound(res) {
    const r = res.result || {};
    const lucky = Array.isArray(r.lucky) ? r.lucky : [];
    const num = Number(r.number ?? -1);
    this.clearHighlights();
    this.paintLucky(lucky);
    await this.wait(1200);

    const stopBall = sound.roulette();
    await this.wheel.spinTo(Number.isFinite(num) ? num : 0);
    stopBall();
    if (this.destroyed) return;

    const el = this.q('[data-number]');
    if (el) {
      el.textContent = String(num);
      el.className = `rl2__num-badge is-${rouletteColor(num)}`;
    }
    const hit = this.q(`.rl2__num[data-bet-value="${num}"], .rl2__zero[data-bet-value="${num}"]`);
    hit?.classList.add('is-win');

    const luckyHit = lucky.find((l) => Number(l.number) === num);
    if (luckyHit) {
      this.q('.rl2')?.classList.add('is-strike');
      hit?.classList.add('is-luckyhit');
      el?.classList.add('is-luckyhit');
      this.q('.rl2')?.insertAdjacentHTML('beforeend',
        `<div class="lrx__strike"><b>LUCKY ${esc(num)}</b><span>⚡ ${esc(luckyHit.multiplier)}×</span></div>`);
      sound.bonus();
      await this.wait(900);
    }

    for (const z of this.$$('[data-bet-type]')) {
      const bet = this.bets.get(`${z.dataset.betType}|${z.dataset.betValue || ''}`);
      if (!bet) continue;
      const w = (r.bets || []).find((b) => b.bet_type === z.dataset.betType
        && String(b.value || '') === String(z.dataset.betValue || ''));
      if (w) z.classList.add(w.payout > 0 ? 'is-win' : 'is-lose');
    }
    await this.wait(500);
  }

  resultText(res) {
    const r = res.result || {};
    const c = r.color === 'red' ? '레드' : r.color === 'black' ? '블랙' : '그린';
    const hit = (r.lucky || []).find((l) => Number(l.number) === Number(r.number));
    return `${r.number} · ${c} · ${r.parity === 'odd' ? '홀' : r.parity === 'even' ? '짝' : '제로'}${hit ? ` · ⚡${hit.multiplier}배` : ''}`;
  }

  showResult(res) {
    this.shownAt = Date.now();
    super.showResult(res);
  }

  /* 연출이 길어 다음 라운드가 먼저 와도 방금 결과를 잠깐 더 보여 준다 */
  clearResult() {
    const el = this.q('[data-result]');
    if (!el) return;
    const clear = () => { el.hidden = true; el.innerHTML = ''; el.className = 'lv__result'; };
    const age = Date.now() - (this.shownAt || 0);
    clearTimeout(this._resTimer);
    if (this.shownAt && age < 3500) {
      this._resTimer = setTimeout(clear, 3500 - age);
      return;
    }
    clear();
  }
}

/* ============================================================
   ⚡ 라이트닝 바카라 · ⚡ XXXtreme 라이트닝 바카라
   두 게임 모두 아래 XXBaccaratTable(XXXtreme 실화면)을 같은 구조로 쓴다.
   차이는 라이트닝 피(20%/50%), 기본 배당(무 5:1 / 2.85:1 · 페어 9:1 / 8:1),
   라이트닝 카드 장수(1~5장 / 4~8장)뿐이다.
   ============================================================ */


/* ============================================================
   v15 공통 — 실화면 도크 · 픽셀 말 · 점 그림장
   ============================================================ */


/* 하단 도크 금액 줄 — 베팅금 ↔ 당첨금 ↔ 이전 게임 (범용 테이블용) */
function dockFootStateOf(inst) {
  const t = inst.totalBet();
  if (inst.settled && (inst.phase === 'result' || inst.phase === 'settled'
      || (t === 0 && Date.now() < (inst.footHoldUntil || 0)))) {
    return { key: 'won', label: '당첨금', net: Number(inst.settled.net) || 0, sub: `지급 ₩${fmt(inst.settled.payout)}` };
  }
  return { key: 'bet', label: '총 베팅금', total: t, sub: inst.bets.size ? `${inst.bets.size}구역` : '' };
}
function paintDockFoot(inst) {
  const host = inst.q('.bct__footmain');
  if (!host) return;
  const label = host.querySelector('[data-footlabel]');
  const val = host.querySelector('[data-total]');
  const sub = host.querySelector('[data-betcount]');
  if (!label || !val) return;
  const bal = inst.q('[data-bal]');
  if (bal) bal.textContent = `₩${fmt(inst.ctx.balance())}`;
  const st = inst.footState ? inst.footState() : dockFootStateOf(inst);
  host.dataset.state = st.key;
  label.textContent = st.label;
  let txt = '₩0';
  let tone = '';
  if (st.key === 'bet') txt = `₩${fmt(st.total)}`;
  else if (st.net === null || st.net === undefined) txt = '—';
  else {
    const n = Number(st.net) || 0;
    txt = `${n > 0 ? '+' : n < 0 ? '-' : ''}₩${fmt(Math.abs(n))}`;
    tone = n > 0 ? 'win' : n < 0 ? 'lose' : 'push';
  }
  val.textContent = txt;
  val.classList.toggle('is-win', tone === 'win');
  val.classList.toggle('is-lose', tone === 'lose');
  val.classList.toggle('is-push', tone === 'push');
  if (sub) sub.textContent = st.sub ? ` · ${st.sub}` : '';
}

/* 시안의 하단 도크: 실행 취소 · 중앙 칩 · 2배(×2) · 메뉴 + 금액 줄
   XXXtreme 은 사용자 첨부 사진과 같은 순서로 한 줄을 짠다.
   [홈(로비)] [실행 취소하다] [↩] [3장 칩] [×2] [2배로 하다] [≡] */
const DOCK_TRAY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="6.4" width="17.6" height="11.4" rx="3.4"/><path d="M8.4 15.4c0-2.7 1.6-4.6 3.6-4.6s3.6 1.9 3.6 4.6"/></svg>';

function shotDock(inst) {
  const room = inst.room || {};
  const name = room.name || inst.game.name;
  const no = room.no || '01';
  const xxx = inst.slug === 'xxxtreme-baccarat';
  const v17 = xxx || inst.slug === 'lightning-baccarat' || inst.slug === 'lightning-dragon-tiger' || inst.slug === 'dragon-tiger';
  const chipwrapHTML = `
      <div class="xdk__chipwrap">
        <div class="xdk__chipmenu" data-chipmenu hidden role="group" aria-label="칩 선택">${inst.chipMenuHTML()}</div>
        <button type="button" class="xdk__stack" data-chipstack aria-haspopup="true" aria-expanded="false" aria-label="칩 선택하기"><span data-stackface></span></button>
      </div>`;
  const row = v17
    ? `
      <a class="xdk__btn xdk__home" href="#/lobby" aria-label="로비로 이동" title="로비로 이동">${DOCK_TRAY_ICON}</a>
      <span class="xx__deallabel" data-deallabel hidden aria-live="polite"></span>
      <span class="xdk__lab">실행 취소하다</span>
      <button type="button" class="xdk__btn" data-undo aria-label="실행 취소">${icons.undo}</button>
      ${chipwrapHTML}
      <button type="button" class="xdk__btn" data-rebet-x2 aria-label="이전 베팅 또는 현재 베팅 2배"><b data-redouble>×2</b></button>
      <span class="xdk__lab" data-redouble-cap>2배로 하다</span>
      <button type="button" class="xdk__btn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">${icons.menu}</button>`
    : `
      <button type="button" class="xdk__btn" data-undo aria-label="직전 베팅 취소">${icons.undo}</button>
      <span class="xdk__lab">실행 취소하다</span>
      ${chipwrapHTML}
      <span class="xdk__lab" data-redouble-cap>2배로 하다</span>
      <button type="button" class="xdk__btn" data-rebet-x2 aria-label="현재 베팅 2배 또는 이전 라운드 베팅"><b data-redouble>×2</b></button>
      <button type="button" class="xdk__btn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="테이블 메뉴">${icons.menu}</button>`;
  return `<div class="xdk${v17 ? ' xdk--v17' : ''}">
    <div class="xdk__row">${row}
    </div>
    <div class="xdk__foot">
      <div class="xdk__fl">
        <span class="bct__footmain"><em data-footlabel>총 베팅금</em><b data-total>₩0</b><small data-betcount></small></span>
        <span><em>잔고</em><b data-bal>₩0</b></span>
      </div>
      <div class="xdk__fr">
        <span class="xdk__no" data-roundno># —</span>
        <span class="xdk__tb"><b>${esc(name)} <i>${esc(no)}</i></b> <em>₩${fmt(inst.min)} - ${fmt(inst.max)}</em></span>
      </div>
    </div>
    ${inst.menuHTML()}
  </div>`;
}

/* 16비트 픽셀 말 — 시안(race_v2)의 28×16 도트 그림을 그대로 옮긴 것 */
const PX_HORSE = [
  { body: '#9a3412', mane: '#451a03', jockey: '#dc2626', saddle: '#dc2626', ink: '#fff' },
  { body: '#d97706', mane: '#78350f', jockey: '#f8fafc', saddle: '#f8fafc', ink: '#111' },
  { body: '#cbd5e1', mane: '#64748b', jockey: '#2563eb', saddle: '#2563eb', ink: '#fff' },
  { body: '#27272a', mane: '#09090b', jockey: '#eab308', saddle: '#eab308', ink: '#111' },
  { body: '#7c2d12', mane: '#271005', jockey: '#16a34a', saddle: '#16a34a', ink: '#fff' },
  { body: '#a16207', mane: '#422006', jockey: '#ca8a04', saddle: '#ca8a04', ink: '#111' },
];
function pixelHorse(lane) {
  const p = PX_HORSE[(Number(lane) - 1) % 6];
  return `<svg viewBox="0 0 28 16" shape-rendering="crispEdges" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <rect x="1" y="6" width="3" height="2" fill="${p.mane}"/><rect x="0" y="7" width="2" height="3" fill="${p.mane}"/>
    <rect x="4" y="11" width="2" height="4" fill="${p.body}"/><rect x="2" y="13" width="2" height="2" fill="#1c1917"/>
    <rect x="8" y="11" width="2" height="3" fill="${p.body}"/>
    <rect x="15" y="11" width="2" height="4" fill="${p.body}"/><rect x="17" y="13" width="2" height="2" fill="#1c1917"/>
    <rect x="19" y="10" width="2" height="3" fill="${p.body}"/>
    <rect x="4" y="6" width="16" height="5" fill="${p.body}"/>
    <rect x="18" y="3" width="4" height="5" fill="${p.body}"/><rect x="21" y="2" width="5" height="3" fill="${p.body}"/>
    <rect x="25" y="4" width="2" height="2" fill="${p.body}"/>
    <rect x="22" y="1" width="1" height="2" fill="${p.mane}"/><rect x="17" y="3" width="2" height="3" fill="${p.mane}"/>
    <rect x="10" y="2" width="4" height="4" fill="${p.jockey}"/>
    <rect x="11" y="0" width="3" height="2" fill="#fde68a"/><rect x="11" y="0" width="4" height="1" fill="${p.jockey}"/>
    <rect x="7" y="6" width="7" height="5" fill="${p.saddle}" stroke="#111" stroke-width="0.4"/>
    <text x="10.5" y="10" text-anchor="middle" font-size="4.5" font-weight="900" fill="${p.ink}" font-family="monospace">${lane}</text>
  </svg>`;
}
const PX_COLOR = ['#dc2626', '#e5e7eb', '#2563eb', '#eab308', '#16a34a', '#ca8a04'];

/* 드래곤 타이거 그림장 — 빅로드 점 격자 (시안의 붉은/노란 타원) */
function dtRoadHTML(entries, rows = 4) {
  const list = (entries || []).filter((e) => e && e.w).slice(-90);
  const colsMap = [];
  let col = -1; let row = -1; let last = null;
  const occ = (c, r) => !!(colsMap[c] && colsMap[c][r]);
  for (const e of list) {
    if (e.w === 't') {
      if (col >= 0 && row >= 0 && colsMap[col] && colsMap[col][row]) colsMap[col][row].ties += 1;
      else if (col < 0) { colsMap[0] = []; colsMap[0][0] = { w: 't', ties: 0 }; }
      continue;
    }
    if (last !== null && e.w === last) {
      if (row + 1 < rows && !occ(col, row + 1)) row += 1;
      else { let c = col + 1; while (occ(c, rows - 1)) c += 1; col = c; row = rows - 1; }
    } else {
      let c = col + 1; while (occ(c, 0)) c += 1; col = c; row = 0;
    }
    if (!colsMap[col]) colsMap[col] = [];
    colsMap[col][row] = { w: e.w, ties: 0 };
    last = e.w;
  }
  const nCols = Math.max(1, colsMap.length);
  let html = '';
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < nCols; c += 1) {
      const it = colsMap[c] && colsMap[c][r];
      if (!it) { html += '<span class="rd__c"></span>'; continue; }
      html += `<span class="rd__c is-${it.w}"><i></i></span>`;
    }
  }
  return `<div class="rd" style="--rcols:${nCols}">${html}</div>`;
}

/* ============================================================
   ⚡ XXXtreme 라이트닝 바카라 (v15 실화면)
   ============================================================ */
/* ============================================================
   ⚡ XXXtreme 라이트닝 바카라 (v16 · 영상 1:1)
     베팅(풀샷 스튜디오·50% 바·카운트다운 링·구역 비율) →
     마감(컨트롤·비율·피 바 숨김, 라이트닝 카드 등장) →
     딜링 줌인(딜러 손·펠트·점수 박스) → 카드 공개 + 실시간 배당 →
     3번째 카드 가로 오픈 · 정산(승자 점수 테두리·구역 금색 테두리)
   ============================================================ */
/* 이 라운드 이긴 패에 붙은 라이트닝 배수(곱) — 그림장 원 바깥 테두리 판정
   반환값: 0 = 배수 없음 · 2~7 = 노란(금색) 테두리 · 8 이상 = 빨간 테두리 */
function xxxLitWin(o) {
  const win = o?.winner;
  if (win !== 'player' && win !== 'banker') return 0;
  const cards = (win === 'player' ? o.player_cards : o.banker_cards) || [];
  const suits = (win === 'player' ? o.player_suits : o.banker_suits) || [];
  const lc = Array.isArray(o.lightning_cards) ? o.lightning_cards : [];
  if (!lc.length) return 0;
  let m = 1;
  cards.forEach((card, i) => {
    const hit = lc.find((x) => Number(x.rank) === Number(card) && Number(x.suit) === Number(suits[i]));
    if (hit) m *= Number(hit.multiplier) || 1;
  });
  return m > 1 ? m : 0;
}

class XXBaccaratTable extends BaccaratTable {
  constructor(ctx, game) {
    super(ctx, game);
    /* 두 배당방이 같은 화면(XXXtreme 실화면)을 쓰고, 룰·배당·피만 다르다 */
    this.xxx = game.slug === 'xxxtreme-baccarat';
    this.kind = this.xxx ? 'xxx' : 'lightning';
    this.feePct = this.xxx ? 50 : 20;
    this.feeRate = this.feePct / 100;
    this.tieBase = this.xxx ? 2.85 : 5;      /* 무 기본 배당 (총 반환 2.85배 / 5:1) */
    this.pairBase = this.xxx ? 8 : 9;        /* 페어 기본 배당 8:1 / 9:1 */
    this.cfg.road = false;
    this.cfg.pays = this.xxx
      ? [['플레이어', '1:1 · 최대 1,000:1'],
        ['뱅커', '0.97:1 · 최대 1,000:1'],
        ['무(Tie)', '2.85:1 · 최대 2,850:1'],
        ['플레이어·뱅커 페어', '8:1 · 최대 800:1'],
        ['라이트닝 피', '50%'],
        ['라이트닝 카드', '4~8장 · 2·3·4·5·8·10×']]
      : [['플레이어', '1:1 · 최대 512:1'],
        ['뱅커', '0.95:1 · 최대 512:1'],
        ['무(Tie)', '5:1 · 최대 1,310,720:1'],
        ['플레이어·뱅커 페어', '9:1 · 최대 576:1'],
        ['라이트닝 피', '20%'],
        ['라이트닝 카드', '1~5장 · 2·3·4·5·8×']];
    this.cfg.rules = this.xxx
      ? [
        'Evolution XXXtreme 라이트닝 바카라 룰입니다. 8덱으로 플레이하고 10·J·Q·K는 0, A는 1입니다.',
        '베팅을 걸면 모든 베팅에 50% 라이트닝 피가 더해집니다. 예: 5,000 베팅 → 피 2,500 → 총 7,500 차감.',
        '베팅 마감 후 가상 52장에서 라이트닝 카드 4~8장이 뽑히고 2·3·4·5·8·10배가 붙습니다.',
        '이긴 쪽 패에 라이트닝 카드(숫자+무늬)가 있으면 배당에 배수가 곱해집니다. 여러 장이면 곱으로 누적됩니다(10×3장 = 1,000배).',
        '기본 배당: 플레이어 1:1 · 뱅커 0.97:1 · 무 2.85:1 · 페어 8:1. 무가 나오면 플레이어·뱅커 베팅은 반환되고 피는 돌려받지 않습니다.',
        '페어 베팅도 첫 두 장에 라이트닝 카드가 있으면 배수가 곱해집니다(최대 800:1).',
      ]
      : [
        'Evolution 라이트닝 바카라 룰입니다. 8덱으로 플레이하고 10·J·Q·K는 0, A는 1입니다.',
        '베팅을 걸면 모든 베팅에 20% 라이트닝 피가 더해집니다. 예: 5,000 베팅 → 피 1,000 → 총 6,000 차감.',
        '베팅 마감 후 가상 52장에서 라이트닝 카드 1~5장이 뽑히고 2·3·4·5·8배가 붙습니다.',
        '이긴 쪽 패에 라이트닝 카드(숫자+무늬)가 있으면 배당에 배수가 곱해집니다. 여러 장이면 곱으로 누적됩니다(최대 512:1 · 무 1,310,720:1).',
        '기본 배당: 플레이어 1:1 · 뱅커 0.95:1 · 무 5:1 · 페어 9:1. 무가 나오면 플레이어·뱅커 베팅은 반환되고 피는 돌려받지 않습니다.',
        '페어 베팅도 첫 두 장에 라이트닝 카드가 있으면 배수가 곱해집니다(최대 576:1).',
      ];
    this.cfg.tip = '라이트닝 피는 총 베팅금에 포함되어 표시됩니다. 라이트닝 카드는 베팅 마감 후 공개됩니다.';
    this.revealed = { player: [], banker: [] };
    this.lightning = [];
    this.zmult = { player: 1, banker: 1 };
    this._resTimer = null;
  }

  root() { return this.q('.xx'); }

  /* ---------------- 마크업 ---------------- */
  shellHTML() {
    const zone = (type, cls, label) => `
      <button type="button" class="xxz ${cls}" data-bet-type="${type}" data-bet-label="${label}" aria-label="${label} 베팅">
        <span class="xx__ring" data-pct style="--v:0"><b>0%</b></span>
        <span class="xx__ztot" data-zoneamt></span>
        ${type === 'tie'
    ? '<span class="xxz__tmult" data-zmult="tie"></span>'
    : `<span class="xxz__mult" data-zmult="${type}"></span>`}
        <span class="xxz__cards" data-zcards="${type}"></span>
        <span class="xxz__payout" data-zpayout="${type}"></span>
        <span class="xxz__lab">${type === 'tie' ? `무 <i>${this.tieBase}:1</i>` : label}</span>
        <span class="betspot" data-betspot></span>
      </button>`;
    const pair = (type, cls, label) => `
      <button type="button" class="xxp ${cls}" data-bet-type="${type}" data-bet-label="${label}">
        <span class="xxp__mult" data-pairmult="${type.replace('_pair', '')}"></span>
        <span>${label} <b>${this.pairBase}:1</b></span>
        <span class="xxp__payout" data-zpayout="${type}"></span>
        <span class="betspot" data-betspot></span>
      </button>`;
    return `
    <div class="xx" data-bct>
      <section class="xx__stage" data-stage aria-label="XXXtreme 라이트닝 바카라 무대">
        <div class="xx__studio" data-studio aria-hidden="true">
          <div class="xx__wall"></div>
          <div class="xx__pillars"><i></i><i></i><i></i><i></i></div>
          <div class="xx__dealer">${dealerPortrait()}</div>
          <div class="xx__table${this.xxx ? '' : ' is-lb'}"><b>${this.xxx ? 'XXX' : 'LIGHTNING'}</b></div>
        </div>
        <div class="xx__zoom" data-zoom aria-hidden="true">
          <div class="xx__sleeves"><i></i><i></i></div>
          <div class="xx__felt">
            <div class="xx__fcol" data-fcol="player"><b>PLAYER</b><div class="xx__fcards" data-fcards="player"></div></div>
            <div class="xx__fcol" data-fcol="banker"><b>BANKER</b><div class="xx__fcards" data-fcards="banker"></div></div>
          </div>
        </div>
        <a class="xx__back" href="#/lobby" aria-label="로비로 돌아가기">${icons.arrowLeft}</a>
        <div class="xx__timer" data-timer aria-label="베팅 마감까지 남은 시간"><b data-timernum>—</b></div>
        <div class="xx__feebar" data-feebar aria-label="라이트닝 피 ${this.feePct}%"><b>${this.feePct}%</b></div>
        <div class="xx__strip" data-strip>
          <b class="xx__score is-empty" data-score="player"></b>
          <div class="xx__lit" data-lit aria-live="polite"><span class="xx__wait">${this.xxx ? '베팅 마감 후 라이트닝 카드 4~8장이 공개됩니다' : '베팅 마감 후 라이트닝 카드 1~5장이 공개됩니다'}</span></div>
          <b class="xx__score is-empty" data-score="banker"></b>
        </div>
      </section>

      <section class="xx__road" aria-label="그림장">
        <div class="xx__big" data-bigscroll><div class="rd" data-bigroad></div></div>
        <div class="xx__stats">
          <b class="h" data-hands>#—</b>
          <span class="p">P <b data-cnt-p>0</b></span>
          <span class="b">B <b data-cnt-b>0</b></span>
          <span class="t">T <b data-cnt-t>0</b></span>
          <span class="sp">
            <button type="button" class="xx__pill p" data-pred-p aria-pressed="false" aria-label="플레이어 다음 칸 예측"><b>P</b><i></i><i></i><s>/</s></button>
            <button type="button" class="xx__pill b" data-pred-b aria-pressed="false" aria-label="뱅커 다음 칸 예측"><b>B</b><i></i><i></i><s>/</s></button>
          </span>
        </div>
      </section>

      <section class="xx__bets" aria-label="베팅 구역">
        <div class="xx__main">
          ${zone('player', 'xxz--p', '플레이어')}
          ${zone('banker', 'xxz--b', '뱅커')}
          ${zone('tie', 'xxz--t', '무')}
        </div>
        <div class="xx__pair">
          ${pair('player_pair', 'xxp--p', '플레이어 페어')}
          ${pair('banker_pair', 'xxp--b', '뱅커 페어')}
        </div>
      </section>

      ${shotDock(this)}
    </div>`;
  }

  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bindShell();
    this.bindZones();
    this.initBoard();
    this.renderTotal();
    this.paintFoot();
    this.startLive();
  }

  initBoard() {
    this.road = new BacRoads({
      big: this.q('[data-bigroad]'),
      tieOverlay: true,
      litOf: xxxLitWin,
      tailCols: 1,
    });
    this.road.set([]);
    this.boardReady = true;
    this.paintChipFace();
    this.paintLightning(null);
    this.renderTotal();
    this.paintFoot();
  }

  /* ---------------- 상태 초기화 ---------------- */
  resetStage() {
    const root = this.root();
    root?.classList.remove('is-deal', 'is-zoom', 'is-lit', 'is-result');
    this.q('[data-timer]')?.classList.add('is-off');
    ['player', 'banker'].forEach((side) => {
      const felt = this.q(`[data-fcards="${side}"]`);
      if (felt) felt.innerHTML = '';
      const zc = this.q(`[data-zcards="${side}"]`);
      if (zc) zc.innerHTML = '';
      const sc = this.q(`[data-score="${side}"]`);
      if (sc) {
        sc.textContent = '';
        sc.className = 'xx__score is-empty';
      }
      this.q(`[data-fcol="${side}"]`)?.classList.remove('is-win');
      const zm = this.q(`[data-zmult="${side}"]`);
      if (zm) { zm.textContent = ''; zm.classList.remove('is-on'); }
      const pm = this.q(`[data-pairmult="${side}"]`);
      if (pm) { pm.textContent = ''; pm.classList.remove('is-on'); }
      this.q(`[data-bet-type="${side}"]`)?.classList.remove('is-win', 'is-lose', 'is-push', 'is-mult');
      this.q(`[data-bet-type="${side}_pair"]`)?.classList.remove('is-win', 'is-lose', 'is-push', 'is-mult');
    });
    const tm = this.q('[data-zmult="tie"]');
    if (tm) { tm.textContent = ''; tm.classList.remove('is-on'); }
    this.q('[data-bet-type="tie"]')?.classList.remove('is-win', 'is-lose', 'is-push', 'is-mult');
    this.$$('[data-bet-type]').forEach((el) => {
      el.classList.remove('is-win', 'is-lose', 'is-push');
      const badge = el.querySelector('[data-zpayout]');
      if (badge) { badge.classList.remove('is-on'); badge.textContent = ''; }
    });
    this.setDealLabel('');
    this.revealed = { player: [], banker: [] };
    this.lightning = [];
    this.zmult = { player: 1, banker: 1 };
    this.result = null;
    this.paintLightning(null);
    this.syncShoe?.();
  }

  clearStage() { this.resetStage(); }

  setDealLabel(text) {
    const el = this.q('[data-deallabel]');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }

  /* ---------------- 라이트닝 카드 띠 ---------------- */
  lcdHTML(c, i) {
    const suit = Number(c.suit);
    const mult = Number(c.multiplier) || 2;
    return `<span class="lcd${L_RED[suit] ? ' is-red' : ''}${mult >= 8 ? ' is-high' : ''}" data-lc="${i}" data-mult="${mult}" style="animation-delay:${i * 80}ms">
      <b>${mult}x</b><i>${esc(rankLabel(c.rank))}${L_SUIT[suit] || '♠'}</i></span>`;
  }

  /* 라이트닝 카드 띠 — 실제 에볼루션처럼 왼쪽이 가장 낮은 배당, 오른쪽으로 갈수록 높은 배당
     (2x → 3x → 4x → 5x → 8x → 10x). 같은 배수면 숫자 → 무늬 오름차순으로 정렬한다. */
  sortLightning(cards) {
    return (cards || []).slice().sort((a, b) => {
      const d = (Number(a.multiplier) || 0) - (Number(b.multiplier) || 0);
      if (d) return d;
      const r = (Number(a.rank) || 0) - (Number(b.rank) || 0);
      if (r) return r;
      return (Number(a.suit) || 0) - (Number(b.suit) || 0);
    });
  }

  paintLightning(cards) {
    const host = this.q('[data-lit]');
    if (!host) return;
    if (!cards || !cards.length) {
      host.innerHTML = `<span class="xx__wait">${this.xxx ? '베팅 마감 후 라이트닝 카드 4~8장이 공개됩니다' : '베팅 마감 후 라이트닝 카드 1~5장이 공개됩니다'}</span>`;
      this.root()?.classList.remove('is-lit');
      return;
    }
    const list = this.sortLightning(cards);
    host.innerHTML = list.map((c, i) => this.lcdHTML(c, i)).join('');
  }

  async revealLightning(res) {
    const cards = this.sortLightning(res.result?.lightning_cards || []);
    this.lightning = cards;
    const host = this.q('[data-lit]');
    if (!host) return;
    this.root()?.classList.add('is-lit');
    host.innerHTML = '';
    for (let i = 0; i < cards.length; i += 1) {
      host.insertAdjacentHTML('beforeend', this.lcdHTML(cards[i], i));
      sound.reveal();
      await this.wait(this.lightningRevealMs());
    }
    await this.wait(260);
  }

  /* 라이트닝 카드 공개 간격 — XXXtreme 은 한 장씩 또렷하게, 라이트닝은 조금 빠르게 */
  lightningRevealMs() { return this.xxx ? 100 : 90; }

  /* ---------------- 카드 ---------------- */
  feltCardHTML(card, suit, { horiz = false, tag = '', cw = 0 } = {}) {
    /* 일반 바카라 카드 그대로 — 3번째(보너스) 카드는 카드 자체를 90° 눕혀 가로로 놓는다 */
    const size = cw || (horiz ? 30 : 31);
    const high = Number(tag) >= 8;
    /* 배당방 카드 숫자를 한 단계 더 크게 — 카드 비율은 그대로 (v20.1) */
    return `<span class="xxf${horiz ? ' horiz' : ''}${tag ? ' is-hit' : ''}${high ? ' is-high' : ''}">${realCard(card, suit, { cw: size, horizontal: horiz, rankScale: 1.22 })}
      ${tag ? `<span class="xxf__tag">${tag}x</span>` : ''}</span>`;
  }

  addFeltCard(side, card, suit, horiz, tag) {
    const host = this.q(`[data-fcards="${side}"]`);
    if (!host) return;
    const html = this.feltCardHTML(card, suit, { horiz, tag });
    if (horiz && side === 'player') host.insertAdjacentHTML('afterbegin', html);
    else host.insertAdjacentHTML('beforeend', html);
    const last = horiz && side === 'player' ? host.firstElementChild : host.lastElementChild;
    if (tag) last?.classList.add('is-flash');
  }

  addZoneCard(side, card, suit, horiz, tag) {
    const host = this.q(`[data-zcards="${side}"]`);
    if (!host) return;
    /* 카드가 작아 잘 안 보였다 — 무 아치와 겹치지 않는 선에서 키웠다(세로 30px · 가로 22px) */
    const html = this.feltCardHTML(card, suit, { horiz, tag, cw: horiz ? 22 : 30 });
    if (horiz && side === 'player') host.insertAdjacentHTML('afterbegin', html);
    else host.insertAdjacentHTML('beforeend', html);
  }

  hitFor(card, suitIndex) {
    return this.lightning.find((c) => Number(c.rank) === Number(card) && Number(c.suit) === Number(suitIndex)) || null;
  }

  scoreOf(side) {
    return this.revealed[side].reduce((s, it) => s + (Number(it.card) >= 10 ? 0 : Number(it.card) || 0), 0) % 10;
  }

  syncScore(side, pop = true) {
    const el = this.q(`[data-score="${side}"]`);
    if (!el) return;
    el.textContent = String(this.scoreOf(side));
    el.classList.remove('is-empty');
    if (pop) {
      el.classList.remove('is-pop');
      void el.offsetWidth;
      el.classList.add('is-pop');
    }
  }

  /* 실시간 배당 — 열린 카드만으로 계산한다(영상 20초 구간) */
  syncMultipliers() {
    const prod = (side) => this.revealed[side].reduce((m, it) => m * (it.hit ? Number(it.hit.multiplier) || 1 : 1), 1);
    const pm = prod('player');
    const bm = prod('banker');
    this.zmult = { player: pm, banker: bm };

    const setZ = (sel, value, on, raw) => {
      const el = this.q(sel);
      if (!el) return;
      el.textContent = value;
      el.classList.toggle('is-on', on);
      el.classList.toggle('is-high', !!on && Number(raw) >= 8);
    };
    setZ('[data-zmult="player"]', pm > 1 ? `${pm}x` : '', pm > 1, pm);
    setZ('[data-zmult="banker"]', bm > 1 ? `${bm}x` : '', bm > 1, bm);
    this.q('[data-bet-type="player"]')?.classList.toggle('is-mult', pm > 1);
    this.q('[data-bet-type="banker"]')?.classList.toggle('is-mult', bm > 1);
    const tie = this.tieBase * pm * bm;
    setZ('[data-zmult="tie"]', (pm > 1 || bm > 1) ? `${tie.toFixed(2)}x` : '', pm > 1 || bm > 1, tie);
    this.q('[data-bet-type="tie"]')?.classList.toggle('is-mult', pm > 1 || bm > 1);

    ['player', 'banker'].forEach((side) => {
      const rev = this.revealed[side];
      const firstHit = rev[0]?.hit ? Number(rev[0].hit.multiplier) || 1 : 1;
      const pairProd = rev.slice(0, 2).reduce((m, it) => m * (it.hit ? Number(it.hit.multiplier) || 1 : 1), 1);
      let on = false;
      if (rev.length >= 1 && firstHit > 1) {
        if (rev.length === 1) on = true;
        else on = !!(this.result && this.result[`${side}_pair`]);
      }
      const pv = this.pairBase * pairProd;
      setZ(`[data-pairmult="${side}"]`, on ? `${pv}x` : '', on, pv);
      this.q(`[data-bet-type="${side}_pair"]`)?.classList.toggle('is-mult', on);
    });
  }

  placeCard(side, i, card, suitIndex) {
    const suit = SUIT_OF[suitIndex] || 's';
    const hit = this.hitFor(card, suitIndex);
    this.revealed[side].push({ card, suit, hit });
    const horiz = i >= 2;
    const tag = hit ? Number(hit.multiplier) || 2 : 0;
    this.addFeltCard(side, card, suit, horiz, tag);
    this.addZoneCard(side, card, suit, horiz, tag);
    if (hit) {
      const idx = this.lightning.indexOf(hit);
      const lc = this.q(`.lcd[data-lc="${idx}"]`);
      lc?.classList.add('is-hot');
      sound.bonus();
    } else {
      sound.card();
    }
    this.syncScore(side);
    this.syncMultipliers();
  }

  /* ---------------- 딜링 연출 ---------------- */
  /* 카드 1장당 1.3초 — 라이트닝 배수(4x · 11.40x · 32x) 변화를 눈으로 따라갈 수 있게 여유 있게 깐다.
     라운드 주기(28초·1면 21초) 안에서 마감 직후 7초를 쓰고, 길어지면 다음 라운드 베팅 앞부분에
     살짝 걸치는데(applyLive 가 연출 뒤로 미룸) 남은 베팅 시간은 그대로 확보된다. */
  cardGapMs() { return 1300; }

  async animateDeal(res) {
    const r = res.result || {};
    this.result = r;
    this.revealed = { player: [], banker: [] };
    this.zmult = { player: 1, banker: 1 };
    this.root()?.classList.add('is-deal');
    this.setDealLabel('베팅 마감 · 카드 오픈 중');
    await this.wait(320);

    await this.revealLightning(res);
    await this.wait(200);

    /* 딜러 손·펠트로 줌인 */
    this.root()?.classList.add('is-zoom');
    this.syncScore('player', false);
    this.syncScore('banker', false);
    this.setDealLabel('딜링 · PLAYER / BANKER');
    await this.wait(420);

    const p = r.player_cards || [];
    const b = r.banker_cards || [];
    const ps = r.player_suits || [];
    const bs = r.banker_suits || [];
    const suitIdx = (arr, i) => (Number.isInteger(Number(arr[i])) ? Number(arr[i]) : 0);
    const seq = [];
    for (let i = 0; i < 2; i += 1) {
      if (p[i] !== undefined) seq.push({ side: 'player', i, card: p[i], si: suitIdx(ps, i) });
      if (b[i] !== undefined) seq.push({ side: 'banker', i, card: b[i], si: suitIdx(bs, i) });
    }
    if (p[2] !== undefined) seq.push({ side: 'player', i: 2, card: p[2], si: suitIdx(ps, 2) });
    if (b[2] !== undefined) seq.push({ side: 'banker', i: 2, card: b[2], si: suitIdx(bs, 2) });

    const gap = this.cardGapMs();
    for (let k = 0; k < seq.length; k += 1) {
      if (this.destroyed) return;
      const it = seq[k];
      this.setDealLabel(`${it.side === 'player' ? 'PL' : 'BK'} ${k + 1}/${seq.length} · ${rankLabel(it.card)} 카드`);
      this.placeCard(it.side, it.i, it.card, it.si);
      await this.wait(gap);
    }
    await this.wait(260);
  }

  /* ---------------- 결과 ---------------- */
  winnerName(w) { return { player: '플레이어', banker: '뱅커', tie: '무' }[w] || '—'; }

  clearMultipliers() {
    this.$$('.xxz__mult, .xxz__tmult, [data-pairmult]').forEach((el) => {
      el.classList.remove('is-on', 'is-high');
      el.textContent = '';
    });
    this.$$('[data-bet-type]').forEach((el) => el.classList.remove('is-mult'));
  }

  paintResult(r, { spectator = false, net = 0 } = {}) {
    const root = this.root();
    root?.classList.add('is-result');
    this.clearMultipliers();

    ['player', 'banker'].forEach((side) => {
      const sc = this.q(`[data-score="${side}"]`);
      if (sc) {
        sc.classList.remove('is-win-p', 'is-win-b', 'is-win-t');
        if (r.winner === 'tie') sc.classList.add('is-win-t');
        else if (r.winner === side) sc.classList.add(side === 'player' ? 'is-win-p' : 'is-win-b');
      }
      this.q(`[data-fcol="${side}"]`)?.classList.toggle('is-win', r.winner === side);
    });

    /* 이긴 배팅 구역 — 황금 테두리 (베팅이 없어도 결과는 표시) */
    const winZone = r.winner === 'tie' ? 'tie' : r.winner;
    this.q(`[data-bet-type="${winZone}"]`)?.classList.add('is-win');
    if (r.winner !== 'tie' && (this.zmult[r.winner] || 1) > 1) {
      const zm = this.q(`[data-zmult="${r.winner}"]`);
      if (zm) {
        zm.textContent = `${this.zmult[r.winner]}x`;
        zm.classList.add('is-on');
        zm.classList.toggle('is-high', Number(this.zmult[r.winner]) >= 8);
      }
      this.q(`[data-bet-type="${r.winner}"]`)?.classList.add('is-mult');
    }

    for (const bz of (r.bets || [])) {
      const el = this.q(`[data-bet-type="${bz.bet_type}"]`);
      if (!el) continue;
      el.classList.remove('is-lose', 'is-push');
      if (bz.payout > bz.bet) {
        el.classList.add('is-win');
        const badge = el.querySelector('[data-zpayout]');
        if (badge) {
          badge.textContent = `당첨 ₩${fmt(bz.payout)}`;
          badge.classList.add('is-on');
        }
      } else if (bz.payout > 0 && bz.payout === bz.bet) el.classList.add('is-push');
      else el.classList.add('is-lose');
    }

    const m = this.zmult[r.winner] || 1;
    const tag = r.winner !== 'tie' && m > 1 ? ` (${m}x)` : '';
    const head = r.winner === 'tie' ? '무' : `${this.winnerName(r.winner)} 승`;
    this.setDealLabel(`${head}${tag} · 다음 라운드 준비`);

    clearTimeout(this._resTimer);
    this._resTimer = setTimeout(() => {
      if (!this.destroyed) this.setDealLabel('');
    }, 3200);
    if (!spectator) this.paintFoot();
  }

  showResult(res) {
    this.shownAt = Date.now();
    const net = Number(res.net) || 0;
    if (!res.spectator) {
      if (net > 0) sound.win(net, Number(res.bet) || 0); else if (net < 0) sound.lose();
    }
    this.paintResult(res.result || {}, { spectator: !!res.spectator, net });
  }

  showSpectatorResult(outcome) {
    this.shownAt = Date.now();
    this.paintResult(outcome || {}, { spectator: true });
  }

  showError(err, bets) {
    this.setDealLabel('진행하지 못했습니다');
    toast(err?.message || '잠시 후 다시 시도해 주세요.', { type: 'err', title: '오류' });
    this.root()?.classList.remove('is-deal', 'is-zoom');
    if (bets) this.lastBets = bets;
  }

  /* ---------------- 도크 · 타이머 ---------------- */
  /* 이전 베팅(베팅 전) ↔ ×2(베팅 후) 자동 전환 — 다른 바카라와 같은 규칙 */

  /* 하단 금액 줄: 베팅 중에는 항상 '총 베팅금', 정산 직후에는 '당첨금' */
  footState() {
    const t0 = this.totalBet();
    if (this.settled && (this.phase === 'result' || this.phase === 'settled'
        || (t0 === 0 && Date.now() < (this.footHoldUntil || 0)))) {
      return {
        key: 'won', label: '당첨금', net: Number(this.settled.net) || 0,
        sub: `지급 ₩${fmt(this.settled.payout)}`,
      };
    }
    const t = t0;
    const fee = this.feeOf(t);
    return { key: 'bet', label: '총 베팅금', total: t + fee, sub: t ? `피 ${this.feePct}% ₩${fmt(fee)} 포함` : '' };
  }

  /* 라이트닝 피 — 베팅 구역 합계의 20%/50% (당첨금에 곱하지 않고, 반환에서도 돌려받지 않는다) */
  feeOf(base) { return Math.round(base * this.feeRate); }

  availableBalance() {
    const base = this.totalBet();
    return Math.max(0, Math.floor((Number(this.ctx?.balance?.() ?? 0) - this.feeOf(base)) / (1 + this.feeRate)) - base);
  }

  addChip(el) {
    if (this.phase === 'betting') {
      const base = this.totalBet();
      const nextBase = base + this.chip;
      if (nextBase <= this.max && nextBase + this.feeOf(nextBase) > this.ctx.balance()) {
        toast(`라이트닝 피(${this.feePct}%)를 포함하면 잔고가 부족합니다.`, { type: 'err' });
        return;
      }
    }
    super.addChip(el);
  }

  doubleBets() {
    const total = this.totalBet();
    if (this.phase === 'betting' && total > 0 && total * 2 + this.feeOf(total * 2) > this.ctx.balance()) {
      toast('라이트닝 피를 포함하면 두 배로 늘릴 잔고가 부족합니다.', { type: 'err' });
      return;
    }
    super.doubleBets();
  }

  rebet() {
    const list = this.lastBets;
    if (this.phase === 'betting' && list?.length) {
      const total = list.reduce((s, b) => s + b.amount, 0);
      if (total + this.feeOf(total) > this.ctx.balance()) {
        toast(`라이트닝 피를 포함하면 잔고가 부족합니다. 필요 ₩${fmt(total + this.feeOf(total))}`, { type: 'err' });
        return;
      }
    }
    super.rebet();
  }

  /* 하단 오른쪽 # HH:MM:SS — 손 번호(#)는 통계 바로만 남긴다(사진과 같은 표기) */
  paintRoundNo() {
    const stat = this.q('[data-hands]');
    const counts = this.baccaratCounts();
    if (stat) {
      stat.textContent = `#${counts.p + counts.b + counts.t}`;
      stat.title = '이번 슈에서 끝난 게임 수 (P+B+T)';
    }
    const setTxt = (sel, v) => { const el = this.q(sel); if (el) el.textContent = String(v); };
    setTxt('[data-cnt-p]', counts.p);
    setTxt('[data-cnt-b]', counts.b);
    setTxt('[data-cnt-t]', counts.t);
    const foot = this.q('[data-roundno]');
    if (!foot) return;
    const t = new Date(this.serverNow());
    const hh = String(t.getHours()).padStart(2, '0');
    const mm = String(t.getMinutes()).padStart(2, '0');
    const ss = String(t.getSeconds()).padStart(2, '0');
    foot.textContent = `# ${hh}:${mm}:${ss}`;
  }

  /* 중앙 3장 칩 — 왼쪽은 한 단계 작은 칩, 오른쪽은 한 단계 큰 칩(사진과 같은 배치)
     양옆은 고를 수 있는지와 무관한 장식 칩이라 칩 트레이 전체에서 고른다. */
  paintChipFace() {
    const face = this.q('[data-stackface]');
    if (!face) return;
    const list = this.chips;
    const idx = Math.max(0, list.indexOf(this.chip));
    const left = list[idx - 1] ?? list[idx + 1] ?? this.chip;   // 한 단계 작은 칩
    const right = list[idx + 1] ?? list[idx - 1] ?? this.chip;  // 한 단계 큰 칩
    face.innerHTML = `${this.chipEl(left, 'cchip--sh1')}${this.chipEl(right, 'cchip--sh2')}${this.chipEl(this.chip)}`;
  }

  /* 정산 연출이 라운드 경계를 넘겨도(카드 6장 + 라이트닝 8장) 결과 — 승자 테두리·구역 금색·당첨금 —
     을 최소 2.5초 보여 준 뒤 다음 라운드를 연다. 그 뒤에는 다음 폴링이 바로 반영한다. */
  applyLive(st, initial) {
    if (!initial && this.phase === 'result' && this.shownAt
        && Date.now() - this.shownAt < 2500) {
      this.deferred = st;
      return;
    }
    super.applyLive(st, initial);
  }

  paintSpot(el, amount) {
    const spot = el?.querySelector('[data-betspot]');
    if (!spot) return;
    if (!amount) { spot.innerHTML = ''; el.classList.remove('has-bet'); return; }
    el.classList.add('has-bet');
    spot.innerHTML = this.chipEl(amount, '', 32);
    const chip = spot.firstElementChild;
    if (chip?.animate) {
      chip.animate([{ transform: 'scale(.55) translateY(-8px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 200, easing: 'cubic-bezier(.2,.9,.3,1.4)' });
    }
  }

  closeLive() {
    if (this.phase !== 'betting') return undefined;
    this.root()?.classList.add('is-deal');
    this.setDealLabel('베팅 마감 · 카드 오픈 중');
    return super.closeLive();
  }

  tickLive() {
    super.tickLive();
    const el = this.q('[data-timer]');
    const num = this.q('[data-timernum]');
    if (!el) return;
    if (this.phase !== 'betting' || !this.deadline) {
      el.classList.add('is-off');
      return;
    }
    el.classList.remove('is-off');
    const leftMs = Math.max(0, this.deadline - this.serverNow());
    const span = Math.max(1000, (this.deadline || 0) - (this.roundStarted || 0));
    el.style.setProperty('--p', String(Math.max(0, Math.min(1, leftMs / span))));
    if (num) num.textContent = String(Math.ceil(leftMs / 1000));
    el.classList.toggle('is-closing', leftMs <= 5000);
  }

  resultText(res) {
    const r = res.result || {};
    const w = this.winnerName(r.winner);
    const tags = [];
    if (r.player_pair) tags.push('P페어');
    if (r.banker_pair) tags.push('B페어');
    const m = this.zmult[r.winner] || 1;
    return `P ${r.player_total} : ${r.banker_total} B · ${w} 승${tags.length ? ` · ${tags.join(' ')}` : ''}${m > 1 ? ` · ×${m}` : ''}`;
  }

  destroy() {
    clearTimeout(this._resTimer);
    super.destroy();
  }
}

/* 두 배당방은 같은 화면·같은 5단계 연출을 쓰고 값만 다르다 (slug 로 구분) */
class LightningBaccaratTable extends XXBaccaratTable {}
class XXXtremeBaccaratTable extends XXBaccaratTable {}

/* ============================================================
   ⚡ 라이트닝 드래곤 타이거 (v18 · 플레이 영상 1:1 · 실사 카드)
     베팅(용·호 스튜디오 · 원형 카운트다운 · 비율 링 · 20% 피 · 빅로드/중국점) →
     마감(줌인 펠트 · 라이트닝 무늬 카드 1장 · 실사 카드 플립) →
     결과 배너(용 빨강 / 호 금색 / 무 초록) · 2.5초 유지 → 풀샷 복귀
   ============================================================ */
const LDT_ROWS = 4;

/** 이 라운드 이긴 쪽 카드가 라이트닝 무늬인가 — 그림장 테두리(2~7 노랑 · 8배 이상 빨강) */
function ldtLitWin(o) {
  const w = o?.winner;
  if (w !== 'dragon' && w !== 'tiger') return 0;
  const suit = Number(w === 'dragon' ? o.dragon_suit : o.tiger_suit);
  const mult = Number(o.lightning_multiplier) || 0;
  return suit === Number(o.lightning_suit) && mult > 1 ? mult : 0;
}

/** 드래곤타이거 빅로드(4행) — 무는 직전 원 위 초록 빗금, 첫 라운드 무는 빗금만
    v20: 장줄 꼬리 뒤 새 장줄은 시작 열 다음 빈 열에서 시작(빈칸 0) — bigRoadCore 공용 규칙 */
function ldtRoadLayout(rows) {
  const list = rows || [];
  const seq = [];
  for (const o of list) {
    const win = o?.winner;
    if (!win) continue;
    seq.push({
      w: win === 'dragon' ? 'd' : win === 'tiger' ? 't' : '',
      tie: win === 'tie',
      lit: ldtLitWin(o),
    });
  }
  const lay = bigRoadCore(seq, LDT_ROWS, { overlay: true });
  /* 그림장 테두리용 lit 은 셀에 이미 담겨 있다 */
  return lay;
}

/** 다음 칸 예측 — 누른 쪽(D/T)이 이기면 놓일 자리 */
function ldtNextCell(lay, pick) {
  return bigRoadNext(lay, pick, LDT_ROWS);
}

/** 중국점 한 줄기 → 4행 격자 (같은 색은 아래로, 다른 색은 새 열) */
const LDT_CROWS = 4;
function ldtChinaLayout(marks) {
  const seq = (marks || []).map((m) => ({ w: m.red ? 'r' : 'b' }));
  const lay = bigRoadCore(seq, LDT_CROWS, {});
  return { grid: lay.grid, nCols: lay.nCols, lastCol: lay.lastCol };
}

class LightningDragonTigerTable extends DragonTigerTable {
  constructor(ctx, game) {
    super(ctx, game);
    this.cfg.road = false;
    this.cfg.pays = [
      ['용 · 호', '1:1 (라이트닝 최대 8:1)'],
      ['무', '6.5:1 (최대 416:1)'],
      ['적절한 무', '20:1 (최대 1,280:1)'],
      ['라이트닝 피', '20%'],
      ['라이트닝 무늬', '2·3·5·8×'],
    ];
    this.cfg.rules = [
      'Evolution 라이트닝 드래곤 타이거 룰입니다. 8덱에서 용과 호에 카드 한 장씩 놓고 높은 쪽이 이깁니다(A 최저, K 최고).',
      '모든 베팅에 20% 라이트닝 피가 더해집니다. 예: 1,000 베팅 → 피 200 → 총 1,200 차감(반환·무에도 피는 돌려받지 않음).',
      '베팅 마감 후 4개 무늬 중 하나가 라이트닝 무늬로 공개되고 2·3·5·8배가 붙습니다. 이긴 카드가 그 무늬면 배당에 배수가 곱해집니다.',
      '같은 값이면 무 — 용·호 베팅은 절반이 반환되고 무 베팅은 6.5:1로 지급됩니다.',
      '무늬까지 같으면 적절한 무 — 20:1로 지급되며, 두 카드 모두 라이트닝 무늬면 두 배수가 곱해집니다(최대 1,280:1).',
    ];
    this.cfg.tip = '라이트닝 무늬는 베팅 마감 후 공개됩니다. 무에서 용·호 베팅은 절반만 반환됩니다.';
    this.feePct = 20;
    this.feeRate = 0.2;
    this.predict = null;
    this.shownAt = 0;
    this._fullTimer = null;
  }

  root() { return this.q('.ldt'); }

  /* ---------------- 마크업 ---------------- */
  shellHTML() {
    const zoneCard = (side) => `<span class="ldtz__card" data-cards="${side}"></span>`;
    return `
    <div class="ldt" data-ldt>
      <section class="ldt__stage" data-stage aria-label="라이트닝 드래곤 타이거 무대">
        <div class="ldt__betview" data-betview>
          <div class="ldt__studio" aria-hidden="true">
            <div class="ldt__wall"></div>
            <div class="ldt__arch"></div>
            <div class="ldt__pillars"><i></i><i></i><i></i><i></i></div>
            <div class="ldt__panel d"><b>🐉</b></div>
            <div class="ldt__panel t"><b>🐯</b></div>
            <div class="ldt__dealer">${dealerPortrait()}</div>
            <div class="ldt__rim"><span class="d">DRAGON</span><span class="t">TIGER</span></div>
            <i class="ldt__bolt l"></i><i class="ldt__bolt r"></i>
          </div>
          <a class="ldt__back" href="#/lobby" aria-label="로비로 돌아가기">${icons.arrowLeft}</a>
          <div class="ldt__timer" data-timer aria-label="다음 라운드까지 남은 시간"><b data-timernum>—</b></div>
        </div>

        <div class="ldt__zoom" data-zoomview hidden aria-hidden="true">
          <div class="ldt__sleeves"><i></i><i></i></div>
          <div class="ldt__felt">
            <div class="ldt__fcol" data-fcol="dragon">
              <b class="nm">DRAGON</b>
              <span class="fm" data-fm="dragon"></span>
              <div class="fc" data-fcard="dragon"></div>
            </div>
            <div class="ldt__fcol" data-fcol="tiger">
              <b class="nm">TIGER</b>
              <span class="fm" data-fm="tiger"></span>
              <div class="fc" data-fcard="tiger"></div>
            </div>
          </div>
        </div>

        <div class="ldt__winbar" data-winbar hidden aria-live="polite"></div>
      </section>

      <section class="ldt__arena" data-arena aria-label="베팅 구역">
        <button type="button" class="ldtz ldtz--d" data-bet-type="dragon" data-bet-label="용" aria-label="용 1:1 베팅">
          <span class="ldtz__pct" data-pct-d style="--v:0"><b>0%</b></span>
          ${zoneCard('dragon')}
          <span class="ldtz__side"><span class="ldtz__odds">1:1</span><span class="ldtz__name">용</span></span>
          <span class="ldtz__mine" data-mine-d></span>
          <span class="ldtz__mult" data-mult-d></span>
          <span class="betspot" data-betspot></span>
        </button>
        <button type="button" class="ldtz ldtz--t" data-bet-type="tiger" data-bet-label="호" aria-label="호 1:1 베팅">
          <span class="ldtz__pct" data-pct-t style="--v:0"><b>0%</b></span>
          ${zoneCard('tiger')}
          <span class="ldtz__side"><span class="ldtz__odds">1:1</span><span class="ldtz__name">호</span></span>
          <span class="ldtz__mine" data-mine-t></span>
          <span class="ldtz__mult" data-mult-t></span>
          <span class="betspot" data-betspot></span>
        </button>
        <div class="ldt__tie" data-tie>
          <button type="button" class="ldtz--tie" data-bet-type="tie" data-bet-label="무" aria-label="무 6.5:1 베팅">
            <b data-tie-odds>6.5:1</b><span>무</span><span class="betspot" data-betspot></span>
          </button>
          <span class="ldt__tiepct" data-pct-tie style="--v:0"><b>0%</b></span>
          <span class="ldt__tiedot" aria-hidden="true"></span>
          <button type="button" class="ldtz--stie" data-bet-type="suited_tie" data-bet-label="적절한 무" aria-label="적절한 무 20:1 베팅">
            <span>적절한 무</span><b data-stie-odds>20:1</b><span class="betspot" data-betspot></span>
          </button>
        </div>
      </section>

      <div class="ldt__feebar" aria-label="라이트닝 피 20%">20%</div>

      <section class="ldt__road" aria-label="그림장">
        <div class="ldt__stats">
          <b class="h" data-hands>#—</b>
          <span class="d">D <b data-cnt-d>0</b></span>
          <span class="t">T <b data-cnt-t>0</b></span>
          <span class="e">T <b data-cnt-e>0</b></span>
          <span class="ldt__rooms">
            <button type="button" class="ldt__pill d" data-pred-d aria-pressed="false" aria-label="다음 칸 용 예측"><b>D?</b><i></i><i></i><i></i><s>/</s></button>
            <button type="button" class="ldt__pill t" data-pred-t aria-pressed="false" aria-label="다음 칸 호 예측"><b>T?</b><i></i><i></i><i></i><s>/</s></button>
          </span>
        </div>
        <div class="ldt__grid" data-ldt-road></div>
      </section>

      <section class="ldt__suit" data-suit hidden aria-label="라이트닝 무늬">
        <span class="ldt__suitcard" data-suit-card></span>
        <span class="ldt__suitcap" data-suit-cap></span>
      </section>

      ${shotDock(this)}
    </div>`;
  }

  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bindShell();
    this.bindZones();
    this.bindPredict();
    this.initBoard();
    this.renderTotal();
    this.paintFoot();
    this.startLive();
    /* 레이아웃이 잡힌 뒤 한 번 더 — 중국점이 그림장 폭을 끝까지 채우도록 */
    requestAnimationFrame(() => { if (!this.destroyed) this.renderRoad(); });
  }

  bindPredict() {
    const pick = (key) => {
      this.predict = this.predict === key ? null : key;
      this.q('[data-pred-d]')?.setAttribute('aria-pressed', String(this.predict === 'd'));
      this.q('[data-pred-t]')?.setAttribute('aria-pressed', String(this.predict === 't'));
      sound.click();
      this.renderRoad();
    };
    this.q('[data-pred-d]')?.addEventListener('click', () => pick('d'));
    this.q('[data-pred-t]')?.addEventListener('click', () => pick('t'));
  }

  initBoard() {
    this.renderTotal();
    this.paintFoot();
  }

  /* ---------------- 카드 ---------------- */
  placeCard(side, card, suitIndex, { horizontal = false } = {}) {
    const suit = SUIT_OF[Number(suitIndex)] || 's';
    const felt = this.q(`[data-fcard="${side}"]`);
    if (felt) felt.innerHTML = realCard(card, suit, { cw: horizontal ? 44 : 58, horizontal, rankScale: 1.2 });
    const zone = this.q(`[data-cards="${side}"]`);
    if (zone) zone.innerHTML = realCard(card, suit, { cw: 54, horizontal, rankScale: 1.2 });
  }

  /* ---------------- 상태 초기화 ---------------- */
  clearStage() {
    const root = this.root();
    root?.classList.remove('is-result');
    this.q('[data-stage]')?.classList.remove('is-result');
    this.q('[data-betview]')?.removeAttribute('hidden');
    const zoom = this.q('[data-zoomview]');
    if (zoom) zoom.setAttribute('hidden', '');
    const wb = this.q('[data-winbar]');
    if (wb) { wb.hidden = true; wb.textContent = ''; wb.className = 'ldt__winbar'; }
    const arena = this.q('[data-arena]');
    arena?.classList.remove('is-result', 'is-tie');
    this.q('[data-tie]')?.classList.remove('is-result');
    this.$$('[data-cards]').forEach((el) => { el.innerHTML = ''; });
    ['dragon', 'tiger'].forEach((k) => {
      const f = this.q(`[data-fcard="${k}"]`);
      if (f) f.innerHTML = '';
      const m = this.q(`[data-fm="${k}"]`);
      if (m) { m.textContent = ''; m.classList.remove('is-high'); }
      const zm = this.q(`[data-mult-${k === 'dragon' ? 'd' : 't'}]`);
      if (zm) { zm.textContent = ''; zm.classList.remove('is-high'); }
      this.q(`[data-fcol="${k}"]`)?.classList.remove('is-win');
    });
    const to = this.q('[data-tie-odds]');
    if (to) to.textContent = '6.5:1';
    const so = this.q('[data-stie-odds]');
    if (so) so.textContent = '20:1';
    this.$$('.ldtz, .ldtz--tie, .ldtz--stie').forEach((z) => z.classList.remove('is-win', 'is-lose', 'is-lightning'));
    this.$$('.ldt__fcol .nm').forEach((el) => el.classList.remove('is-lit'));
    const suit = this.q('[data-suit]');
    if (suit) {
      suit.hidden = true;
      suit.classList.remove('is-live', 'is-hit');
      const card = this.q('[data-suit-card]');
      if (card) card.innerHTML = '';
      const cap = this.q('[data-suit-cap]');
      if (cap) cap.textContent = '';
    }
    this.setDealLabel('');
    this.paintPct();
  }

  /* ---------------- 그림장 ---------------- */
  renderRoad() {
    const host = this.q('[data-ldt-road]');
    if (!host) return;
    const upTo = this.roadUpTo;
    const rows = (this.shared || []).filter((h) => upTo === null || upTo === undefined || h.no <= upTo);
    const outs = rows.map((h) => h.outcome).filter((o) => o && o.winner);
    const lay = ldtRoadLayout(outs);
    const pred = this.predict ? ldtNextCell(lay, this.predict) : null;
    const minCols = 26;
    const cols = Math.max(lay.nCols + 1, minCols, pred ? pred.c + 1 : 0);
    let html = '';
    for (let r = 0; r < LDT_ROWS; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const cell = lay.grid[r]?.[c];
        if (!cell) {
          if (pred && pred.c === c && pred.r === r) {
            html += `<span class="lrd is-pred is-pred-${this.predict}" data-predcell><i></i></span>`;
          } else html += '<span class="lrd"></span>';
          continue;
        }
        const cls = cell.solo ? 'is-e' : cell.w === 'd' ? 'is-d' : cell.w === 't' ? 'is-t' : 'is-e';
        const lit = cell.lit ? (Number(cell.lit) >= 8 ? ' is-lit is-lit-red' : ' is-lit') : '';
        const solo = cell.solo ? ' is-solo' : '';
        const circle = cell.solo ? '' : '<i></i>';
        html += `<span class="lrd ${cls}${lit}${solo}${cell.ties ? ' has-tie' : ''}">${circle}<s class="lrd__tie"></s>${cell.ties >= 2 ? `<u>${cell.ties}</u>` : ''}</span>`;
      }
    }
    host.innerHTML = `<div class="rdx" style="--rcols:${cols}">${html}</div>`;
    /* 그림장이 화면 폭을 넘으면 오래된 왼쪽 열은 잘리고 항상 오른쪽 끝(빈칸 1칸)이 보인다 */
    host.scrollLeft = Math.max(0, host.scrollWidth - host.clientWidth);
    /* 통계 */
    const set = (sel, v) => { const el = this.q(sel); if (el) el.textContent = String(v); };
    set('[data-hands]', `#${outs.length}`);
    const hands = this.q('[data-hands]');
    if (hands) hands.title = `이번 세션에서 끝난 게임 수 (D+T+T)`;
    set('[data-cnt-d]', outs.filter((o) => o.winner === 'dragon').length);
    set('[data-cnt-t]', outs.filter((o) => o.winner === 'tiger').length);
    set('[data-cnt-e]', outs.filter((o) => o.winner === 'tie').length);
    /* 배당방은 중국점(BEB·SM·CB)을 쓰지 않는다 — 빅로드만 깔끔하게 */
    /* 최근 3수 흐름 — D? / T? 알약 점 */
    const last = outs.slice(-3);
    const paint = (sel, key) => {
      const pill = this.q(sel);
      if (!pill) return;
      pill.querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('is-on', last[i]?.winner === key));
    };
    paint('[data-pred-d]', 'dragon');
    paint('[data-pred-t]', 'tiger');
  }

  /* ---------------- 비율 · 내 베팅 ---------------- */
  paintPct() {
    const d = this.bets.get('dragon|')?.amount || 0;
    const t = this.bets.get('tiger|')?.amount || 0;
    const tie = this.bets.get('tie|')?.amount || 0;
    const st = this.bets.get('suited_tie|')?.amount || 0;
    const total = d + t + tie + st;
    const ratio = (v) => (total ? v / total : 0);
    const set = (sel, v) => {
      const el = this.q(sel);
      if (!el) return;
      el.style.setProperty('--v', String(Math.max(0, Math.min(1, v))));
      const b = el.querySelector('b');
      if (b) b.textContent = `${Math.round(v * 100)}%`;
    };
    set('[data-pct-d]', ratio(d));
    set('[data-pct-t]', ratio(t));
    set('[data-pct-tie]', ratio(tie + st));
    const mine = (sel, v) => {
      const el = this.q(sel);
      if (!el) return;
      el.textContent = v > 0 ? `내 베팅 ₩${fmt(v)}` : '';
      el.classList.toggle('is-on', v > 0);
    };
    mine('[data-mine-d]', d);
    mine('[data-mine-t]', t);
  }

  renderTotal() {
    super.renderTotal();
    this.paintPct();
    this.paintFoot();
  }

  paintFoot() { paintDockFoot(this); this.paintRoundNo(); }

  feeOf(base) { return Math.round(base * this.feeRate); }

  /* 하단 바: 총 베팅금 = 기본 베팅 + 라이트닝 피(20%) */
  footState() {
    const st = dockFootStateOf(this);
    if (st.key === 'bet') {
      const fee = this.feeOf(st.total);
      return { ...st, total: st.total + fee, sub: `피 20% ₩${fmt(fee)} 포함` };
    }
    if (st.key === 'won' && (Number(st.net) || 0) <= 0) return { ...st, label: '정산' };
    return st;
  }

  availableBalance() {
    const base = this.totalBet();
    return Math.max(0, Math.floor((Number(this.ctx?.balance?.() ?? 0) - this.feeOf(base)) / 1.2) - base);
  }

  addChip(el) {
    if (this.phase === 'betting') {
      const base = this.totalBet();
      const nextBase = base + this.chip;
      if (nextBase <= this.max && nextBase + this.feeOf(nextBase) > this.ctx.balance()) {
        toast('라이트닝 피(20%)를 포함하면 잔고가 부족합니다.', { type: 'err' });
        return;
      }
    }
    super.addChip(el);
  }

  doubleBets() {
    const total = this.totalBet();
    if (this.phase === 'betting' && total > 0 && total * 2 + this.feeOf(total * 2) > this.ctx.balance()) {
      toast('라이트닝 피를 포함하면 두 배로 늘릴 잔고가 부족합니다.', { type: 'err' });
      return;
    }
    super.doubleBets();
  }

  rebet() {
    const list = this.lastBets;
    if (this.phase === 'betting' && list?.length) {
      const total = list.reduce((s, b) => s + b.amount, 0);
      if (total + this.feeOf(total) > this.ctx.balance()) {
        toast(`라이트닝 피를 포함하면 잔고가 부족합니다. 필요 ₩${fmt(total + this.feeOf(total))}`, { type: 'err' });
        return;
      }
    }
    super.rebet();
  }

  /* ---------------- 타이머 · 도크 ---------------- */
  tickLive() {
    super.tickLive();
    const el = this.q('[data-timer]');
    if (!el) return;
    if (this.phase !== 'betting' || !this.deadline) { el.classList.add('is-off'); return; }
    el.classList.remove('is-off');
    const left = Math.max(0, (this.deadline - this.serverNow()) / 1000);
    const num = el.querySelector('[data-timernum]');
    if (num) num.textContent = String(Math.ceil(left));
    const span = Math.max(1, ((this.deadline || 0) - (this.roundStarted || 0)) / 1000);
    el.style.setProperty('--p', String(Math.max(0, Math.min(1, left / span))));
    el.classList.toggle('is-closing', left <= 5);
    this.paintRoundNo();
  }

  paintRoundNo() {
    const foot = this.q('[data-roundno]');
    if (!foot) return;
    const t = new Date(this.serverNow());
    const p = (n) => String(n).padStart(2, '0');
    foot.textContent = `# ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
  }

  paintChipFace() {
    const face = this.q('[data-stackface]');
    if (!face) return;
    const list = this.chips;
    const idx = Math.max(0, list.indexOf(this.chip));
    const left = list[idx - 1] ?? list[idx + 1] ?? this.chip;
    const right = list[idx + 1] ?? list[idx - 1] ?? this.chip;
    face.innerHTML = `${this.chipEl(left, 'cchip--sh1')}${this.chipEl(right, 'cchip--sh2')}${this.chipEl(this.chip)}`;
  }

  setDealLabel(text) {
    const el = this.q('[data-deallabel]');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }

  /* ---------------- 결과 연출 ---------------- */
  async animateRound(res) {
    const r = res.result || {};
    const suitIdx = Number(r.lightning_suit);
    const mult = Number(r.lightning_multiplier) || 1;
    const dm = Number(r.dragon_suit) === suitIdx ? mult : 1;
    const tm = Number(r.tiger_suit) === suitIdx ? mult : 1;
    const root = this.root();
    this.clearStage();
    root?.classList.add('is-deal');
    this.setDealLabel('베팅 마감 · 카드 오픈 중');
    sound.lock();
    await this.wait(280);
    if (this.destroyed) return;

    /* 1) 라이트닝 무늬 카드 — 뒷면으로 등장 후 공개 */
    const box = this.q('[data-suit]');
    if (box) {
      box.hidden = false;
      box.classList.add('is-live');
      const suitKey = SUIT_OF[suitIdx] || 's';
      const card = this.q('[data-suit-card]');
      if (card) card.innerHTML = lightningCardHTML(mult, suitKey, { cw: 58, down: true });
    }
    await this.wait(600);
    if (this.destroyed) return;
    const card = this.q('[data-suit-card]');
    if (card) card.innerHTML = lightningCardHTML(mult, SUIT_OF[suitIdx] || 's', { cw: 58 });
    sound.reveal();
    const cap = this.q('[data-suit-cap]');
    if (cap) cap.textContent = '라이트닝 무늬';
    await this.wait(520);
    if (this.destroyed) return;

    /* 2) 딜러 손 · 펠트 줌인 */
    root?.classList.add('is-zoom');
    this.q('[data-zoomview]')?.removeAttribute('hidden');
    this.setDealLabel('카드 오픈 · 라이트닝 무늬 공개');
    await this.wait(360);
    if (this.destroyed) return;

    /* 3) 용 → 호 카드 플립 */
    this.placeCard('dragon', r.dragon_card, Number(r.dragon_suit));
    sound.card();
    await this.wait(520);
    if (this.destroyed) return;
    this.placeCard('tiger', r.tiger_card, Number(r.tiger_suit));
    sound.card();
    await this.wait(460);
    if (this.destroyed) return;

    /* 4) 결과 배너 · 적중 강조 */
    const w = r.winner;
    this.q('[data-betview]')?.setAttribute('hidden', '');
    this.q('[data-stage]')?.classList.add('is-result');
    root?.classList.add('is-result');
    const wb = this.q('[data-winbar]');
    if (wb) {
      wb.hidden = false;
      wb.textContent = w === 'tie' ? (r.suited_tie ? '적절한 무' : '무') : w === 'dragon' ? '용' : '호';
      wb.classList.add(w === 'tiger' ? 'is-tiger' : w === 'tie' ? 'is-tie' : 'is-dragon');
    }
    this.q('[data-arena]')?.classList.add('is-result');
    this.q('[data-tie]')?.classList.add('is-result');
    this.q('[data-fcol="dragon"]')?.classList.toggle('is-win', w === 'dragon');
    this.q('[data-fcol="tiger"]')?.classList.toggle('is-win', w === 'tiger');
    if (dm > 1) { const el = this.q('[data-fm="dragon"]'); if (el) { el.textContent = `${dm}×`; el.classList.toggle('is-high', dm >= 8); } }
    if (tm > 1) { const el = this.q('[data-fm="tiger"]'); if (el) { el.textContent = `${tm}×`; el.classList.toggle('is-high', tm >= 8); } }
    if (dm > 1) { const el = this.q('[data-mult-d]'); if (el) { el.textContent = `${dm}×`; el.classList.toggle('is-high', dm >= 8); } }
    if (tm > 1) { const el = this.q('[data-mult-t]'); if (el) { el.textContent = `${tm}×`; el.classList.toggle('is-high', tm >= 8); } }
    /* 무늬가 맞은 카드·TIGER/DRAGON 라벨 금색 테두리 점등 */
    if (dm > 1) {
      this.q('[data-fcard="dragon"] .rc')?.classList.add('is-lightning');
      this.q('[data-cards="dragon"] .rc')?.classList.add('is-lightning');
      this.q('[data-bet-type="dragon"]')?.classList.add('is-lightning');
      this.q('[data-fcol="dragon"] .nm')?.classList.add('is-lit');
    }
    if (tm > 1) {
      this.q('[data-fcard="tiger"] .rc')?.classList.add('is-lightning');
      this.q('[data-cards="tiger"] .rc')?.classList.add('is-lightning');
      this.q('[data-bet-type="tiger"]')?.classList.add('is-lightning');
      this.q('[data-fcol="tiger"] .nm')?.classList.add('is-lit');
    }
    if (dm > 1 || tm > 1) {
      this.q('[data-suit]')?.classList.add('is-hit');
    }
    /* 무 · 적절한 무 지급 배수 (이긴 카드 배수 곱) */
    const tieM = dm * tm;
    const fmtM = (v) => (Number.isInteger(v) ? `${v}x` : `${v.toFixed(2)}x`);
    const to = this.q('[data-tie-odds]');
    if (to && tieM > 1) to.textContent = fmtM(6.5 * tieM);
    const so = this.q('[data-stie-odds]');
    if (so && tieM > 1) so.textContent = fmtM(20 * tieM);
    /* 구역 승·패 */
    const bets = r.bets || [];
    this.$$('[data-bet-type]').forEach((el) => {
      const type = el.dataset.betType;
      const z = bets.find((b) => b.bet_type === type);
      const win = (type === 'dragon' && w === 'dragon') || (type === 'tiger' && w === 'tiger')
        || (type === 'tie' && w === 'tie') || (type === 'suited_tie' && r.suited_tie);
      el.classList.toggle('is-win', !!win);
      el.classList.toggle('is-lose', !win && !!z);
    });
    this.setDealLabel(w === 'tie' ? '무 · 다음 라운드 준비' : `${w === 'dragon' ? '용' : '호'} 승 · 다음 라운드 준비`);
    if (w === 'tie' || r.suited_tie) sound.win();
    else sound.card();

    /* 결과는 최소 2.5초 보여 준 뒤 풀샷으로 복귀 */
    this.shownAt = Date.now();
    clearTimeout(this._fullTimer);
    this._fullTimer = setTimeout(() => this.returnToFullShot(), 2900);
  }

  /* 정산 뒤 풀샷 스튜디오 복귀 — 그림장은 이미 갱신돼 있고 다음 라운드가 바로 열린다 */
  returnToFullShot() {
    if (this.destroyed) return;
    const root = this.root();
    if (!root) return;
    root.classList.remove('is-deal', 'is-zoom', 'is-lit');
    this.clearStage();
    this.renderRoad();
    if (this.deferred) {
      const d = this.deferred;
      this.deferred = null;
      this.applyLive(d, false);
    }
  }

  /* 정산 연출이 라운드 경계를 넘어도 결과를 2.5초 유지한 뒤 다음 라운드를 연다 */
  applyLive(st, initial) {
    if (!initial && this.shownAt && this.phase === 'result'
        && Date.now() - this.shownAt < 2500) {
      this.deferred = st;
      return;
    }
    super.applyLive(st, initial);
  }

  showResult() { /* 결과는 무대·아레나·도크에 직접 표시한다 */ }
  showSpectatorResult() {}
  clearResult() {}

  destroy() {
    clearTimeout(this._fullTimer);
    super.destroy();
  }
}

/* ============================================================
   🐉 일반 드래곤 타이거 (v20 · 플레이 영상 1:1)
     스튜디오(용·호 · 실사 카드 · 우상단 카운트다운) →
     용 1:1 / 호 1:1 · 가운데 원형 무 11:1 · 적절한 무 50:1 (수수료 없음) →
     빅로드 4행(무 초록 빗금 · 장줄 빈칸 0) + 중국점 3종(BEB·SM·CB) + D?/T? 예측
     딜링 줌인 중에도 그림장·중국점이 그대로 보인다(frame_006) · 새 도크 xdk--v17
   ============================================================ */
const GDT_CROWS = 4;

class VideoDragonTigerTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true,
      road: false,
      pays: [
        ['용', '1:1 · 2.00×'], ['호', '1:1 · 2.00×'],
        ['무', '11:1 · 12.00×'], ['적절한 무', '50:1 · 51.00×'],
      ],
      rules: [
        '용과 호에 카드 한 장씩 놓고 높은 쪽이 이깁니다. A가 가장 낮고 K가 가장 높습니다.',
        '같은 값이면 무 — 무 베팅은 11:1로 지급되고, 용·호 베팅은 절반이 반환됩니다.',
        '무늬까지 같으면 적절한 무 — 적절한 무 베팅은 50:1로 지급됩니다. 무에서도 용·호 베팅의 절반은 반환됩니다.',
        '그림장의 무는 직전 원 위 초록 빗금(/)으로 표시하고, 연속 무는 숫자로 셉니다.',
        '중국점 BEB·SM·CB는 앞 열과의 높이를 비교한 참고 지표입니다(빨강 = 같음 · 파랑 = 다름).',
      ],
      tip: '무에서 용·호 베팅은 절반만 반환됩니다. 카드·지급·잔액은 모두 서버가 계산합니다.',
      resultText: (res) => {
        const r = res.result || {};
        const w = { dragon: '용', tiger: '호', tie: '무' }[r.winner] || '—';
        return `${rankLabel(r.dragon_card)} : ${rankLabel(r.tiger_card)} · ${w}${r.suited_tie ? ' (적절한 무)' : ''}`;
      },
    });
    this.predict = null;
    this.shownAt = 0;
    this._fullTimer = null;
  }

  root() { return this.q('.gdt'); }

  labelFor(type) {
    return {
      dragon: '용', tiger: '호', tie: '무', suited_tie: '적절한 무',
    }[type] || super.labelFor(type);
  }

  /* ---------------- 마크업 ---------------- */
  shellHTML() {
    const zoneCard = (side) => `<span class="ldtz__card" data-cards="${side}"></span>`;
    return `
    <div class="ldt gdt" data-gdt>
      <section class="ldt__stage" data-stage aria-label="드래곤 타이거 무대">
        <div class="ldt__betview" data-betview>
          <div class="ldt__studio" aria-hidden="true">
            <div class="ldt__wall"></div>
            <div class="ldt__arch"></div>
            <div class="ldt__pillars"><i></i><i></i><i></i><i></i></div>
            <div class="ldt__panel d"><b>🐉</b></div>
            <div class="ldt__panel t"><b>🐯</b></div>
            <div class="ldt__dealer">${dealerPortrait()}</div>
            <div class="ldt__rim"><span class="d">DRAGON</span><span class="t">TIGER</span></div>
          </div>
          <a class="ldt__back" href="#/lobby" aria-label="로비로 돌아가기">${icons.arrowLeft}</a>
          <div class="ldt__timer" data-timer aria-label="다음 라운드까지 남은 시간"><b data-timernum>—</b></div>
        </div>

        <div class="ldt__zoom" data-zoomview hidden aria-hidden="true">
          <div class="ldt__sleeves"><i></i><i></i></div>
          <div class="ldt__felt">
            <div class="ldt__fcol" data-fcol="dragon">
              <b class="nm">DRAGON</b>
              <span class="fm" data-fm="dragon"></span>
              <div class="fc" data-fcard="dragon"></div>
            </div>
            <div class="ldt__fcol" data-fcol="tiger">
              <b class="nm">TIGER</b>
              <span class="fm" data-fm="tiger"></span>
              <div class="fc" data-fcard="tiger"></div>
            </div>
          </div>
        </div>

        <div class="ldt__winbar" data-winbar hidden aria-live="polite"></div>
      </section>

      <section class="ldt__arena" data-arena aria-label="베팅 구역">
        <button type="button" class="ldtz ldtz--d" data-bet-type="dragon" data-bet-label="용" aria-label="용 1:1 베팅">
          <span class="ldtz__pct" data-pct-d style="--v:0"><b>0%</b></span>
          ${zoneCard('dragon')}
          <span class="ldtz__side"><span class="ldtz__odds">1:1</span><span class="ldtz__name">용</span></span>
          <span class="ldtz__mine" data-mine-d></span>
          <span class="betspot" data-betspot></span>
        </button>
        <button type="button" class="ldtz ldtz--t" data-bet-type="tiger" data-bet-label="호" aria-label="호 1:1 베팅">
          <span class="ldtz__pct" data-pct-t style="--v:0"><b>0%</b></span>
          ${zoneCard('tiger')}
          <span class="ldtz__side"><span class="ldtz__odds">1:1</span><span class="ldtz__name">호</span></span>
          <span class="ldtz__mine" data-mine-t></span>
          <span class="betspot" data-betspot></span>
        </button>
        <div class="ldt__tie" data-tie>
          <button type="button" class="ldtz--tie" data-bet-type="tie" data-bet-label="무" aria-label="무 11:1 베팅">
            <b data-tie-odds>11:1</b><span>무</span><span class="betspot" data-betspot></span>
          </button>
          <span class="ldt__tiepct" data-pct-tie style="--v:0"><b>0%</b></span>
          <span class="ldt__tiedot" aria-hidden="true"></span>
          <button type="button" class="ldtz--stie" data-bet-type="suited_tie" data-bet-label="적절한 무" aria-label="적절한 무 50:1 베팅">
            <span>적절한 무</span><b data-stie-odds>50:1</b><span class="betspot" data-betspot></span>
          </button>
        </div>
      </section>

      <section class="ldt__road gdt__road" aria-label="그림장">
        <div class="ldt__stats">
          <b class="h" data-hands>#—</b>
          <span class="d">D <b data-cnt-d>0</b></span>
          <span class="t">T <b data-cnt-t>0</b></span>
          <span class="e">T <b data-cnt-e>0</b></span>
          <span class="ldt__rooms">
            <button type="button" class="ldt__pill d" data-pred-d aria-pressed="false" aria-label="다음 칸 용 예측"><b>D?</b><i></i><i></i><i></i><s>/</s></button>
            <button type="button" class="ldt__pill t" data-pred-t aria-pressed="false" aria-label="다음 칸 호 예측"><b>T?</b><i></i><i></i><i></i><s>/</s></button>
          </span>
        </div>
        <div class="ldt__grid" data-gdt-road></div>
        <div class="ldt__china gdt__china" aria-label="중국점">
          <div class="row"><b>BEB</b><span class="lchina" data-china="beb"></span></div>
          <div class="row"><b>SM</b><span class="lchina" data-china="sm"></span></div>
          <div class="row"><b>CB</b><span class="lchina" data-china="cb"></span></div>
        </div>
      </section>

      ${shotDock(this)}
    </div>`;
  }

  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bindShell();
    this.bindZones();
    this.bindPredict();
    this.initBoard();
    this.renderTotal();
    this.paintFoot();
    this.startLive();
    /* 레이아웃이 잡힌 뒤 한 번 더 — 중국점이 그림장 폭을 끝까지 채우도록 */
    requestAnimationFrame(() => { if (!this.destroyed) this.renderRoad(); });
  }

  bindPredict() {
    const pick = (key) => {
      this.predict = this.predict === key ? null : key;
      this.q('[data-pred-d]')?.setAttribute('aria-pressed', String(this.predict === 'd'));
      this.q('[data-pred-t]')?.setAttribute('aria-pressed', String(this.predict === 't'));
      sound.click();
      this.renderRoad();
    };
    this.q('[data-pred-d]')?.addEventListener('click', () => pick('d'));
    this.q('[data-pred-t]')?.addEventListener('click', () => pick('t'));
  }

  initBoard() {
    this.renderTotal();
    this.paintFoot();
  }

  /* ---------------- 카드 ---------------- */
  placeCard(side, card, suitIndex) {
    const suit = SUIT_OF[Number(suitIndex)] ?? this.suitFor(side, 0, card);
    const felt = this.q(`[data-fcard="${side}"]`);
    if (felt) felt.innerHTML = realCard(card, suit, { cw: 58 });
    const zone = this.q(`[data-cards="${side}"]`);
    if (zone) zone.innerHTML = realCard(card, suit, { cw: 54 });
  }

  /* ---------------- 상태 초기화 ---------------- */
  clearStage() {
    const root = this.root();
    root?.classList.remove('is-result');
    this.q('[data-stage]')?.classList.remove('is-result');
    this.q('[data-betview]')?.removeAttribute('hidden');
    const zoom = this.q('[data-zoomview]');
    if (zoom) zoom.setAttribute('hidden', '');
    const wb = this.q('[data-winbar]');
    if (wb) { wb.hidden = true; wb.textContent = ''; wb.className = 'ldt__winbar'; }
    const arena = this.q('[data-arena]');
    arena?.classList.remove('is-result', 'is-tie');
    this.q('[data-tie]')?.classList.remove('is-result');
    this.$$('[data-cards]').forEach((el) => { el.innerHTML = ''; });
    ['dragon', 'tiger'].forEach((k) => {
      const f = this.q(`[data-fcard="${k}"]`);
      if (f) f.innerHTML = '';
      const m = this.q(`[data-fm="${k}"]`);
      if (m) { m.textContent = ''; m.classList.remove('is-high'); }
      this.q(`[data-fcol="${k}"]`)?.classList.remove('is-win');
    });
    const to = this.q('[data-tie-odds]');
    if (to) to.textContent = '11:1';
    const so = this.q('[data-stie-odds]');
    if (so) so.textContent = '50:1';
    this.$$('.ldtz, .ldtz--tie, .ldtz--stie').forEach((z) => z.classList.remove('is-win', 'is-lose'));
    this.$$('.ldt__fcol .nm').forEach((el) => el.classList.remove('is-lit'));
    this.setDealLabel('');
    this.paintPct();
  }

  /* ---------------- 그림장 ---------------- */
  renderRoad() {
    const host = this.q('[data-gdt-road]');
    if (!host) return;
    const upTo = this.roadUpTo;
    const rows = (this.shared || []).filter((h) => upTo === null || upTo === undefined || h.no <= upTo);
    const outs = rows.map((h) => h.outcome).filter((o) => o && o.winner);
    const lay = ldtRoadLayout(outs);
    const pred = this.predict ? ldtNextCell(lay, this.predict) : null;
    const minCols = 26;
    const cols = Math.max(lay.nCols + 1, minCols, pred ? pred.c + 1 : 0);
    let html = '';
    for (let r = 0; r < LDT_ROWS; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const cell = lay.grid[r]?.[c];
        if (!cell) {
          if (pred && pred.c === c && pred.r === r) {
            html += `<span class="lrd is-pred is-pred-${this.predict}" data-predcell><i></i></span>`;
          } else html += '<span class="lrd"></span>';
          continue;
        }
        const cls = cell.solo ? 'is-e' : cell.w === 'd' ? 'is-d' : cell.w === 't' ? 'is-t' : 'is-e';
        const solo = cell.solo ? ' is-solo' : '';
        const circle = cell.solo ? '' : '<i></i>';
        html += `<span class="lrd ${cls}${solo}${cell.ties ? ' has-tie' : ''}">${circle}<s class="lrd__tie"></s>${cell.ties >= 2 ? `<u>${cell.ties}</u>` : ''}</span>`;
      }
    }
    host.innerHTML = `<div class="rdx" style="--rcols:${cols}">${html}</div>`;
    host.scrollLeft = Math.max(0, host.scrollWidth - host.clientWidth);

    /* 통계 — # 은 실제 진행된 게임 수(D+T+T) */
    const set = (sel, v) => { const el = this.q(sel); if (el) el.textContent = String(v); };
    set('[data-hands]', `#${outs.length}`);
    const hands = this.q('[data-hands]');
    if (hands) hands.title = '이번 세션에서 끝난 게임 수 (D+T+T)';
    set('[data-cnt-d]', outs.filter((o) => o.winner === 'dragon').length);
    set('[data-cnt-t]', outs.filter((o) => o.winner === 'tiger').length);
    set('[data-cnt-e]', outs.filter((o) => o.winner === 'tie').length);

    /* 중국점 3종 — 완성된 열의 높이를 2·3·4열 전과 비교 */
    this.renderChina(lay);

    /* 최근 3수 흐름 — D? / T? 알약 점 */
    const last = outs.slice(-3);
    const paint = (sel, key) => {
      const pill = this.q(sel);
      if (!pill) return;
      pill.querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('is-on', last[i]?.winner === key));
    };
    paint('[data-pred-d]', 'dragon');
    paint('[data-pred-t]', 'tiger');
  }

  renderChina(lay) {
    const marks = bacChinaMarks(lay.heights);
    const put = (sel, list) => {
      const host = this.q(sel);
      if (!host) return;
      const grid = ldtChinaLayout(list);
      const avail = host.clientWidth || 0;
      const fill = Math.max(24, Math.ceil((avail + 2) / 7));
      const cols = Math.max(grid.nCols + 1, fill);
      let html = '';
      for (let r = 0; r < GDT_CROWS; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const cell = grid.grid[r]?.[c];
          const red = cell?.w === 'r';
          html += cell
            ? `<span class="lcc ${red ? 'is-cr' : 'is-cb'}"><i></i></span>`
            : '<span class="lcc"></span>';
        }
      }
      host.innerHTML = `<div class="lcgrid" style="--rcols:${cols}">${html}</div>`;
      /* 최신 열이 오른쪽 끝에 보이게 */
      const inner = host.firstElementChild;
      const over = inner ? inner.getBoundingClientRect().width - host.clientWidth : 0;
      if (inner && over > 0) inner.style.marginLeft = `-${Math.ceil(over)}px`;
    };
    put('[data-china="beb"]', marks.beb);
    put('[data-china="sm"]', marks.sm);
    put('[data-china="cb"]', marks.pig);
  }

  /* ---------------- 비율 · 내 베팅 ---------------- */
  paintPct() {
    const d = this.bets.get('dragon|')?.amount || 0;
    const t = this.bets.get('tiger|')?.amount || 0;
    const tie = this.bets.get('tie|')?.amount || 0;
    const st = this.bets.get('suited_tie|')?.amount || 0;
    const total = d + t + tie + st;
    const ratio = (v) => (total ? v / total : 0);
    const set = (sel, v) => {
      const el = this.q(sel);
      if (!el) return;
      el.style.setProperty('--v', String(Math.max(0, Math.min(1, v))));
      const b = el.querySelector('b');
      if (b) b.textContent = `${Math.round(v * 100)}%`;
    };
    set('[data-pct-d]', ratio(d));
    set('[data-pct-t]', ratio(t));
    set('[data-pct-tie]', ratio(tie + st));
    const mine = (sel, v) => {
      const el = this.q(sel);
      if (!el) return;
      el.textContent = v > 0 ? `내 베팅 ₩${fmt(v)}` : '';
      el.classList.toggle('is-on', v > 0);
    };
    mine('[data-mine-d]', d);
    mine('[data-mine-t]', t);
  }

  renderTotal() {
    super.renderTotal();
    this.paintPct();
    this.paintFoot();
  }

  paintFoot() { paintDockFoot(this); this.paintRoundNo(); }

  /* 하단 금액 줄 — 베팅 중 '총 베팅금'(수수료 없음) ↔ 정산 뒤 '당첨금' */
  footState() {
    const t = this.totalBet();
    if (this.settled && (this.phase === 'result' || this.phase === 'settled'
        || (t === 0 && Date.now() < (this.footHoldUntil || 0)))) {
      return {
        key: 'won', label: '당첨금', net: Number(this.settled.net) || 0,
        sub: `지급 ₩${fmt(this.settled.payout)}`,
      };
    }
    return { key: 'bet', label: '총 베팅금', total: t, sub: t ? `${this.bets.size}구역` : '' };
  }

  /* ---------------- 타이머 · 도크 ---------------- */
  tickLive() {
    super.tickLive();
    const el = this.q('[data-timer]');
    if (!el) return;
    if (this.phase !== 'betting' || !this.deadline) { el.classList.add('is-off'); return; }
    el.classList.remove('is-off');
    const left = Math.max(0, (this.deadline - this.serverNow()) / 1000);
    const num = el.querySelector('[data-timernum]');
    if (num) num.textContent = String(Math.ceil(left));
    const span = Math.max(1, ((this.deadline || 0) - (this.roundStarted || 0)) / 1000);
    el.style.setProperty('--p', String(Math.max(0, Math.min(1, left / span))));
    el.classList.toggle('is-closing', left <= 5);
    this.paintRoundNo();
  }

  paintRoundNo() {
    const foot = this.q('[data-roundno]');
    if (!foot) return;
    const t = new Date(this.serverNow());
    const p = (n) => String(n).padStart(2, '0');
    foot.textContent = `# ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
  }

  paintChipFace() {
    const face = this.q('[data-stackface]');
    if (!face) return;
    const list = this.chips;
    const idx = Math.max(0, list.indexOf(this.chip));
    const left = list[idx - 1] ?? list[idx + 1] ?? this.chip;
    const right = list[idx + 1] ?? list[idx - 1] ?? this.chip;
    face.innerHTML = `${this.chipEl(left, 'cchip--sh1')}${this.chipEl(right, 'cchip--sh2')}${this.chipEl(this.chip)}`;
  }

  setDealLabel(text) {
    const el = this.q('[data-deallabel]');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }

  /* ---------------- 결과 연출 ---------------- */
  async animateRound(res) {
    const r = res.result || {};
    const root = this.root();
    this.clearStage();
    root?.classList.add('is-deal');
    this.setDealLabel('베팅 마감 · 카드 오픈 중');
    sound.lock();
    await this.wait(300);
    if (this.destroyed) return;

    /* 1) 딜러 손 · 펠트 줌인 — 그림장은 계속 보인다 */
    root?.classList.add('is-zoom');
    this.q('[data-zoomview]')?.removeAttribute('hidden');
    this.setDealLabel('카드 오픈');
    await this.wait(340);
    if (this.destroyed) return;

    /* 2) 용 → 호 카드 플립 */
    this.placeCard('dragon', r.dragon_card, r.dragon_suit);
    sound.card();
    await this.wait(560);
    if (this.destroyed) return;
    this.placeCard('tiger', r.tiger_card, r.tiger_suit);
    sound.card();
    await this.wait(480);
    if (this.destroyed) return;

    /* 3) 결과 배너 · 적중 강조 */
    const w = r.winner;
    this.q('[data-betview]')?.setAttribute('hidden', '');
    this.q('[data-stage]')?.classList.add('is-result');
    root?.classList.add('is-result');
    const wb = this.q('[data-winbar]');
    if (wb) {
      wb.hidden = false;
      wb.textContent = w === 'tie' ? (r.suited_tie ? '적절한 무' : '무') : w === 'dragon' ? '용' : '호';
      wb.classList.add(w === 'tiger' ? 'is-tiger' : w === 'tie' ? 'is-tie' : 'is-dragon');
    }
    this.q('[data-arena]')?.classList.add('is-result');
    this.q('[data-arena]')?.classList.toggle('is-tie', w === 'tie');
    this.q('[data-tie]')?.classList.add('is-result');
    this.q('[data-fcol="dragon"]')?.classList.toggle('is-win', w === 'dragon');
    this.q('[data-fcol="tiger"]')?.classList.toggle('is-win', w === 'tiger');

    /* 구역 승·패 */
    const bets = r.bets || [];
    this.$$('[data-bet-type]').forEach((el) => {
      const type = el.dataset.betType;
      const z = bets.find((b) => b.bet_type === type);
      const win = (type === 'dragon' && w === 'dragon') || (type === 'tiger' && w === 'tiger')
        || (type === 'tie' && w === 'tie') || (type === 'suited_tie' && r.suited_tie);
      el.classList.toggle('is-win', !!win);
      el.classList.toggle('is-lose', !win && !!z);
    });
    this.setDealLabel(w === 'tie' ? '무 · 다음 라운드 준비' : `${w === 'dragon' ? '용' : '호'} 승 · 다음 라운드 준비`);
    if (w === 'tie' || r.suited_tie) sound.win();
    else sound.card();

    /* 결과는 최소 2.5초 보여 준 뒤 풀샷으로 복귀 */
    this.shownAt = Date.now();
    clearTimeout(this._fullTimer);
    this._fullTimer = setTimeout(() => this.returnToFullShot(), 2900);
  }

  returnToFullShot() {
    if (this.destroyed) return;
    const root = this.root();
    if (!root) return;
    root.classList.remove('is-deal', 'is-zoom', 'is-lit');
    this.clearStage();
    this.renderRoad();
    if (this.deferred) {
      const d = this.deferred;
      this.deferred = null;
      this.applyLive(d, false);
    }
  }

  applyLive(st, initial) {
    if (!initial && this.shownAt && this.phase === 'result'
        && Date.now() - this.shownAt < 2500) {
      this.deferred = st;
      return;
    }
    super.applyLive(st, initial);
  }

  showResult() { /* 결과는 무대·아레나·도크에 직접 표시한다 */ }
  showSpectatorResult() {}
  clearResult() {}

  destroy() {
    clearTimeout(this._fullTimer);
    super.destroy();
  }
}

/* ============================================================
   🏇 레이스 트랙
   ============================================================ */
/* ============================================================
   🏇 레이스 트랙 (v15 실화면 · CRT · 16비트 픽셀 경마)
   ============================================================ */
class RaceTrackTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      live: true,
      road: false,
      pays: [
        ['우승마 단승', '1.05× ~ 89×'],
        ['환수율 (RTP)', '96.00%'],
        ['경주 구성', '강 2 · 중 2 · 약 2 (50마리 풀)'],
        ['지원 베팅', '단승(Win)만'],
      ],
      rules: [
        'Evolution Race Track 룰입니다. 50마리 중 매 경주 6마리가 출전하고, 우승마 한 마리만 맞히면 됩니다.',
        '출전마는 강한 말 2 · 평균 2 · 약한 말 2로 구성되며, 강한 말일수록 배당이 낮습니다.',
        '말마다 배당이 다르고 경주마다 바뀝니다. 배당은 그 경주에서 계산된 우승 확률에 따라 정해지며 환수율은 96%입니다.',
        '베팅 마감 후 RNG로 우승마가 결정됩니다. 우승마에 건 베팅만 지급되고 나머지는 잃습니다. 복식·연승·플레이스 베팅은 없습니다.',
      ],
      tip: '레이스 트랙은 단승만 지원합니다. 6마리 모두 또는 일부에 동시에 베팅할 수 있습니다.',
      init: (s) => s.initRace(),
      clearStage: (s) => s.clearRace(),
      animate: (s, res) => s.runRace(res),
      resultText: (res) => this.raceResultText(res),
    });
    this.lineup = [];
    this._lineupNo = null;
    this.racing = false;
    this.betMark = {};   // lane -> 마지막에 보여 준 내 베팅
  }

  /* ---------------- 마크업 ---------------- */
  shellHTML() {
    const lanes = [1, 2, 3, 4, 5, 6];
    const card = (l) => `
      <button type="button" class="rct__card is-small-zone" data-bet-type="horse" data-bet-value="${l}" data-bet-label="${l}번마" aria-label="${l}번마 베팅">
        <span class="rct__num ${l % 2 === 0 ? 'c' + l : ''}" style="background:${PX_COLOR[l - 1]}">${l}</span>
        <span class="rct__info">
          <span class="rct__topline"><b class="rct__odds" data-rt-od="${l}">—</b><span class="rct__name" data-rt-name="${l}">—</span></span>
          <span class="rct__meta" data-rt-meta="${l}">내 베팅 —</span>
        </span>
        <span class="betspot" data-betspot></span>
      </button>`;
    return `
    <div class="rct" data-rct>
      <div class="rct__crt">
        <div class="rct__top">
          <a class="rct__back" href="#/lobby" aria-label="로비로 돌아가기">${icons.arrowLeft}</a>
          <span class="rct__btn" aria-hidden="true">○</span>
          <span class="rct__btn" aria-hidden="true">|</span>
          <span class="rct__btn" aria-hidden="true">||</span>
          <span class="rct__bar" aria-hidden="true"><span></span><i data-racebar></i></span>
          <b class="rct__clock" data-clock2>—</b>
        </div>
        <div class="rct__frame">
          <div class="rct__sky"></div>
          <div class="rct__dirt">
            <div class="rct__lanes" data-lanes>
              <span class="rct__start" aria-hidden="true"></span>
              ${lanes.map((l) => `<div class="rct__lane" data-rt-lane="${l}"><span class="rct__runner" data-rt-runner="${l}">${pixelHorse(l)}</span></div>`).join('')}
              <span class="rct__mark" style="left:25%" aria-hidden="true"></span>
              <span class="rct__mark" style="left:50%" aria-hidden="true"></span>
              <span class="rct__mark" style="left:75%" aria-hidden="true"></span>
              <span class="rct__finish" data-finish aria-hidden="true"><i></i></span>
            </div>
          </div>
          <div class="rct__infield">
            <b class="rct__dist">100</b><b class="rct__dist">80</b>
            <div class="rct__tv" data-tv><i></i><span>LIVE CAM</span></div>
            <b class="rct__dist">60</b>
            <div class="rct__crowd" aria-hidden="true"><i></i><i style="background:#3b82f6"></i><i style="background:#eab308"></i><i style="background:#a855f7"></i></div>
            <div class="rct__winner" data-winner aria-live="polite"></div>
          </div>
        </div>
      </div>
      <div class="rct__grid" data-grid aria-label="우승마 베팅">
        ${lanes.map(card).join('')}
      </div>
      ${shotDock(this)}
    </div>`;
  }

  mount(host) {
    this.host = host;
    host.innerHTML = this.shellHTML();
    this.bindShell();
    this.bindZones();
    this.renderTotal();
    this.paintFoot();
    this.startLive();
  }

  initRace() { this.layoutTrack(); this.renderRecent(); }

  /* 와이드 트랙 폭 계산 — 경주 전에도 트랙 길이와 결승선이 보이게 한다 */
  layoutTrack() {
    const wrap = this.q('[data-lanes]');
    const dirt = this.q('.rct__dirt');
    if (!wrap || !dirt) return;
    const viewW = Math.max(200, (dirt.clientWidth || 320) - 20);
    const trackW = Math.max(760, Math.round(viewW * 2.4));
    wrap.style.width = `${trackW}px`;
    this.viewW = viewW;
    this.trackW = trackW;
  }

  applyLive(st, initial) {
    super.applyLive(st, initial);
    const r = st.round || {};
    const data = (r.outcome && r.outcome.horses) ? r.outcome : st.preview;
    if (data?.horses) this.renderLineup(data, r.no);
  }

  /* ---------------- 출전마 · 배당 ---------------- */
  renderLineup(data, roundNo) {
    const horses = (data && data.horses) || [];
    if (!horses.length) return;
    if (this._lineupNo === roundNo && this.lineup.length) return;
    this._lineupNo = roundNo;
    this.lineup = horses;
    horses.forEach((h) => {
      const lane = Number(h.lane);
      const name = this.q(`[data-rt-name="${lane}"]`);
      if (name) name.textContent = h.name;
      const od = this.q(`[data-rt-od="${lane}"]`);
      if (od) od.textContent = this.oddsText(h.mult_x100);
      const btn = this.q(`.rct__card[data-bet-value="${lane}"]`);
      if (btn) btn.dataset.betLabel = `${lane}번마 ${h.name}`;
    });
    this.paintMeta();
  }

  oddsText(multX100) {
    const m = Number(multX100) / 100;
    if (!Number.isFinite(m) || m <= 1) return '—';
    const o = Math.round((m - 1) * 100) / 100;
    return `${Number.isInteger(o) ? o.toFixed(0) : o.toFixed(2).replace(/0$/, '')}:1`;
  }

  paintMeta() {
    [1, 2, 3, 4, 5, 6].forEach((l) => {
      const el = this.q(`[data-rt-meta="${l}"]`);
      if (!el) return;
      const amt = this.bets.get(`horse|${l}`)?.amount || 0;
      el.innerHTML = amt > 0 ? `내 베팅 <b>₩${fmt(amt)}</b>` : '내 베팅 —';
    });
  }

  renderTotal() {
    super.renderTotal();
    this.paintMeta();
    this.paintFoot();
  }

  paintFoot() { paintDockFoot(this); }

  clearRace() {
    this.racing = false;
    this.$$('[data-rt-runner]').forEach((el) => {
      el.style.transform = 'translateX(0)';
      el.classList.remove('is-go');
    });
    const lanes = this.q('[data-lanes]');
    if (lanes) lanes.style.transform = 'translateX(0)';
    this.layoutTrack();
    this.$$('.rct__lane').forEach((el) => el.classList.remove('is-winner'));
    this.$$('.rct__card').forEach((el) => el.classList.remove('is-win', 'is-lose', 'is-picked'));
    const bar = this.q('[data-racebar]');
    if (bar) bar.style.width = '0%';
    const win = this.q('[data-winner]');
    if (win) { win.classList.remove('is-on'); win.textContent = ''; }
    this.q('[data-tv]')?.classList.remove('is-live');
  }

  /* ---------------- 경주 연출 ---------------- */
  /* 트랙은 화면보다 2.4배 넓은 와이드 트랙 — 카메라가 선두마를 따라가며(스크롤)
     말들은 트랙 끝의 흰/검 체크 결승선을 향해 달린다. */
  async runRace(res) {
    const r = res.result || {};
    const horses = (r.horses && r.horses.length) ? r.horses : this.lineup;
    const winner = Number(r.winner_lane);
    if (!horses?.length || this.racing) return;
    this.racing = true;
    const wrap = this.q('[data-lanes]');
    const dirt = this.q('.rct__dirt');
    if (!this.trackW) this.layoutTrack();
    const viewW = this.viewW || Math.max(200, (dirt?.clientWidth || 320) - 20);
    const trackW = this.trackW || Math.max(760, Math.round(viewW * 2.4));
    if (wrap) wrap.style.width = `${trackW}px`;
    const travel = Math.max(160, trackW - 86);      // 결승선 위로 앞발이 들어가게
    const camMax = Math.max(0, trackW - viewW);
    const dur = Math.min(7600, Number(r.race_ms) || 6200);
    const finish = horses.map((h) => {
      if (Number(h.lane) === winner) return 1;
      const p = Math.max(0.01, Math.min(1, (Number(h.prob_bp) || 100) / 10000));
      return Math.min(0.963, 0.58 + (1 - p) * 0.34 + Math.random() * 0.03);
    });
    this.q('[data-tv]')?.classList.add('is-live');
    const bar = this.q('[data-racebar]');
    const beat = new Map();
    await new Promise((done) => {
      const t0 = performance.now();
      const frame = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        if (bar) bar.style.width = `${Math.round(p * 100)}%`;
        const xs = [];
        horses.forEach((h, i) => {
          const el = this.q(`[data-rt-runner="${h.lane}"]`);
          if (!el) { xs.push(0); return; }
          const e = 1 - Math.pow(1 - p, 1.7);
          const wobble = Math.sin(p * 20 + i * 1.9) * 0.008 * (1 - p);
          const x = Math.max(0, Math.min(1, e * finish[i] + wobble));
          xs.push(x);
          el.style.transform = `translateX(${(x * travel).toFixed(1)}px)`;
          if (p > 0.03 && !el.classList.contains('is-go')) el.classList.add('is-go');
          /* 달리는 소리 — 말마다 조금씩 다르게 */
          const k = Math.floor(x * 7);
          if (p > 0.05 && p < 0.96 && beat.get(h.lane) !== k) {
            beat.set(h.lane, k);
            if (Math.random() < 0.06) sound.tick();
          }
        });
        /* 카메라: 선두마를 화면 55% 지점에 계속 두고 트랙을 스크롤 */
        if (wrap) {
          const lead = xs.length ? Math.max(...xs) : 0;
          const cam = Math.min(camMax, Math.max(0, lead * travel - viewW * 0.55));
          wrap.style.transform = `translateX(${(-cam).toFixed(1)}px)`;
        }
        if (p < 1) requestAnimationFrame(frame); else done();
      };
      requestAnimationFrame(frame);
    });
    if (this.destroyed) { this.racing = false; return; }
    this.q(`[data-rt-lane="${winner}"]`)?.classList.add('is-winner');
    this.$$('.rct__card').forEach((btn) => {
      const lane = Number(btn.dataset.betValue);
      const z = (r.bets || []).find((b) => b.bet_type === 'horse' && String(b.value) === String(lane));
      if (lane === winner) btn.classList.add('is-win');
      else if (z) btn.classList.add('is-lose');
    });
    const horse = horses.find((h) => Number(h.lane) === winner);
    const win = this.q('[data-winner]');
    if (win) {
      win.textContent = `${winner}번 ${horse?.name || r.winner_name || ''} 우승`;
      win.classList.add('is-on');
    }
    this.q('[data-tv]')?.classList.remove('is-live');
    sound.win();
    this.racing = false;
    await this.wait(350);
  }

  /* ---------------- 타이머 ---------------- */
  tickLive() {
    super.tickLive();
    const el = this.q('[data-clock2]');
    if (!el) return;
    if (this.phase !== 'betting' || !this.deadline) { el.textContent = '—'; el.classList.add('is-off'); return; }
    el.classList.remove('is-off');
    const left = Math.max(0, (this.deadline - this.serverNow()) / 1000);
    el.textContent = `${Math.ceil(left)}s`;
    el.classList.toggle('is-closing', left <= 4);
  }

  winTag(outcome) {
    if (outcome?.winner_lane) return ['p', `#${outcome.winner_lane}`];
    return ['x', '·'];
  }

  shortOutcome(outcome) {
    if (outcome?.winner_lane) return String(outcome.winner_lane);
    return '·';
  }

  renderRecent() {
    super.renderRecent();
    const host = this.q('[data-rt-recent]');
    if (!host) return;
    const rows = (this.shared || []).filter((h) => h.outcome?.winner_lane).slice(-8).reverse();
    if (!rows.length) { host.innerHTML = '<span class="rt__recent-wait">최근 우승</span>'; return; }
    host.innerHTML = rows.map((h) => {
      const o = h.outcome;
      const horse = (o.horses || []).find((x) => Number(x.lane) === Number(o.winner_lane));
      return `<span class="rt__w" title="${esc(horse?.name || '')} 우승"><b>${esc(o.winner_lane)}</b><i>${esc((horse?.name || '').slice(0, 7))}</i></span>`;
    }).join('');
  }

  labelFor(type) {
    if (type === 'horse') return '우승마';
    return super.labelFor(type);
  }

  raceResultText(res) {
    const r = res.result || {};
    const horse = (r.horses || []).find((h) => Number(h.lane) === Number(r.winner_lane));
    return `${r.winner_lane}번 ${horse?.name || r.winner_name || ''} 우승${horse ? ` · ${(horse.mult_x100 / 100).toFixed(2)}×` : ''}`;
  }
}


/* ============================================================
   그래프 게임 (crash)
   ============================================================ */
const CRASH_RATE = 0.00042;      // 서버와 같은 성장률(1ms 당) — m(t) = exp(rate·t)
const CRASH_MAX = 500;
const crashM = (ms) => Math.min(CRASH_MAX, Math.exp(CRASH_RATE * Math.max(0, ms)));

class CrashTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false,
      hideSide: true,        // v32 — 오른쪽 '최근 결과'·'베팅 안내' 카드 없이 무대만
      compactResult: true,   // v32 — 결과는 무대를 덮지 않는 얇은 인라인 배너
      actionLabel: 'BET · 라운드 시작',
      pays: [
        ['캐시아웃', '베팅 × 배율'],
        ['즉시 종료(1.00×)', '3%'],
        ['최대 배율', `${CRASH_MAX}.00×`],
        ['환수율(RTP)', '97.00%'],
      ],
      rules: [
        '베팅을 걸고 라운드를 시작하면 배율이 1.00× 부터 실시간으로 오르는 그래프가 그려집니다.',
        '자동 캐시아웃 배율을 정해 두거나, 오르는 중에 캐시아웃을 누르면 서버가 그 시점 배율로 베팅 × 배율을 지급합니다.',
        '배율은 3% 확률로 1.00×에서 즉시 터지고, 그 외에는 P(배율 ≥ x) = 0.97 / x 분포로 최대 500×까지 오릅니다.',
        '캐시아웃하지 못하고 그래프가 터지면 그 라운드는 패배(0 지급)로 마감됩니다.',
      ],
      tip: '배율·충돌 시점은 서버가 만들고 검증합니다. 화면의 배율은 서버 라운드 시간 기준입니다.',
      stage: () => this.stageHTML(),
      init: (s) => s.initCrash(),
      clearStage: (s) => s.clearCrash(),
      action: (s) => s.startCrash(),
      resultText: (res) => this.crashResultText(res),
    });
    this.crash = null;        // 진행 중 라운드
    this.crashPts = [];
    this.cashing = false;
    this.crashHist = [];
  }

  stageHTML() {
    return `
    <div class="cr2" data-crash>
      <div class="cr2__top">
        <span class="cr2__brand">CRASH · GRAPH</span>
        <div class="cr2__hist" data-cr-hist aria-label="최근 크래시 배율"><span class="cr2__hint">최근 기록…</span></div>
      </div>
      <div class="cr2__plot">
        <canvas class="cr2__cv" data-cr-cv aria-label="배율 그래프"></canvas>
        <div class="cr2__read">
          <b data-cr-mult>1.00<em>×</em></b>
          <span data-cr-state>베팅 후 라운드를 시작하세요</span>
        </div>
      </div>
      <div class="cr2__bot">
        <button type="button" class="cr2__zone" data-bet-type="bet" data-bet-label="그래프 베팅" aria-label="그래프 베팅">
          <span class="cr2__zlab">BET</span><span class="betspot" data-betspot></span>
        </button>
        <label class="cr2__auto">
          <input type="checkbox" data-cr-autoon aria-label="자동 캐시아웃 사용">
          <span>자동</span>
          <input type="number" data-cr-autox value="2.00" min="1.01" max="500" step="0.01" inputmode="decimal" aria-label="자동 캐시아웃 배율">
          <b>×</b>
        </label>
        <button type="button" class="cr2__cash" data-cr-cash disabled>
          <span>캐시아웃</span><b data-cr-cashx>—</b>
        </button>
      </div>
    </div>`;
  }

  /* ---------------- 초기화 ---------------- */
  initCrash() {
    this.q('[data-cr-cash]')?.addEventListener('click', () => this.cashoutCrash());
    this.q('[data-cr-autox]')?.addEventListener('change', () => this.paintCashBtn());
    this._onResize = () => { this.drawCrash(); this.paintCrashHistory(); };
    window.addEventListener('resize', this._onResize);
    this.loadCrashHistory();
    this.resetCrashIdle();
    this.resumeCrash();
  }

  async loadCrashHistory() {
    try {
      const { history } = await api.history(30, 'crash');
      this.crashHist = (history || [])
        .map((h) => Number(h.result_summary?.crash_x))
        .filter((x) => Number.isFinite(x) && x > 0)
        .slice(0, 8);
    } catch { this.crashHist = []; }
    this.paintCrashHistory();
  }

  /* 상단 최근 배율 — 최신 기록만, 화면 폭에 들어가는 만큼만 보여 준다 */
  paintCrashHistory() {
    const host = this.q('[data-cr-hist]');
    if (!host) return;
    if (!this.crashHist.length) { host.innerHTML = '<span class="cr2__hint">최근 기록 없음</span>'; return; }
    /* 최신 6개를 오래된 → 최신 순(왼쪽 → 오른쪽)으로 */
    host.innerHTML = this.crashHist.slice(0, 6).reverse().map((x) => {
      const c = x >= 10 ? 'is-hot' : x >= 2 ? 'is-mid' : 'is-low';
      return `<span class="cr2__hpill ${c}">${x.toFixed(2)}×</span>`;
    }).join('');
    /* 넘치면 오래된 것부터 잘라 낸다(화면 밖으로 나가지 않게) */
    const fit = () => {
      if (!host.isConnected) return;
      const avail = host.clientWidth;
      const gap = 4;
      const pills = [...host.children];
      const width = () => pills.reduce((n, p, i) => n + p.getBoundingClientRect().width + (i ? gap : 0), 0);
      while (pills.length > 1 && width() > avail + 0.5) pills.shift().remove();
    };
    fit();
    if (!host.children.length && this.crashHist.length) {
      host.innerHTML = `<span class="cr2__hpill ${this.crashHist[0] >= 10 ? 'is-hot' : this.crashHist[0] >= 2 ? 'is-mid' : 'is-low'}">${this.crashHist[0].toFixed(2)}×</span>`;
    }
  }

  resetCrashIdle() {
    this.crashPts = [{ t: 0, m: 1 }];
    this.paintMult(1);
    const st = this.q('[data-cr-state]');
    if (st) st.textContent = '베팅 후 라운드를 시작하세요';
    this.q('[data-crash]')?.classList.remove('is-run', 'is-win', 'is-lost', 'is-over');
    this.drawCrash();
    this.paintCashBtn();
  }

  /* ---------------- 진행 중 라운드 복원 ---------------- */
  async resumeCrash() {
    try {
      const out = await api.crashActive();
      if (this.destroyed || !out?.round) return;
      const r = out.round;
      if (this.phase !== 'betting') return;
      this.phase = 'playing';
      this.clearBets(false);
      const me = await api.me().catch(() => null);
      if (me?.wallet) this.syncBalance(me.wallet.balance);
      this.beginCrashRound({ session_id: r.session_id, bet: r.bet, started_at: r.started_at, server_now: r.server_now, rate: r.rate });
    } catch { /* 복원 실패는 조용히 */ }
  }

  /* ---------------- 라운드 ---------------- */
  async startCrash() {
    if (this.phase !== 'betting' || this.crash) return;
    const total = this.totalBet();
    if (!total) { toast('베팅 금액을 올려 주세요.', { type: 'err' }); return; }
    if (total < this.min) { toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    this.captureBets();
    this.phase = 'playing';
    this.clearResult();
    const btn = this.q('[data-action]');
    if (btn) btn.disabled = true;
    try {
      const res = await api.crashStart(total, randKey('evo-crash'));
      if (this.destroyed) return;
      this.syncBalance(res.balance);
      this.beginCrashRound(res);
    } catch (err) {
      if (this.destroyed) return;
      if (err.isAuth) return this.ctx.onAuthError();
      if (err.code === 'round_active' && err.body?.session_id) {
        api.me().then((m) => this.syncBalance(m?.wallet?.balance)).catch(() => {});
        this.beginCrashRound(err.body);
        return;
      }
      toast(err.message, { type: 'err' });
      this.phase = 'betting';
      this.enterBetting();
    }
  }

  beginCrashRound(res) {
    const startedMs = new Date(res.started_at).getTime();
    const offset = new Date(res.server_now || new Date()).getTime() - Date.now();
    this.crash = {
      sid: res.session_id, bet: Number(res.bet) || 0, startedMs,
      rate: Number(res.rate) || CRASH_RATE, offset,
    };
    this.cashing = false;
    this.crashPts = [{ t: Math.max(0, Date.now() + offset - startedMs), m: 1 }];
    this.phase = 'playing';
    this.setStatus('PLAYING', '그래프가 오르고 있습니다');
    this.q('[data-crash]')?.classList.add('is-run');
    const st = this.q('[data-cr-state]');
    if (st) st.textContent = '캐시아웃을 누르면 그 배율로 지급됩니다';
    this.paintCashBtn();
    this.startCrashTicker();
    this.pollCrash();
  }

  elapsedMs() {
    if (!this.crash) return 0;
    return Math.max(0, Date.now() + this.crash.offset - this.crash.startedMs);
  }

  currentMult() {
    return this.crash && this.crash.finalX ? this.crash.finalX : crashM(this.elapsedMs());
  }

  startCrashTicker() {
    clearInterval(this.crashTick);
    this.crashTick = setInterval(() => {
      if (this.destroyed || !this.crash || this.crash.finalX) return;
      const t = this.elapsedMs();
      const m = crashM(t);
      this.crashPts.push({ t, m });
      if (this.crashPts.length > 1200) this.crashPts.splice(0, 200);
      this.paintMult(m);
      this.drawCrash();
      this.paintCashBtn();
      /* 자동 캐시아웃 */
      const auto = this.q('[data-cr-autoon]');
      const x = Number(this.q('[data-cr-autox]')?.value);
      if (auto?.checked && Number.isFinite(x) && x >= 1.01 && m >= x && !this.cashing) this.cashoutCrash();
    }, 50);
  }

  stopCrashTicker() {
    clearInterval(this.crashTick);
    clearTimeout(this.crashPoll);
  }

  async pollCrash() {
    if (!this.crash) return;
    this.crashPoll = setTimeout(() => this.pollCrash(), 320);
    if (this.crash.finalX) return;
    try {
      const out = await api.crashActive();
      if (this.destroyed || !this.crash || this.crash.finalX) return;
      if (!out?.round) await this.crashLost();
    } catch { /* 다음 폴링에서 재시도 */ }
  }

  paintMult(m) {
    const el = this.q('[data-cr-mult]');
    if (el) el.innerHTML = `${m.toFixed(2)}<em>×</em>`;
  }

  paintCashBtn() {
    const btn = this.q('[data-cr-cash]');
    const val = this.q('[data-cr-cashx]');
    if (!btn) return;
    const live = !!this.crash && !this.crash.finalX;
    btn.disabled = !live || this.cashing || this.phase !== 'playing';
    btn.classList.toggle('is-live', live);
    if (val) val.textContent = live ? `${this.currentMult().toFixed(2)}×` : '—';
  }

  /* 캐시아웃 */
  async cashoutCrash() {
    const c = this.crash;
    if (!c || c.finalX || this.cashing) return;
    this.cashing = true;
    const claim = Math.max(1, Math.floor(this.currentMult() * 100) / 100);
    const btn = this.q('[data-cr-cash]');
    if (btn) btn.disabled = true;
    try {
      const res = await api.crashCashout(c.sid, claim);
      c.finalX = Number(res.cashout_x) || claim;
      this.stopCrashTicker();
      this.syncBalance(res.balance);
      this.showCrashOver(c.finalX, true, res.payout);
      this.paintFinalPoint(c.finalX);
      this.paintMult(c.finalX);
      this.paintCashBtn();
      this.crashHist = [Number(res.crash_x) || c.finalX, ...this.crashHist].slice(0, 12);
      this.paintCrashHistory();
      this.settleCrash({ bet: res.bet, payout: res.payout, net: res.net, balance: res.balance, result: res.result });
    } catch (err) {
      if (this.destroyed) return;
      if (err.isAuth) return this.ctx.onAuthError();
      if (err.code === 'crashed' || err.code === 'round_finished') {
        const x = Number(err.body?.crash_x ?? err.body?.result?.crash_x ?? this.currentMult());
        c.finalX = x;
        this.stopCrashTicker();
        this.showCrashOver(x, false);
        this.paintFinalPoint(x);
        this.paintMult(x);
        this.paintCashBtn();
        if (Number.isFinite(Number(err.body?.balance))) this.syncBalance(Number(err.body.balance));
        this.crashHist = [x, ...this.crashHist].slice(0, 12);
        this.paintCrashHistory();
        this.settleCrash({
          bet: c.bet, payout: 0, net: -c.bet, balance: this.ctx.balance(),
          result: err.body?.result || { game: 'crash', crash_x: x, won: false },
        });
        return;
      }
      toast(err.message, { type: 'err' });
      this.cashing = false;
      this.paintCashBtn();
    }
  }

  /* 터짐 — 폴링이 알려 주면 마감 */
  async crashLost() {
    const c = this.crash;
    if (!c || c.finalX) return;
    this.cashing = true;
    c.finalX = this.currentMult();
    this.stopCrashTicker();
    let fin = null;
    try { fin = await api.crashFinish(c.sid); } catch { /* 기록은 다음 폴링에서 */ }
    const x = Number(fin?.result?.crash_x ?? c.finalX);
    c.finalX = x;
    this.showCrashOver(x, false);
    this.paintFinalPoint(x);
    this.paintMult(x);
    this.paintCashBtn();
    if (Number.isFinite(Number(fin?.balance))) this.syncBalance(Number(fin.balance));
    this.crashHist = [x, ...this.crashHist].slice(0, 12);
    this.paintCrashHistory();
    this.settleCrash({
      bet: c.bet, payout: 0, net: -c.bet, balance: this.ctx.balance(),
      result: fin?.result || { game: 'crash', crash_x: x, won: false },
    });
  }

  paintFinalPoint(x) {
    /* 폴링이 늦어 클라이언트 배율이 충돌 배율보다 먼저 올라간 경우 — 넘긴 꼬리를 잘라 내고
       서버가 알려 준 배율·시점에서 곡선이 끝나게 한다(터진 뒤 선이 다시 내려가는 현상 방지) */
    while (this.crashPts.length > 1 && this.crashPts[this.crashPts.length - 1].m > x) this.crashPts.pop();
    const rate = this.crash?.rate || CRASH_RATE;
    const tEnd = Math.max(0, Math.log(Math.max(1, x)) / rate);
    this.crashPts.push({ t: tEnd, m: x });
    this.drawCrash(true);
  }

  showCrashOver(x, won, payout = 0) {
    /* v32 — 그래프·카드를 덮는 전체 오버레이 대신, 배율 표시와 상태 줄만 바꾼다 */
    const box = this.q('[data-crash]');
    box?.classList.add('is-over');
    box?.classList.remove('is-run');
    box?.classList.add(won ? 'is-win' : 'is-lost');
    const st = this.q('[data-cr-state]');
    if (st) {
      st.textContent = won
        ? `캐시아웃 ${x.toFixed(2)}× · +₩${fmt(payout)} 지급`
        : `${x.toFixed(2)}× 에서 터졌습니다`;
    }
    this.paintMult(x);
  }

  async settleCrash(res) {
    this.showResult(res);
    this.pushRecent(res);
    this.phase = 'result';
    this.setStatus(Number(res.net) > 0 ? 'WIN' : 'NO WIN', '');
    await this.wait(2300);
    if (this.destroyed) return;
    this.crash = null;
    this.cashing = false;
    this.clearBets(false);
    this.clearStage();
    this.enterBetting();
  }

  clearCrash() {
    this.stopCrashTicker();
    this.crash = null;
    this.cashing = false;
    this.resetCrashIdle();
  }

  /* ---------------- 그래프 ---------------- */
  resizeCrashCanvas() {
    const cv = this.q('[data-cr-cv]');
    if (!cv) return null;
    const box = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(140, Math.round(box.width));
    const h = Math.max(100, Math.round(box.height));
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }

  drawCrash(final = false) {
    const ctx = this.resizeCrashCanvas();
    if (!ctx) return;
    const { g, w, h } = ctx;
    const pts = this.crashPts.length ? this.crashPts : [{ t: 0, m: 1 }];
    const last = pts[pts.length - 1];
    const cur = Math.max(1, last.m);
    const curT = Math.max(0, last.t);
    const span = Math.max(1600, curT * 1.12);
    const top = Math.max(2, Math.min(CRASH_MAX, Math.max(cur * 1.45, 2)));
    const padL = 36, padR = 12, padT = 12, padB = 18;
    const X = (t) => padL + (w - padL - padR) * Math.min(1, t / span);
    const Y = (m) => h - padB - (h - padT - padB) * (Math.log(Math.max(1, m)) / Math.log(top));

    g.clearRect(0, 0, w, h);
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0B1622');
    bg.addColorStop(1, '#060A11');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    /* 가로 그리드 + 배율 눈금 */
    g.font = '600 9px system-ui, -apple-system, sans-serif';
    g.textAlign = 'left';
    [1, 1.5, 2, 3, 5, 10, 20, 50, 100, 200, 500].filter((m) => m <= top * 1.02).forEach((m) => {
      const y = Y(m);
      g.strokeStyle = m === 1 ? 'rgba(148,163,184,.34)' : 'rgba(148,163,184,.14)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
      g.fillStyle = 'rgba(148,163,184,.85)';
      g.fillText(`${m}×`, 3, y + 3);
    });

    /* 곡선 */
    const box = this.q('[data-crash]');
    const lost = !!box?.classList.contains('is-lost');
    const won = !!box?.classList.contains('is-win');
    const stroke = won ? '#34D399' : lost ? '#F43F5E' : '#22D3EE';
    const fillTop = won ? 'rgba(52,211,153,.34)' : lost ? 'rgba(244,63,94,.32)' : 'rgba(34,211,238,.30)';
    const path = () => {
      g.beginPath();
      g.moveTo(X(pts[0].t), Y(pts[0].m));
      for (let i = 1; i < pts.length; i += 1) g.lineTo(X(pts[i].t), Y(pts[i].m));
    };

    /* 면 채우기 */
    const grad = g.createLinearGradient(0, padT, 0, h - padB);
    grad.addColorStop(0, fillTop);
    grad.addColorStop(1, 'rgba(34,211,238,0)');
    path();
    g.lineTo(X(curT), h - padB);
    g.lineTo(X(pts[0].t), h - padB);
    g.closePath();
    g.fillStyle = grad;
    g.fill();

    path();
    g.strokeStyle = stroke;
    g.lineWidth = 2.6;
    g.lineJoin = 'round';
    g.shadowColor = stroke;
    g.shadowBlur = 12;
    g.stroke();
    g.shadowBlur = 0;

    /* 현재 점 */
    const px = X(curT), py = Y(cur);
    g.beginPath();
    g.arc(px, py, final ? 5.5 : 4.2, 0, Math.PI * 2);
    g.fillStyle = '#FFFFFF';
    g.shadowColor = stroke; g.shadowBlur = 14;
    g.fill();
    g.shadowBlur = 0;
  }

  crashResultText(res) {
    const r = res.result || {};
    const x = Number(r.cashout_x || r.crash_x || 0);
    if (r.won) return `캐시아웃 ${x.toFixed(2)}× · 지급 ₩${fmt(res.payout)}`;
    return `${Number(r.crash_x || x).toFixed(2)}× 에서 터짐`;
  }

  destroy() {
    this.stopCrashTicker();
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    super.destroy();
  }
}

/* ============================================================
   하이로우 (hilo)
   ============================================================ */
const HILO_RANK = (c) => (c === 13 ? 1 : c + 1);       // 1..13 카드값 → 52장 랭크(2..A)
const HILO_SUIT = (c) => ['s', 'h', 'd', 'c'][(Number(c) || 0) % 4];
const hiloModeOf = (card, pick) => (pick === 'hi'
  ? (card === 13 ? 'same' : card === 1 ? 'higher' : 'higher_or_same')
  : (card === 1 ? 'same' : card === 13 ? 'lower' : 'lower_or_same'));
const hiloP = (card, mode) => ({
  same: 1 / 13, higher: (13 - card) / 13, lower: (card - 1) / 13,
  higher_or_same: (14 - card) / 13, lower_or_same: card / 13,
}[mode] || 1);
const HILO_LABEL = {
  same: '같음', higher: '높음', lower: '낮음',
  higher_or_same: '높음 또는 같음', lower_or_same: '낮음 또는 같음',
};

class HiLoTable extends TableBase {
  constructor(ctx, game) {
    super(ctx, game, {
      auto: false,
      hideSide: true,        // v32 — 오른쪽 '최근 결과'·'베팅 안내' 카드 없이 무대만
      compactResult: true,   // v32 — 결과는 카드·버튼을 덮지 않는 얇은 인라인 배너
      actionLabel: 'PLAY · 베팅 시작',
      pays: [['높음/같음 · 낮음/같음', '0.97 ÷ 확률'], ['같음(2 또는 A)', '약 12.61×'], ['연승', '배당 누적'], ['환수율(RTP)', '97.00%']],
      rules: [
        '카드 서열은 2(낮음) < 3 < … < 10 < J < Q < K < A(높음) 이고, 매 카드 새 52장 덱 기준 확률로 뽑습니다.',
        '베팅 전에는 기준 카드를 새로고침(건너뛰기)할 수 있습니다. PLAY 로 베팅하면 그 카드로 라운드가 시작됩니다.',
        '높음 또는 같음 / 낮음 또는 같음 중 하나를 고르고, 다음 카드가 그 범위에 들면 누적 배당이 늘어납니다.',
        '기준 카드가 2이면 같음/높음, A이면 낮음/같음으로 버튼이 바뀝니다. 틀리면 그 라운드는 종료(패배)됩니다.',
        '언제든 상금 받기로 누적 상금(베팅 × 누적 배당)을 확정할 수 있습니다.',
      ],
      tip: '배당·카드·정산은 모두 서버가 계산합니다. 각 단계 배당은 0.97 ÷ 확률입니다.',
      stage: () => this.stageHTML(),
      init: (s) => s.initHiLo(),
      clearStage: (s) => s.clearHiLo(),
      action: (s) => s.startHiLo(),
      resultText: (res) => this.hiloResultText(res),
    });
    this.peek = null;      // {id, card}
    this.hilo = null;      // 진행 중 라운드
    this.hiloSteps = [];
    this.hiloBusy = false;
  }

  stageHTML() {
    return `
    <div class="hl2" data-hilo>
      <div class="hl2__top">
        <span class="hl2__brand">HI-LO · FIRST PERSON</span>
        <div class="hl2__rail" data-hl-rail aria-label="카드 기록"></div>
      </div>
      <div class="hl2__main">
        <div class="hl2__left">
          <div class="hl2__card" data-hl-card></div>
          <button type="button" class="hl2__skip" data-hl-skip>기준 카드 새로고침</button>
          <button type="button" class="hl2__zone" data-bet-type="bet" data-bet-label="하이로우 베팅" aria-label="하이로우 베팅">
            <span>BET</span><span class="betspot" data-betspot></span>
          </button>
        </div>
        <div class="hl2__right">
          <div class="hl2__prize">
            <span>누적 상금</span>
            <b data-hl-prize>₩0</b>
            <em data-hl-mult>×1.00</em>
          </div>
          <div class="hl2__opts">
            <button type="button" class="hl2__opt hl2__opt--lo" data-hl-pick="lo" disabled>
              <span data-hl-lolab>낮음 또는 같음</span>
              <b data-hl-loodd>—</b>
              <em data-hl-lop>—</em>
            </button>
            <button type="button" class="hl2__opt hl2__opt--hi" data-hl-pick="hi" disabled>
              <span data-hl-hilab>높음 또는 같음</span>
              <b data-hl-hiodd>—</b>
              <em data-hl-hip>—</em>
            </button>
          </div>
          <button type="button" class="hl2__cash" data-hl-cash disabled>
            <span>상금 받기</span><b data-hl-cashv>—</b>
          </button>
          <p class="hl2__msg" data-hl-msg>기준 카드를 확인하고 베팅한 뒤 PLAY 를 누르세요</p>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 초기화 ---------------- */
  initHiLo() {
    this.$$('[data-hl-pick]').forEach((b) => b.addEventListener('click', () => this.pickHiLo(b.dataset.hlPick)));
    this.q('[data-hl-cash]')?.addEventListener('click', () => this.cashoutHiLo());
    this.q('[data-hl-skip]')?.addEventListener('click', () => this.refreshPeek());
    this.renderHiloOpts(null);
    this.refreshPeek();
    this.resumeHiLo();
  }

  async refreshPeek() {
    if (this.hilo) return;
    const btn = this.q('[data-hl-skip]');
    if (btn) btn.disabled = true;
    try {
      const pk = await api.hiloPeek();
      if (this.destroyed) return;
      this.peek = { id: pk.peek_id, card: Number(pk.card) };
      this.renderHiloCard(this.peek.card, true);
      this.renderHiloOpts(this.peek.card);
      this.paintHiloPrize();
      sound.card();
    } catch (err) {
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async resumeHiLo() {
    try {
      const out = await api.hiloActive();
      if (this.destroyed || !out?.round) return;
      const r = out.round;
      if (this.phase !== 'betting') return;
      this.phase = 'playing';
      this.clearBets(false);
      const me = await api.me().catch(() => null);
      if (me?.wallet) this.syncBalance(me.wallet.balance);
      this.applyHiLoRound({ session_id: r.session_id, bet: r.bet, card: r.card, mult: r.mult, prize: r.prize, steps: r.steps });
    } catch { /* 복원 실패는 무시 */ }
  }

  renderHiloCard(card, flip = false) {
    const host = this.q('[data-hl-card]');
    if (!host) return;
    if (!card) { host.innerHTML = '<span class="hl2__cardback"></span>'; return; }
    host.innerHTML = realCard(HILO_RANK(card), HILO_SUIT(card), { cw: 82, flip: false, rankScale: 1.2 });
    if (flip) {
      host.classList.remove('is-deal');
      void host.offsetWidth;
      host.classList.add('is-deal');
    }
  }

  renderHiloRail() {
    const host = this.q('[data-hl-rail]');
    if (!host) return;
    const cards = this.hiloSteps.map((s) => Number(s.to));
    const base = this.hilo?.base || (this.hiloSteps.length ? Number(this.hiloSteps[0].from) : null);
    const all = base ? [Number(base), ...cards] : cards;
    if (!all.length) { host.innerHTML = '<span class="hl2__hint">기준 카드</span>'; return; }
    host.innerHTML = all.slice(-8)
      .map((c, i) => `<span class="hl2__mcard${i === 0 && base ? ' is-base' : ''}">${rankLabel(HILO_RANK(c))}</span>`).join('');
  }

  renderHiloOpts(card) {
    const hiLab = this.q('[data-hl-hilab]');
    const loLab = this.q('[data-hl-lolab]');
    const hiOdd = this.q('[data-hl-hiodd]');
    const loOdd = this.q('[data-hl-loodd]');
    const hiP = this.q('[data-hl-hip]');
    const loP = this.q('[data-hl-lop]');
    const hiBtn = this.q('[data-hl-pick="hi"]');
    const loBtn = this.q('[data-hl-pick="lo"]');
    if (!hiLab) return;
    if (!card) {
      hiLab.textContent = '높음 또는 같음'; loLab.textContent = '낮음 또는 같음';
      hiOdd.textContent = '—'; loOdd.textContent = '—';
      hiP.textContent = '확률 —'; loP.textContent = '확률 —';
      hiBtn.disabled = true; loBtn.disabled = true;
      return;
    }
    const hiMode = hiloModeOf(card, 'hi');
    const loMode = hiloModeOf(card, 'lo');
    const fmtOdds = (m) => `×${(0.97 / m).toFixed(2)}`;
    hiLab.textContent = HILO_LABEL[hiMode];
    loLab.textContent = HILO_LABEL[loMode];
    hiOdd.textContent = fmtOdds(hiloP(card, hiMode));
    loOdd.textContent = fmtOdds(hiloP(card, loMode));
    hiP.textContent = `확률 ${(hiloP(card, hiMode) * 100).toFixed(1)}%`;
    loP.textContent = `확률 ${(hiloP(card, loMode) * 100).toFixed(1)}%`;
    const live = !!this.hilo && !this.hiloBusy;
    hiBtn.disabled = !live;
    loBtn.disabled = !live;
  }

  paintHiloPrize() {
    const prize = this.q('[data-hl-prize]');
    const mult = this.q('[data-hl-mult]');
    const cash = this.q('[data-hl-cash]');
    const cashv = this.q('[data-hl-cashv]');
    const val = this.hilo ? Math.floor(Number(this.hilo.bet) * Number(this.hilo.mult)) : 0;
    if (prize) prize.textContent = `₩${fmt(val)}`;
    if (mult) mult.textContent = `×${this.hilo ? Number(this.hilo.mult).toFixed(2) : '1.00'}`;
    const canCash = !!this.hilo && this.hiloSteps.length > 0 && !this.hiloBusy;
    if (cash) cash.disabled = !canCash;
    if (cashv) cashv.textContent = canCash ? `₩${fmt(val)}` : '—';
  }

  setHiloMsg(text) {
    const el = this.q('[data-hl-msg]');
    if (el) el.textContent = text;
  }

  /* ---------------- 라운드 ---------------- */
  async startHiLo() {
    if (this.phase !== 'betting' || this.hilo) return;
    const total = this.totalBet();
    if (!total) { toast('베팅 금액을 올려 주세요.', { type: 'err' }); return; }
    if (total < this.min) { toast(`최소 베팅은 ${fmt(this.min)} 칩입니다.`, { type: 'err' }); return; }
    if (total > this.ctx.balance()) { toast('보유 칩이 부족합니다.', { type: 'err' }); return; }
    if (!this.peek) { await this.refreshPeek(); }
    this.captureBets();
    this.phase = 'playing';
    this.clearResult();
    const btn = this.q('[data-action]');
    if (btn) btn.disabled = true;
    try {
      const res = await api.hiloStart(total, randKey('evo-hilo'), this.peek?.id);
      if (this.destroyed) return;
      this.syncBalance(res.balance);
      this.peek = null;
      this.applyHiLoRound(res);
    } catch (err) {
      if (this.destroyed) return;
      if (err.isAuth) return this.ctx.onAuthError();
      if (err.code === 'round_active' && err.body?.session_id) {
        api.me().then((m) => this.syncBalance(m?.wallet?.balance)).catch(() => {});
        this.applyHiLoRound({ ...err.body, session_id: err.body.session_id });
        return;
      }
      toast(err.message, { type: 'err' });
      this.phase = 'betting';
      this.enterBetting();
      this.renderHiloOpts(this.peek?.card ?? null);
    }
  }

  applyHiLoRound(res) {
    const base = Number(res.base ?? (Array.isArray(res.steps) && res.steps.length ? res.steps[0].from : res.card));
    this.hilo = {
      sid: res.session_id, bet: Number(res.bet) || 0, card: Number(res.card),
      base: Number.isFinite(base) ? base : null, mult: Number(res.mult) || 1,
    };
    this.hiloSteps = Array.isArray(res.steps) ? res.steps : [];
    this.hiloBusy = false;
    this.phase = 'playing';
    this.setStatus('PLAYING', '다음 카드를 고르세요');
    const skip = this.q('[data-hl-skip]');
    if (skip) skip.disabled = true;
    this.renderHiloCard(this.hilo.card, true);
    this.renderHiloRail();
    this.renderHiloOpts(this.hilo.card);
    this.paintHiloPrize();
    this.setHiloMsg(`현재 ${rankLabel(HILO_RANK(this.hilo.card))} · 높음/낮음을 고르세요`);
  }

  async pickHiLo(pick) {
    if (!this.hilo || this.hiloBusy) return;
    this.hiloBusy = true;
    this.renderHiloOpts(this.hilo.card);
    this.paintHiloPrize();
    try {
      const out = await api.hiloPick(this.hilo.sid, pick);
      if (this.destroyed) return;
      this.syncBalance(out.balance);
      if (!out.win) {
        this.hilo.card = Number(out.card);
        this.hilo.mult = 0;
        this.hiloBusy = true;
        this.hiloSteps = Array.isArray(out.steps) ? out.steps : this.hiloSteps;
        this.renderHiloCard(Number(out.card), true);
        this.renderHiloRail();
        this.renderHiloOpts(Number(out.card));
        this.paintHiloPrize();
        this.setHiloMsg(`${rankLabel(HILO_RANK(Number(out.card)))} — 빗나갔습니다. 라운드 종료.`);
        sound.card();
        this.settleHiLo({ bet: out.bet, payout: 0, net: out.net, balance: out.balance, result: out.result }, false);
        return;
      }
      this.hilo.card = Number(out.card);
      this.hilo.mult = Number(out.mult) || 1;
      this.hiloSteps = Array.isArray(out.steps) ? out.steps : this.hiloSteps;
      this.hiloBusy = false;
      this.renderHiloCard(this.hilo.card, true);
      this.renderHiloRail();
      this.renderHiloOpts(this.hilo.card);
      this.paintHiloPrize();
      this.setHiloMsg(`적중! ${rankLabel(HILO_RANK(this.hilo.card))} · ×${this.hilo.mult.toFixed(2)} — 계속하거나 상금을 받으세요`);
      sound.card();
      sound.win(1, 1);
    } catch (err) {
      if (this.destroyed) return;
      if (err.isAuth) return this.ctx.onAuthError();
      if (err.code === 'round_finished') {
        this.settleHiLo({ bet: this.hilo.bet, payout: 0, net: -this.hilo.bet, balance: this.ctx.balance(), result: err.body?.result }, false);
        return;
      }
      toast(err.message, { type: 'err' });
      this.hiloBusy = false;
      this.renderHiloOpts(this.hilo.card);
      this.paintHiloPrize();
    }
  }

  async cashoutHiLo() {
    if (!this.hilo || this.hiloBusy || !this.hiloSteps.length) return;
    this.hiloBusy = true;
    this.paintHiloPrize();
    this.renderHiloOpts(this.hilo.card);
    try {
      const out = await api.hiloCashout(this.hilo.sid);
      if (this.destroyed) return;
      this.syncBalance(out.balance);
      this.hilo.mult = Number(out.mult) || this.hilo.mult;
      this.paintHiloPrize();
      this.setHiloMsg(`상금 ₩${fmt(out.payout)} 확정 (×${Number(out.mult).toFixed(2)})`);
      this.hiloBusy = true;
      this.settleHiLo({ bet: out.bet, payout: out.payout, net: out.net, balance: out.balance, result: out.result }, true);
    } catch (err) {
      if (this.destroyed) return;
      if (err.isAuth) return this.ctx.onAuthError();
      toast(err.message, { type: 'err' });
      this.hiloBusy = false;
      this.paintHiloPrize();
      this.renderHiloOpts(this.hilo.card);
    }
  }

  async settleHiLo(res, won) {
    this.showResult(res);
    this.pushRecent(res);
    this.phase = 'result';
    this.setStatus(won ? 'WIN' : 'NO WIN', '');
    this.hiloBusy = true;
    this.renderHiloOpts(null);
    await this.wait(2100);
    if (this.destroyed) return;
    this.hilo = null;
    this.hiloSteps = [];
    this.hiloBusy = false;
    this.clearBets(false);
    this.clearStage();
    this.enterBetting();
    this.refreshPeek();
  }

  clearHiLo() {
    this.hilo = null;
    this.hiloSteps = [];
    this.hiloBusy = false;
    this.hiloSteps = [];
    this.renderHiloRail();
    this.renderHiloOpts(this.peek?.card ?? null);
    this.paintHiloPrize();
    const skip = this.q('[data-hl-skip]');
    if (skip) skip.disabled = false;
    if (this.peek?.card) this.renderHiloCard(this.peek.card, false);
  }

  hiloResultText(res) {
    const r = res.result || {};
    const steps = Array.isArray(r.steps) ? r.steps : [];
    const last = steps[steps.length - 1];
    if (r.won) return `${rankLabel(HILO_RANK(Number(r.card) || 1))} · ×${Number(r.mult || 0).toFixed(2)} · 지급 ₩${fmt(res.payout)}`;
    return `${last ? `${rankLabel(HILO_RANK(Number(last.from)))} → ${rankLabel(HILO_RANK(Number(last.to)))}` : '카드'} · 빗나감`;
  }
}

/* ============================================================
   게임 등록
   ============================================================ */
const CLASSES = {
  baccarat: BaccaratTable,
  'lightning-baccarat': LightningBaccaratTable,
  'xxxtreme-baccarat': XXXtremeBaccaratTable,
  'lightning-roulette': LightningRouletteTable,
  'lightning-dragon-tiger': LightningDragonTigerTable,
  'race-track': RaceTrackTable,
  'dragon-tiger': VideoDragonTigerTable,
  roulette: RouletteTable,
  sicbo: SicboTable,
  'crazy-time': CrazyTimeTable,
  blackjack: BlackjackTable,
  slots: SlotsTable,
  'coin-flip': CoinFlipTable,
  crash: CrashTable,
  hilo: HiLoTable,
};

export function mountGame(host, ctx) {
  const Klass = CLASSES[ctx.game.slug];
  if (!Klass) {
    host.innerHTML = `<div class="empty">${icons.info}<strong>준비 중인 게임입니다</strong><p>다른 게임을 이용해 주세요.</p></div>`;
    return null;
  }
  const screen = new Klass(ctx, ctx.game);
  screen.mount(host);
  /* 화면이 살아 있는 동안 헤더의 ≡ 도 같은 메뉴 시트를 열 수 있게 인스턴스를 붙여 둔다 */
  try { host.__evo = screen; } catch { /* noop */ }
  return screen;
}

export const GAME_ORDER = ['baccarat', 'lightning-baccarat', 'xxxtreme-baccarat', 'roulette', 'lightning-roulette',
  'blackjack', 'sicbo', 'dragon-tiger', 'lightning-dragon-tiger', 'slots', 'crazy-time', 'race-track', 'coin-flip',
  'crash', 'hilo'];
export const GAME_TAG = {
  baccarat: 'LIVE', roulette: 'TABLE', blackjack: 'TABLE', sicbo: 'DICE',
  'dragon-tiger': 'LIVE', slots: 'SLOT', 'crazy-time': 'GAME SHOW', 'coin-flip': 'ARCADE',
  'lightning-roulette': 'LIGHTNING', 'lightning-baccarat': 'LIGHTNING',
  'xxxtreme-baccarat': 'LIGHTNING', 'lightning-dragon-tiger': 'LIGHTNING', 'race-track': 'RACE',
  crash: 'ARCADE', hilo: 'TABLE',
};
export const GAME_CATEGORY = { table: '테이블 게임', slot: '슬롯', live: '라이브 스타일 게임', arcade: '게임쇼 · 아케이드' };
