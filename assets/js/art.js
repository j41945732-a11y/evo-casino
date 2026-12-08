/* EVO CASINO · 자체 제작 SVG 아트
   로비 썸네일(실제 테이블 장면 축소), 히어로, 인증 화면, 게임 요소를 모두 여기서 만든다.
   외부 이미지·폰트 의존성 없음. */

const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED = new Set(['h', 'd']);

export const CARD_RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const rankOf = (n) => CARD_RANKS[n] || String(n);

export function cardFaceHTML(rank, suit = 's', { delay = 0, dim = false } = {}) {
  const red = RED.has(suit);
  const r = rankOf(rank);
  return `<div class="pcard ${red ? 'pcard--red' : ''} ${dim ? 'pcard--dim' : ''}" style="animation-delay:${delay}ms">
    <div class="pcard__r">${r}</div>
    <div class="pcard__s big">${SUITS[suit]}</div>
    <div class="pcard__s pcard__s--br">${SUITS[suit]}</div>
  </div>`;
}
export function cardBackHTML(delay = 0) {
  return `<div class="pcard pcard--back" style="animation-delay:${delay}ms"></div>`;
}
export function cardPlaceholder(delay = 0) {
  return `<div class="pcard pcard--empty" style="animation-delay:${delay}ms"></div>`;
}

/* ---------- 기하 헬퍼 ---------- */
const P = (cx, cy, r, deg) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
function sector(cx, cy, r0, r1, a0, a1) {
  const [x0, y0] = P(cx, cy, r1, a0);
  const [x1, y1] = P(cx, cy, r1, a1);
  const [x2, y2] = P(cx, cy, r0, a1);
  const [x3, y3] = P(cx, cy, r0, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r1},${r1} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)} L${x2.toFixed(2)},${y2.toFixed(2)} A${r0},${r0} 0 ${large} 0 ${x3.toFixed(2)},${y3.toFixed(2)} Z`;
}

export const ROULETTE_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const rouletteColor = (n) => (n === 0 ? 'green' : ROULETTE_RED.has(n) ? 'red' : 'black');

/* ---------- 공통 defs ---------- */
let artSeq = 0;
function defs(id, { felt = true } = {}) {
  return `<defs>
    <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFF6D2"/><stop offset=".42" stop-color="#E4C36A"/><stop offset=".72" stop-color="#C29A38"/><stop offset="1" stop-color="#7E6220"/>
    </linearGradient>
    <linearGradient id="goldH${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8A6B22"/><stop offset=".35" stop-color="#F6E3A3"/><stop offset=".6" stop-color="#C9A343"/><stop offset="1" stop-color="#6E5518"/>
    </linearGradient>
    <linearGradient id="paper${id}" x1="0" y1="0" x2=".45" y2="1">
      <stop offset="0" stop-color="#FFFEF9"/><stop offset=".7" stop-color="#F3EEE1"/><stop offset="1" stop-color="#DCD4C2"/>
    </linearGradient>
    <radialGradient id="spot${id}" cx=".5" cy=".18" r=".75">
      <stop offset="0" stop-color="#FFF1C4" stop-opacity=".20"/><stop offset=".55" stop-color="#FFE9AE" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vig${id}" cx=".5" cy=".5" r=".72">
      <stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".62"/>
    </radialGradient>
    ${felt ? `<linearGradient id="felt${id}" x1=".1" y1="0" x2=".9" y2="1">
      <stop offset="0" stop-color="#1A6450"/><stop offset=".45" stop-color="#124B3A"/><stop offset="1" stop-color="#082A21"/>
    </linearGradient>
    <radialGradient id="feltGlow${id}" cx=".5" cy=".3" r=".8">
      <stop offset="0" stop-color="#54C79F" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>` : ''}
    <filter id="soft${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="sh${id}" x="-30%" y="-30%" width="160%" height="180%">
      <feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#000" flood-opacity=".55"/>
    </filter>
    <filter id="glow${id}" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>`;
}

function miniCard(x, y, rot, rank, suit, id, scale = 1, face = true) {
  const red = RED.has(suit);
  if (!face) {
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})" filter="url(#sh${id})">
      <rect x="-26" y="-37" width="52" height="74" rx="6" fill="#231C3F" stroke="url(#goldH${id})" stroke-width="1.2"/>
      <rect x="-20" y="-31" width="40" height="62" rx="4" fill="none" stroke="#D0A94B" stroke-opacity=".45" stroke-dasharray="3 3"/>
    </g>`;
  }
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})" filter="url(#sh${id})">
    <rect x="-26" y="-37" width="52" height="74" rx="6" fill="url(#paper${id})" stroke="#0A0B0F" stroke-opacity=".35"/>
    <text x="-19" y="-14" font-family="Georgia,serif" font-size="17" font-weight="700" fill="${red ? '#B3232B' : '#15171D'}">${rankOf(rank)}</text>
    <text x="-19" y="1" font-family="Georgia,serif" font-size="13" fill="${red ? '#B3232B' : '#15171D'}" opacity=".8">${SUITS[suit]}</text>
    <text x="0" y="18" text-anchor="middle" font-family="Georgia,serif" font-size="24" fill="${red ? '#B3232B' : '#15171D'}" opacity=".16">${SUITS[suit]}</text>
    <text x="19" y="34" text-anchor="end" font-family="Georgia,serif" font-size="13" fill="${red ? '#B3232B' : '#15171D'}" opacity=".75">${SUITS[suit]}</text>
  </g>`;
}

function chip(cx, cy, r, c1, c2, id, label = '') {
  return `<g filter="url(#sh${id})">
    <ellipse cx="${cx}" cy="${cy + r * .18}" rx="${r}" ry="${r * .78}" fill="#000" opacity=".45" filter="url(#soft${id})"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${r * .8}" fill="${c1}"/>
    <ellipse cx="${cx}" cy="${cy - r * .12}" rx="${r}" ry="${r * .8}" fill="${c2}" stroke="#000" stroke-opacity=".25"/>
    <ellipse cx="${cx}" cy="${cy - r * .12}" rx="${r * .72}" ry="${r * .58}" fill="none" stroke="#FFF" stroke-opacity=".45" stroke-dasharray="${r * .28} ${r * .2}"/>
    ${label ? `<text x="${cx}" y="${cy + r * .28}" text-anchor="middle" font-family="Georgia,serif" font-size="${r * .62}" font-weight="700" fill="#FFF8E2" opacity=".9">${label}</text>` : ''}
  </g>`;
}

function stack(cx, cy, r, id, colors = ['#8E2F35', '#1E3B5C', '#25664F', '#6B4A15'], n = 4) {
  let out = '';
  for (let i = n - 1; i >= 0; i--) out += chip(cx, cy - i * (r * .32), r, colors[i % colors.length], colors[i % colors.length], id);
  return out;
}

function bokeh(id, pts) {
  return pts.map(([x, y, r, o]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFE9AE" opacity="${o}" filter="url(#soft${id})"/>`).join('');
}

function feltTable(id, { top = 62, skew = 26, label = '', sub = '' }) {
  const w = 340;
  return `
    <rect width="400" height="250" fill="#070A0C"/>
    <rect width="400" height="250" fill="url(#spot${id})"/>
    ${bokeh(id, [[36, 26, 12, .10], [358, 34, 16, .09], [92, 14, 8, .08], [316, 12, 7, .07]])}
    <path d="M${200 - w / 2 + 10},${top} L${200 + w / 2 - 10},${top} L${400 - skew},250 L${skew},250 Z"
      fill="#0B1D18" opacity=".55" transform="translate(0 8)" filter="url(#soft${id})"/>
    <path d="M${200 - w / 2},${top} L${200 + w / 2},${top} L${400 - skew},250 L${skew},250 Z" fill="url(#felt${id})"/>
    <path d="M${200 - w / 2},${top} L${200 + w / 2},${top} L${400 - skew},250 L${skew},250 Z" fill="url(#feltGlow${id})"/>
    <path d="M${200 - w / 2 + 6},${top + 6} L${200 + w / 2 - 6},${top + 6} L${400 - skew - 16},244 L${skew + 16},244 Z"
      fill="none" stroke="url(#goldH${id})" stroke-opacity=".5" stroke-width="1.1"/>
    <path d="M${200 - w / 2},${top} L${200 + w / 2},${top}" stroke="url(#goldH${id})" stroke-width="2.2"/>
    ${label ? `<text x="200" y="${top + 30}" text-anchor="middle" font-family="Georgia,serif" font-size="15" letter-spacing="7" fill="#F6E3A3" opacity=".55">${label}</text>` : ''}
    ${sub ? `<text x="200" y="${top + 44}" text-anchor="middle" font-family="sans-serif" font-size="6.5" letter-spacing="3.4" fill="#CFE9DD" opacity=".34">${sub}</text>` : ''}`;
}

/* ---------- 게임 썸네일 ---------- */
const cache = new Map();
export function gameArt(slug, opts = {}) {
  const key = `${slug}|${opts.sub || ''}`;
  if (cache.has(key)) return cache.get(key);
  const id = `${slug.replace(/[^a-z0-9]/g, '')}${++artSeq}`;
  const body = artBody(slug, id, opts);
  const svg = `<svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${slug} 테이블">${body}</svg>`;
  cache.set(key, svg);
  return svg;
}

function boltOverlay(id, strong = false) {
  const bolt = (x, y, s, o) => `<g transform="translate(${x} ${y}) scale(${s})" opacity="${o}" filter="url(#glow${id})">
    <path d="M8 0 L22 0 L14 17 L26 17 L4 48 L11 24 L0 24 Z" fill="url(#goldH${id})"/></g>`;
  return `<g pointer-events="none">
    ${bolt(300, 18, 1.15, .85)}${bolt(340, 78, .7, .55)}${bolt(44, 128, .55, .4)}
    ${strong ? `${bolt(96, 12, .9, .7)}${bolt(250, 120, .5, .45)}` : ''}
    <g transform="translate(200 232)">
      <rect x="-86" y="-13" width="172" height="24" rx="12" fill="#120E05" opacity=".82" stroke="url(#goldH${id})" stroke-opacity=".8"/>
      <text x="0" y="4" text-anchor="middle" font-family="monospace" font-size="11" letter-spacing="3" fill="#F6E3A3">⚡ LIGHTNING</text>
    </g>
  </g>`;
}

function artBody(slug, id, opts = {}) {
  switch (slug) {
    /* ================= 라이트닝 계열 ================= */
    case 'lightning-roulette': return `${artBody('roulette', id, opts)}${boltOverlay(id)}`;
    case 'lightning-baccarat': return `${artBody('baccarat', id, { ...opts, sub: 'LIGHTNING BACCARAT' })}${boltOverlay(id)}`;
    case 'xxxtreme-baccarat': return `${artBody('baccarat', id, { ...opts, sub: 'XXXTREME LIGHTNING BACCARAT' })}${boltOverlay(id, true)}`;
    case 'lightning-dragon-tiger': return `${artBody('dragon-tiger', id, opts)}${boltOverlay(id)}`;
    /* ================= 레이스 트랙 ================= */
    case 'race-track': return `${defs(id)}
      <rect width="400" height="250" fill="#071018"/>
      <rect width="400" height="250" fill="url(#spot${id})"/>
      ${bokeh(id, [[60, 30, 22, .09], [330, 26, 26, .08]])}
      <rect x="24" y="42" width="352" height="176" rx="16" fill="#0C3A2A" stroke="url(#goldH${id})" stroke-opacity=".45"/>
      ${Array.from({ length: 6 }, (_, i) => `<rect x="34" y="${58 + i * 25}" width="332" height="18" rx="4" fill="${i % 2 ? '#0F4634' : '#0D3D2E'}" stroke="#052018" stroke-width=".7"/>`).join('')}
      <rect x="332" y="48" width="30" height="164" fill="url(#goldH${id})" opacity=".22"/>
      ${Array.from({ length: 6 }, (_, i) => `<g transform="translate(${52 + (i % 3) * 96} ${62 + i * 25}) scale(.55)" opacity=".92">
        <path d="M2 14c7-2 10-6 13-10l3-3 4 1 2 4 5 2 7 1-1 3-6 1-3 3-2 5h-3l1-4-5 1-3 4H6l2-4-6 1z" fill="#E8D7AE"/>
        <circle cx="20" cy="4" r="2.6" fill="#E8D7AE"/></g>`).join('')}
      <text x="200" y="236" text-anchor="middle" font-family="monospace" font-size="10" letter-spacing="4" fill="#F6E3A3" opacity=".8">RACE TRACK · WIN</text>
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;
    /* ================= 바카라 ================= */
    case 'baccarat': return `${defs(id)}${feltTable(id, { top: 58, skew: 30, label: 'B A C C A R A T', sub: opts.sub || 'EVO LIVE STUDIO · TABLE 01' })}
      <ellipse cx="128" cy="196" rx="54" ry="24" fill="none" stroke="url(#goldH${id})" stroke-opacity=".38" stroke-width="1.2"/>
      <text x="128" y="192" text-anchor="middle" font-family="Georgia,serif" font-size="11" letter-spacing="2.4" fill="#F6E3A3" opacity=".5">PLAYER</text>
      <text x="128" y="205" text-anchor="middle" font-family="monospace" font-size="8" fill="#DCF3E8" opacity=".38">2.00×</text>
      <ellipse cx="276" cy="176" rx="50" ry="22" fill="none" stroke="url(#goldH${id})" stroke-opacity=".38" stroke-width="1.2"/>
      <text x="276" y="172" text-anchor="middle" font-family="Georgia,serif" font-size="11" letter-spacing="2.2" fill="#F6E3A3" opacity=".5">BANKER</text>
      <text x="276" y="185" text-anchor="middle" font-family="monospace" font-size="8" fill="#DCF3E8" opacity=".38">1.95×</text>
      <ellipse cx="200" cy="150" rx="26" ry="12" fill="none" stroke="#F6E3A3" stroke-opacity=".28" stroke-dasharray="3 3"/>
      <text x="200" y="154" text-anchor="middle" font-family="Georgia,serif" font-size="8" letter-spacing="2" fill="#F6E3A3" opacity=".55">TIE</text>
      ${miniCard(186, 126, -12, 1, 's', id, .92)}
      ${miniCard(216, 130, 7, 13, 'h', id, .92)}
      ${stack(74, 214, 25, id, ['#8E2F35', '#1E3B5C', '#25664F', '#6B4A15'], 4)}
      ${stack(330, 210, 20, id, ['#1E3B5C', '#25664F', '#8E2F35'], 3)}
      <circle cx="200" cy="216" r="3" fill="#F6E3A3" opacity=".4"/>
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    /* ================= 룰렛 ================= */
    case 'roulette': {
      let segs = '';
      const n = 30;
      for (let i = 0; i < n; i++) {
        const num = ROULETTE_ORDER[Math.floor(i * 37 / n)];
        const c = num === 0 ? '#0E7A5A' : ROULETTE_RED.has(num) ? '#A9242E' : '#14161C';
        segs += `<path d="${sector(0, 0, 62, 104, i * (360 / n), (i + 1) * (360 / n))}" fill="${c}" stroke="#050607" stroke-width=".7"/>`;
      }
      return `${defs(id, { felt: false })}
        <rect width="400" height="250" fill="#080A0D"/>
        <rect width="400" height="250" fill="url(#spot${id})"/>
        ${bokeh(id, [[52, 34, 20, .10], [344, 30, 24, .09], [206, 8, 16, .07]])}
        <ellipse cx="200" cy="130" rx="128" ry="108" fill="none" stroke="#000" stroke-width="18" opacity=".5" filter="url(#soft${id})"/>
        <g transform="translate(200 118) scale(1 .9)">
          <circle r="118" fill="#1A1207" stroke="url(#goldH${id})" stroke-width="4"/>
          <circle r="110" fill="#0A0C10"/>
          <circle r="106" fill="none" stroke="#F6E3A3" stroke-opacity=".18"/>
          ${segs}
          <circle r="62" fill="url(#goldH${id})" opacity=".9"/>
          <circle r="58" fill="#141018" stroke="#000" stroke-opacity=".4"/>
          <g>${[0, 1, 2, 3].map((i) => `<rect x="-2" y="-56" width="4" height="24" rx="2" transform="rotate(${i * 90})" fill="url(#goldH${id})" opacity=".85"/>`).join('')}</g>
          <circle r="12" fill="url(#goldH${id})"/>
          <circle r="4" fill="#5B4512"/>
          <circle cx="0" cy="-92" r="6" fill="#FFFDF6" filter="url(#glow${id})"/>
        </g>
        <g transform="translate(200 226)">
          <rect x="-150" y="-16" width="300" height="30" rx="6" fill="#0E3A2C" stroke="url(#goldH${id})" stroke-opacity=".4"/>
          ${Array.from({ length: 14 }, (_, i) => `<rect x="${-144 + i * 21}" y="-11" width="18" height="20" rx="2" fill="${i === 7 ? '#0E7A5A' : i % 2 ? '#14161C' : '#A9242E'}" stroke="#000" stroke-opacity=".45"/>`).join('')}
        </g>
        <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;
    }

    /* ================= 블랙잭 ================= */
    case 'blackjack': return `${defs(id)}
      <rect width="400" height="250" fill="#07090C"/>
      <rect width="400" height="250" fill="url(#spot${id})"/>
      <path d="M28,250 C28,150 92,72 200,72 C308,72 372,150 372,250 Z" fill="url(#felt${id})"/>
      <path d="M28,250 C28,150 92,72 200,72 C308,72 372,150 372,250 Z" fill="url(#feltGlow${id})"/>
      <path d="M40,250 C40,158 100,84 200,84 C300,84 360,158 360,250" fill="none" stroke="url(#goldH${id})" stroke-opacity=".55" stroke-width="1.4"/>
      <path d="M74,250 C74,180 122,120 200,120 C278,120 326,180 326,250" fill="none" stroke="#F6E3A3" stroke-opacity=".14" stroke-dasharray="6 7"/>
      <text x="200" y="112" text-anchor="middle" font-family="Georgia,serif" font-size="9" letter-spacing="3" fill="#F6E3A3" opacity=".55">BLACKJACK PAYS 3 TO 2</text>
      <text x="200" y="126" text-anchor="middle" font-family="sans-serif" font-size="6" letter-spacing="3" fill="#DCF3E8" opacity=".3">INSURANCE PAYS 2 TO 1</text>
      ${miniCard(186, 88, -8, 1, 's', id, .78, false)}
      ${miniCard(212, 88, 6, 1, 'h', id, .78, false)}
      <g transform="translate(200 176)">
        ${miniCard(-24, 0, -13, 1, 's', id, 1.05)}
        ${miniCard(14, 2, 4, 13, 'h', id, 1.05)}
        ${miniCard(50, -2, 16, 7, 'd', id, 1.05)}
      </g>
      <g transform="translate(200 206)"><rect x="-34" y="-13" width="68" height="26" rx="13" fill="#0B0D12" stroke="url(#goldH${id})" stroke-width="1.2"/>
        <text x="0" y="5" text-anchor="middle" font-family="monospace" font-size="12" fill="#F6E3A3">21</text></g>
      ${stack(84, 222, 24, id, ['#8E2F35', '#1E3B5C', '#25664F'], 3)}
      ${stack(316, 224, 22, id, ['#6B4A15', '#25664F', '#8E2F35'], 3)}
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    /* ================= 식보 ================= */
    case 'sicbo': return `${defs(id)}
      <rect width="400" height="250" fill="#0A0712"/>
      <rect width="400" height="250" fill="url(#spot${id})"/>
      <defs><linearGradient id="pfx${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A1F4E"/><stop offset=".6" stop-color="#170F2E"/><stop offset="1" stop-color="#0B0716"/></linearGradient>
      <linearGradient id="diex${id}" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#FFFDF6"/><stop offset=".72" stop-color="#EFE9DA"/><stop offset="1" stop-color="#C9C0AC"/></linearGradient>
      <radialGradient id="domex${id}" cx=".36" cy=".24" r=".8"><stop offset="0" stop-color="#DCEBFF" stop-opacity=".26"/><stop offset=".5" stop-color="#9FB8D8" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      </defs>
      <path d="M54,58 L346,58 L400,250 L0,250 Z" fill="url(#pfx${id})"/>
      <path d="M54,58 L346,58 L400,250 L0,250 Z" fill="none" stroke="url(#goldH${id})" stroke-opacity=".4"/>
      <ellipse cx="200" cy="150" rx="126" ry="66" fill="#000" opacity=".35" filter="url(#soft${id})"/>
      <ellipse cx="200" cy="140" rx="118" ry="62" fill="#0C0A18" stroke="url(#goldH${id})" stroke-opacity=".45" stroke-width="1.4"/>
      <ellipse cx="200" cy="122" rx="112" ry="76" fill="url(#domex${id})" stroke="#BFD4F0" stroke-opacity=".35"/>
      ${die(168, 128, -14, 5, id, 'diex')}
      ${die(202, 112, 6, 3, id, 'diex')}
      ${die(238, 128, 15, 6, id, 'diex')}
      <ellipse cx="200" cy="176" rx="34" ry="12" fill="none" stroke="#F6E3A3" stroke-opacity=".4"/>
      <text x="200" y="181" text-anchor="middle" font-family="monospace" font-size="11" fill="#F6E3A3" opacity=".8">BIG · SMALL</text>
      <g opacity=".8">
        ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${72 + i * 37}" y="206" width="33" height="24" rx="4" fill="#0E0A1E" stroke="url(#goldH${id})" stroke-opacity=".28"/>`).join('')}
      </g>
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    /* ================= 드래곤 타이거 ================= */
    case 'dragon-tiger': return `${defs(id)}
      <rect width="400" height="250" fill="#08060A"/>
      <defs>
        <linearGradient id="dtR${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#571B1B"/><stop offset=".6" stop-color="#2A0E12"/><stop offset="1" stop-color="#140710"/></linearGradient>
        <linearGradient id="dtB${id}" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12365E"/><stop offset=".6" stop-color="#0A1B30"/><stop offset="1" stop-color="#060B16"/></linearGradient>
      </defs>
      <path d="M8,66 L196,58 L200,250 L0,250 Z" fill="url(#dtR${id})"/>
      <path d="M392,66 L204,58 L200,250 L400,250 Z" fill="url(#dtB${id})"/>
      <path d="M196,58 L204,58 L200,250 Z" fill="url(#goldH${id})" opacity=".8"/>
      <path d="M8,66 L196,58" stroke="#F0C9A0" stroke-opacity=".3"/><path d="M392,66 L204,58" stroke="#BFD8FF" stroke-opacity=".28"/>
      <text x="52" y="140" font-family="Georgia,serif" font-size="86" fill="#FF6B5E" opacity=".14">龍</text>
      <text x="348" y="140" text-anchor="end" font-family="Georgia,serif" font-size="86" fill="#7FB2FF" opacity=".14">虎</text>
      <text x="96" y="92" text-anchor="middle" font-family="Georgia,serif" font-size="12" letter-spacing="4" fill="#FFC9A8" opacity=".8">DRAGON</text>
      <text x="304" y="92" text-anchor="middle" font-family="Georgia,serif" font-size="12" letter-spacing="4" fill="#BBD8FF" opacity=".8">TIGER</text>
      ${miniCard(96, 158, -10, 13, 's', id, 1.1)}
      ${miniCard(304, 158, 10, 9, 'd', id, 1.1)}
      <circle cx="200" cy="120" r="15" fill="#0B0710" stroke="url(#goldH${id})" stroke-width="1.4"/>
      <text x="200" y="125" text-anchor="middle" font-family="Georgia,serif" font-size="9" fill="#F6E3A3">TIE</text>
      ${stack(200, 214, 22, id, ['#6B4A15', '#8E2F35', '#1E3B5C'], 2)}
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    /* ================= 슬롯 ================= */
    case 'slots': return `${defs(id, { felt: false })}
      <rect width="400" height="250" fill="#0C0509"/>
      <rect width="400" height="250" fill="url(#spot${id})"/>
      <defs><linearGradient id="cab${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A1024"/><stop offset=".5" stop-color="#2A0A18"/><stop offset="1" stop-color="#15050C"/></linearGradient></defs>
      <ellipse cx="200" cy="228" rx="132" ry="16" fill="#000" opacity=".6" filter="url(#soft${id})"/>
      <rect x="52" y="38" width="296" height="186" rx="20" fill="url(#cab${id})" stroke="url(#goldH${id})" stroke-width="2.4" filter="url(#sh${id})"/>
      <rect x="60" y="46" width="280" height="170" rx="15" fill="none" stroke="#F6E3A3" stroke-opacity=".16"/>
      <g transform="translate(200 66)">
        <rect x="-96" y="-13" width="192" height="26" rx="13" fill="#0B0407" stroke="url(#goldH${id})" stroke-width="1.2"/>
        <text y="5" text-anchor="middle" font-family="Georgia,serif" font-size="12" letter-spacing="6" fill="#FFD7E2">EVO SLOTS</text>
        ${Array.from({ length: 9 }, (_, i) => `<circle cx="${-84 + i * 21}" cy="-13" r="2.2" fill="#FFE9AE" opacity="${.35 + (i % 3) * .2}"/>`).join('')}
      </g>
      <g transform="translate(200 142)">
        <rect x="-112" y="-58" width="224" height="116" rx="12" fill="#07050A" stroke="url(#goldH${id})" stroke-opacity=".5"/>
        ${[0, 1, 2].map((i) => `<g transform="translate(${-74 + i * 74} 0)">
          <rect x="-33" y="-50" width="66" height="100" rx="8" fill="#121622" stroke="#FFF" stroke-opacity=".07"/>
          <rect x="-33" y="-50" width="66" height="100" rx="8" fill="url(#spot${id})" opacity=".6"/>
          ${i === 0 ? `<text y="16" text-anchor="middle" font-family="Georgia,serif" font-size="52" font-weight="700" fill="#F43F5E" stroke="#7F1D1D" stroke-width="1">7</text>` : ''}
          ${i === 1 ? symbolSVG('diamond', 0, 0, 52) : ''}
          ${i === 2 ? symbolSVG('bell', 0, 0, 50) : ''}
        </g>`).join('')}
        <g stroke="#FFF2C6" stroke-opacity=".5" stroke-width="1">
          <line x1="-112" y1="-1" x2="112" y2="-1"/><line x1="-112" y1="1" x2="112" y2="1"/>
        </g>
      </g>
      <g transform="translate(338 150)">
        <rect x="-6" y="-52" width="12" height="86" rx="6" fill="url(#goldH${id})"/>
        <circle cy="-56" r="11" fill="#B3232B" stroke="url(#goldH${id})" stroke-width="2"/>
        <circle cy="-56" r="4" fill="#FFD7D7" opacity=".8"/>
      </g>
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    /* ================= 크레이지 타임 ================= */
    case 'crazy-time': {
      const segs = [
        { c: '#8B5CF6', t: '1x' }, { c: '#22C55E', t: '2x' }, { c: '#F59E0B', t: '5x' }, { c: '#EF4444', t: '10x' },
        { c: '#06B6D4', t: 'C' }, { c: '#EC4899', t: 'F' }, { c: '#EAB308', t: 'P' }, { c: '#111827', t: '×' },
        { c: '#8B5CF6', t: '1x' }, { c: '#22C55E', t: '2x' }, { c: '#F59E0B', t: '5x' }, { c: '#111827', t: '×' },
      ];
      let paths = '';
      segs.forEach((s, i) => {
        const a0 = i * (360 / segs.length) + 2.5, a1 = (i + 1) * (360 / segs.length) - 2.5;
        paths += `<path d="${sector(0, 0, 40, 106, a0, a1)}" fill="${s.c}" stroke="#0A0712" stroke-width="1.6"/>`;
        const [tx, ty] = P(0, 0, 74, (a0 + a1) / 2 + 3);
        paths += `<text x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="middle" font-family="Georgia,serif" font-size="11" font-weight="700" fill="#0B0710" opacity=".9">${s.t}</text>`;
      });
      return `${defs(id, { felt: false })}
        <rect width="400" height="250" fill="#0A0714"/>
        <defs><radialGradient id="ctb${id}" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#3A2170"/><stop offset=".6" stop-color="#170D2E"/><stop offset="1" stop-color="#080510"/></radialGradient></defs>
        <rect width="400" height="250" fill="url(#ctb${id})"/>
        ${bokeh(id, [[46, 40, 14, .16], [354, 46, 18, .14], [200, 16, 22, .12], [86, 214, 12, .1], [318, 220, 14, .1]])}
        <g transform="translate(200 122) scale(1 .94)">
          <circle r="118" fill="#0A0712" stroke="url(#goldH${id})" stroke-width="4"/>
          <circle r="112" fill="#0C0818"/>
          ${paths}
          <circle r="44" fill="#0B0712" stroke="url(#goldH${id})" stroke-width="2.4"/>
          <text y="6" text-anchor="middle" font-family="Georgia,serif" font-size="16" letter-spacing="2" fill="#F6E3A3">EVO</text>
          <circle r="4" fill="#F6E3A3" opacity=".7"/>
        </g>
        <path d="M200 2 l11 20 h-22 z" fill="#F6E3A3" filter="url(#glow${id})"/>
        ${[['#8B5CF6', 62], ['#22C55E', 138], ['#F59E0B', 262], ['#EC4899', 338]].map(([c, x]) => `<circle cx="${x}" cy="228" r="5" fill="${c}" opacity=".8" filter="url(#glow${id})"/>`).join('')}
        <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;
    }

    /* ================= 코인 플립 ================= */
    case 'coin-flip': return `${defs(id, { felt: false })}
      <rect width="400" height="250" fill="#05090D"/>
      <defs><radialGradient id="cfb${id}" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="#0E3345"/><stop offset=".55" stop-color="#081824"/><stop offset="1" stop-color="#04080D"/></radialGradient>
      <linearGradient id="coinx${id}" x1=".15" y1="0" x2=".85" y2="1">
        <stop offset="0" stop-color="#FFF9DE"/><stop offset=".3" stop-color="#F3D98B"/><stop offset=".55" stop-color="#D0A94B"/>
        <stop offset=".78" stop-color="#9A7526"/><stop offset="1" stop-color="#5B4512"/>
      </linearGradient>
      <radialGradient id="coinsh${id}" cx=".35" cy=".25" r=".8"><stop offset="0" stop-color="#FFFDF0" stop-opacity=".95"/><stop offset=".45" stop-color="#FFF3C4" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="400" height="250" fill="url(#cfb${id})"/>
      ${bokeh(id, [[50, 44, 18, .12], [348, 40, 22, .1]])}
      <g opacity=".35" stroke="#7DD3FC" fill="none" stroke-width="1.4">
        <path d="M40 196 C90 96 150 190 200 120 C250 50 320 120 366 66" stroke-dasharray="5 9"/>
      </g>
      <ellipse cx="200" cy="214" rx="86" ry="16" fill="#000" opacity=".6" filter="url(#soft${id})"/>
      <g transform="translate(200 116)">
        <circle r="86" fill="url(#coinx${id})" stroke="#FFF3C4" stroke-width="1.6"/>
        <circle r="86" fill="url(#coinsh${id})"/>
        <circle r="72" fill="none" stroke="#5B4512" stroke-opacity=".45" stroke-width="2"/>
        <circle r="66" fill="none" stroke="#FFF8DC" stroke-opacity=".35" stroke-dasharray="4 5"/>
        <circle r="52" fill="none" stroke="#8A6B22" stroke-opacity=".3"/>
        <text y="24" text-anchor="middle" font-family="Georgia,serif" font-size="76" font-weight="700" fill="#6B4E12" opacity=".92">E</text>
        <text y="56" text-anchor="middle" font-family="Georgia,serif" font-size="8" letter-spacing="5" fill="#5B4512" opacity=".75">EVO CASINO</text>
      </g>
      <g stroke="#F6E3A3" stroke-opacity=".65" stroke-width="2.4" stroke-linecap="round">
        <path d="M96 54l16 7"/><path d="M300 148l16 7"/><path d="M290 44l10 11"/><path d="M108 178l11 9"/>
      </g>
      <text x="200" y="240" text-anchor="middle" font-family="Georgia,serif" font-size="9" letter-spacing="6" fill="#EAF6FF" opacity=".4">HEADS OR TAILS</text>
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    /* ================= 그래프 게임 (crash) ================= */
    case 'crash': {
      const line = [];
      for (let i = 0; i <= 26; i += 1) {
        const t = i / 26;
        const m = Math.exp(1.9 * t * t + 0.9 * t);
        line.push(`${(52 + t * 300).toFixed(1)},${(212 - (m - 1) / 6.2 * 150).toFixed(1)}`);
      }
      return `${defs(id, { felt: false })}
        <rect width="400" height="250" fill="#050A11"/>
        <defs>
          <linearGradient id="crArea${id}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#22D3EE" stop-opacity=".55"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
          </linearGradient>
          <linearGradient id="crBg${id}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#0B1B2A"/><stop offset="1" stop-color="#050A11"/>
          </linearGradient>
        </defs>
        <rect width="400" height="250" fill="url(#crBg${id})"/>
        ${[1, 2, 3, 4, 5].map((i) => `<line x1="52" y1="${212 - i * 30}" x2="352" y2="${212 - i * 30}" stroke="#94A3B8" stroke-opacity=".13" stroke-width="1"/>`).join('')}
        <path d="M52,212 L${line.join(' ')} L352,212 Z" fill="url(#crArea${id})"/>
        <polyline points="${line.join(' ')}" fill="none" stroke="#22D3EE" stroke-width="3.6" stroke-linejoin="round" filter="url(#glow${id})"/>
        <circle cx="352" cy="62" r="7" fill="#FFFFFF" filter="url(#glow${id})"/>
        <text x="56" y="46" font-family="var(--font-num, monospace)" font-size="30" font-weight="800" fill="#F0FDFF">2.94<text font-size="18" fill="#67E8F9">×</text></text>
        <text x="58" y="62" font-family="monospace" font-size="9" letter-spacing="3" fill="#67E8F9" opacity=".8">CRASH · CASH OUT</text>
        <rect x="292" y="196" width="66" height="24" rx="6" fill="#0F2A22" stroke="#34D399" stroke-opacity=".7"/>
        <text x="325" y="212" text-anchor="middle" font-family="monospace" font-size="11" font-weight="700" fill="#6EE7B7">CASH OUT</text>
        <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;
    }

    /* ================= 하이로우 (hilo) ================= */
    case 'hilo': return `${defs(id)}
      <rect width="400" height="250" fill="#07080C"/>
      <rect width="400" height="250" fill="url(#spot${id})"/>
      <path d="M24,250 C24,150 92,88 200,88 C308,88 376,150 376,250 Z" fill="url(#felt${id})"/>
      <path d="M38,250 C38,158 100,98 200,98 C300,98 362,158 362,250" fill="none" stroke="url(#goldH${id})" stroke-opacity=".45" stroke-width="1.3"/>
      <text x="200" y="122" text-anchor="middle" font-family="Georgia,serif" font-size="10" letter-spacing="4" fill="#F6E3A3" opacity=".6">HI - LO</text>
      ${miniCard(160, 168, -10, 7, 'h', id, 1.15)}
      ${miniCard(244, 164, 9, 13, 's', id, 1.15)}
      <g transform="translate(200 96)">
        <path d="M-20 10 L0 -8 L20 10" fill="none" stroke="#34D399" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M-20 26 L0 8 L20 26" fill="none" stroke="#F43F5E" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>
      </g>
      <g transform="translate(200 226)">
        <rect x="-74" y="-14" width="148" height="28" rx="14" fill="#0B0D12" stroke="url(#goldH${id})" stroke-width="1.2"/>
        <text y="5" text-anchor="middle" font-family="monospace" font-size="11" letter-spacing="2" fill="#F6E3A3">×1.94 PRIZE</text>
      </g>
      <rect width="400" height="250" fill="url(#vig${id})" pointer-events="none"/>`;

    default: return `<rect width="400" height="250" fill="#101319"/>`;
  }
}

function die(x, y, rot, value, id, grad = 'diex') {
  const faces = {
    1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]],
    4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
    6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
  };
  const pips = (faces[value] || []).map(([cx, cy]) => `<circle cx="${-13 + cx * 13}" cy="${-13 + cy * 13}" r="3.8" fill="#23262F"/>`).join('');
  return `<g transform="translate(${x} ${y}) rotate(${rot})" filter="url(#sh${id})">
    <rect x="-25" y="-25" width="50" height="50" rx="10" fill="url(#${grad}${id})" stroke="#0A0B10" stroke-opacity=".3"/>
    <rect x="-20" y="-20" width="40" height="40" rx="7" fill="none" stroke="#000" stroke-opacity=".07"/>
    ${pips}
  </g>`;
}

/* ---------- 슬롯 심볼 ---------- */
export function symbolSVG(name, x = 0, y = 0, size = 48) {
  const g = `<svg x="${x}" y="${y}" viewBox="-26 -26 52 52" width="${size}" height="${size}" aria-hidden="true"><g>`;
  const body = {
    cherry: `<g><circle cx="-9" cy="8" r="9" fill="#E11D48"/><circle cx="10" cy="11" r="7.5" fill="#BE123C"/><path d="M-9 0C-4-8 2-11 9-12" stroke="#4ADE80" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M10 4C12-4 16-7 20-8" stroke="#22C55E" stroke-width="2.6" fill="none" stroke-linecap="round"/><ellipse cx="-11" cy="4" rx="4" ry="2.6" fill="#FB7185" opacity=".7"/></g>`,
    lemon: `<g><ellipse cx="0" cy="2" rx="14" ry="11" fill="#FACC15"/><ellipse cx="-4" cy="-1" rx="7" ry="4.5" fill="#FEF08A" opacity=".7"/><path d="M2-9l6-4" stroke="#65A30D" stroke-width="3" stroke-linecap="round"/></g>`,
    bell: `<g><path d="M0-15c7 0 11 5 11 12 0 4 2 5 3 7H-14c1-2 3-3 3-7 0-7 4-12 11-12Z" fill="url(#bellG)"/><rect x="-5" y="6" width="10" height="4" rx="2" fill="#B45309"/><circle cx="0" cy="12" r="3" fill="#F59E0B"/><path d="M-3-6c1-3 3-4 5-4" stroke="#FEF3C7" stroke-width="2" fill="none" stroke-linecap="round"/><defs><linearGradient id="bellG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE68A"/><stop offset="1" stop-color="#D97706"/></linearGradient></defs></g>`,
    bar: `<g><rect x="-16" y="-9" width="32" height="18" rx="4" fill="#0EA5E9"/><rect x="-16" y="-9" width="32" height="6" rx="3" fill="#7DD3FC" opacity=".75"/><text y="6" text-anchor="middle" font-family="Georgia,serif" font-size="12" font-weight="700" fill="#082F49">BAR</text></g>`,
    seven: `<g><text y="14" text-anchor="middle" font-family="Georgia,serif" font-size="42" font-weight="700" fill="#F43F5E" stroke="#7F1D1D" stroke-width="1.2">7</text><text y="14" text-anchor="middle" font-family="Georgia,serif" font-size="42" font-weight="700" fill="none" stroke="#FDE2E4" stroke-width=".5" opacity=".5">7</text></g>`,
    diamond: `<g><path d="M0-16L14-2 0 16-14-2Z" fill="#67E8F9"/><path d="M0-16L14-2 0-2Z" fill="#CFFAFE" opacity=".9"/><path d="M0-2L14-2 0 16Z" fill="#22D3EE"/><path d="M-14-2H14" stroke="#0E7490" stroke-width="1.2" opacity=".5"/></g>`,
  }[name] || '';
  return `${g}${body}</g></svg>`;
}

/* ---------- 로비 히어로 ---------- */
export function heroArt() {
  let wheel = '';
  for (let i = 0; i < 18; i++) {
    const c = i % 2 ? '#A9242E' : '#12141A';
    wheel += `<path d="${sector(250, 138, 72, 126, i * 20, (i + 1) * 20)}" fill="${c}" stroke="#05070A" stroke-width="1.2"/>`;
  }
  return `<svg viewBox="0 0 500 320" role="img" aria-label="EVO 라이브 카지노 스튜디오">
    <defs>
      <linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF6D2"/><stop offset=".45" stop-color="#E4C36A"/><stop offset="1" stop-color="#7E6220"/></linearGradient>
      <linearGradient id="hp" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#FFFEF9"/><stop offset="1" stop-color="#DCD4C2"/></linearGradient>
      <radialGradient id="hgl" cx=".5" cy=".45" r=".5"><stop offset="0" stop-color="#D0A94B" stop-opacity=".3"/><stop offset="1" stop-color="#D0A94B" stop-opacity="0"/></radialGradient>
      <linearGradient id="hf" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#1A6450"/><stop offset="1" stop-color="#082A21"/></linearGradient>
      <filter id="hsh" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="8" stdDeviation="8" flood-color="#000" flood-opacity=".6"/></filter>
      <filter id="hbl" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="10"/></filter>
    </defs>
    <circle cx="252" cy="140" r="180" fill="url(#hgl)"/>
    <path d="M52 214 L448 214 L500 320 L0 320 Z" fill="url(#hf)" opacity=".55"/>
    <path d="M52 214 L448 214" stroke="url(#hg)" stroke-width="2"/>
    <g transform="rotate(-7 250 140)" filter="url(#hsh)">
      <circle cx="250" cy="140" r="132" fill="#080A0E" stroke="url(#hg)" stroke-width="3.2"/>
      <circle cx="250" cy="140" r="126" fill="#0B0D12"/>
      ${wheel}
      <circle cx="250" cy="140" r="72" fill="#0C0E14" stroke="url(#hg)" stroke-width="2.2"/>
      <circle cx="250" cy="140" r="52" fill="none" stroke="#F6E3A3" stroke-opacity=".28" stroke-dasharray="3 5"/>
      <g stroke="url(#hg)" stroke-width="2.4"><path d="M250 140L250 104"/></g>
      <circle cx="250" cy="140" r="8" fill="url(#hg)"/>
      <circle cx="250" cy="16" r="6" fill="#FFFDF6" filter="url(#hbl)"/>
    </g>
    <g transform="translate(104 250) rotate(-16)" filter="url(#hsh)">
      <rect x="-32" y="-45" width="64" height="90" rx="7" fill="url(#hp)" stroke="#0A0B0F" stroke-opacity=".35"/>
      <text x="-22" y="-16" font-family="Georgia,serif" font-size="24" font-weight="700" fill="#B3232B">A</text>
      <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="28" fill="#B3232B">♥</text>
      <text x="22" y="36" text-anchor="end" font-family="Georgia,serif" font-size="14" fill="#B3232B" opacity=".65">♥</text>
    </g>
    <g transform="translate(168 268) rotate(7)" filter="url(#hsh)">
      <rect x="-32" y="-45" width="64" height="90" rx="7" fill="url(#hp)" stroke="#0A0B0F" stroke-opacity=".35"/>
      <text x="-22" y="-16" font-family="Georgia,serif" font-size="24" font-weight="700" fill="#15171D">K</text>
      <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="28" fill="#15171D">♠</text>
      <text x="22" y="36" text-anchor="end" font-family="Georgia,serif" font-size="14" fill="#15171D" opacity=".65">♠</text>
    </g>
    <g transform="translate(408 262)">
      ${[0, 1, 2, 3, 4].map((i) => `<g transform="translate(0 ${-i * 10})" filter="url(#hsh)">
        <ellipse rx="40" ry="15" fill="${['#8E2F35', '#1E3B5C', '#25664F', '#6B4A15', '#8E2F35'][i]}"/>
        <ellipse cy="-3" rx="40" ry="15" fill="${['#A93A40', '#274C74', '#2F7A5F', '#8A6520', '#A93A40'][i]}" stroke="#000" stroke-opacity=".22"/>
        <ellipse cy="-3" rx="40" ry="15" fill="none" stroke="#FFF" stroke-opacity=".35" stroke-dasharray="4 4"/>
      </g>`).join('')}
    </g>
    <g fill="#F6E3A3" opacity=".5"><circle cx="60" cy="70" r="2.4"/><circle cx="440" cy="52" r="3"/><circle cx="420" cy="196" r="2.2"/><circle cx="46" cy="176" r="2"/><circle cx="300" cy="30" r="2.4"/></g>
  </svg>`;
}

/* ---------- 인증 화면 아트 ---------- */
export function authArt() {
  return `<svg viewBox="0 0 380 300" role="img" aria-label="EVO CASINO 칩과 카드">
    <defs>
      <linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF6D2"/><stop offset=".5" stop-color="#D0A94B"/><stop offset="1" stop-color="#6E5518"/></linearGradient>
      <radialGradient id="agl" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#D0A94B" stop-opacity=".3"/><stop offset="1" stop-color="#D0A94B" stop-opacity="0"/></radialGradient>
      <filter id="ash" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#000" flood-opacity=".65"/></filter>
    </defs>
    <circle cx="190" cy="150" r="146" fill="url(#agl)"/>
    <g transform="rotate(-7 190 150)" filter="url(#ash)">
      <ellipse cx="190" cy="248" rx="92" ry="20" fill="#000" opacity=".5"/>
      <circle cx="190" cy="150" r="98" fill="#0C0E14" stroke="url(#ag)" stroke-width="3"/>
      <circle cx="190" cy="150" r="86" fill="none" stroke="#F6E3A3" stroke-opacity=".4" stroke-dasharray="8 6"/>
      <circle cx="190" cy="150" r="58" fill="none" stroke="#F6E3A3" stroke-opacity=".2"/>
      <text x="190" y="160" text-anchor="middle" font-family="Georgia,serif" font-size="34" font-weight="700" letter-spacing="3" fill="#F6E3A3">EVO</text>
      <text x="190" y="182" text-anchor="middle" font-family="sans-serif" font-size="8" letter-spacing="5" fill="#D0A94B" opacity=".8">CASINO</text>
    </g>
    <g transform="translate(78 92) rotate(-18)" filter="url(#ash)">
      <rect x="-28" y="-38" width="56" height="76" rx="6" fill="#FFFEF9" stroke="#0A0B0F" stroke-opacity=".3"/>
      <text x="-18" y="-12" font-family="Georgia,serif" font-size="20" font-weight="700" fill="#B3232B">Q</text>
      <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="24" fill="#B3232B">♦</text>
    </g>
    <g transform="translate(302 210) rotate(13)" filter="url(#ash)">
      <rect x="-28" y="-38" width="56" height="76" rx="6" fill="#FFFEF9" stroke="#0A0B0F" stroke-opacity=".3"/>
      <text x="-18" y="-12" font-family="Georgia,serif" font-size="20" font-weight="700" fill="#15171D">J</text>
      <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="24" fill="#15171D">♣</text>
    </g>
    <g fill="#F6E3A3" opacity=".5"><circle cx="58" cy="52" r="2.2"/><circle cx="330" cy="72" r="2.8"/><circle cx="336" cy="262" r="2"/><circle cx="44" cy="240" r="2.2"/></g>
  </svg>`;
}

/* ---------- 게임 테이블 공용 ---------- */
export const suitFor = (i) => ['s', 'h', 'd', 'c'][i % 4];

/* ---------- 라이브 스튜디오 딜러 (장식 일러스트) ----------
   Evolution 모바일 바카라 화면의 딜러 자리 — 실사 영상 대신 같은 구도·색감의 일러스트. */
export function dealerPortrait() {
  const uid = `dlp${(dealerPortrait.n = (dealerPortrait.n || 0) + 1)}`;
  return `<svg class="dealer-svg" viewBox="0 0 160 160" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${uid}hair" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#33271D"/><stop offset=".6" stop-color="#1E1710"/><stop offset="1" stop-color="#100B07"/>
      </linearGradient>
      <linearGradient id="${uid}skin" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#F4D8BE"/><stop offset=".55" stop-color="#E7C2A2"/><stop offset="1" stop-color="#D2A47F"/>
      </linearGradient>
      <linearGradient id="${uid}vest" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#232A42"/><stop offset=".55" stop-color="#151B2E"/><stop offset="1" stop-color="#0A0E19"/>
      </linearGradient>
      <linearGradient id="${uid}vestHi" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#39425F"/><stop offset="1" stop-color="#1B2136"/>
      </linearGradient>
      <linearGradient id="${uid}shirt" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#FFFFFF"/><stop offset=".7" stop-color="#F2F0EA"/><stop offset="1" stop-color="#DCD8CE"/>
      </linearGradient>
      <linearGradient id="${uid}gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#DDB14A"/><stop offset=".45" stop-color="#C08E24"/><stop offset="1" stop-color="#8A5E12"/>
      </linearGradient>
      <radialGradient id="${uid}glow" cx=".5" cy=".26" r=".7">
        <stop offset="0" stop-color="rgba(255,236,196,.26)"/><stop offset="1" stop-color="rgba(255,236,196,0)"/>
      </radialGradient>
    </defs>
    <ellipse cx="80" cy="66" rx="52" ry="60" fill="url(#${uid}glow)"/>

    <!-- 몸통: 어깨 → 상반신 (테이블에 가려지는 부분은 펠트가 덮는다) -->
    <path d="M80 90c-17 0-31 4-41 14-10 9-16 22-19 36-2 10-3 20-3 26h126c0-6-1-16-3-26-3-14-9-27-19-36-10-10-24-14-41-14Z" fill="url(#${uid}vest)"/>
    <!-- 셔츠 -->
    <path d="M61 96c-9 4-16 10-21 16l18 24 22 30 22-30 18-24c-5-6-12-12-21-16l-19 15Z" fill="url(#${uid}shirt)"/>
    <!-- 조끼 라펠 -->
    <path d="M61 96c-10 5-17 11-22 18-7 10-11 22-13 33-1 6-2 11-2 13h20l10-34c3-11 7-19 14-24l12-9Z" fill="url(#${uid}vestHi)"/>
    <path d="M99 96c10 5 17 11 22 18 7 10 11 22 13 33 1 6 2 11 2 13h-20l-10-34c-3-11-7-19-14-24l-12-9Z" fill="url(#${uid}vestHi)"/>
    <path d="M61 96c8 1 13 6 18 15-7 3-13 9-17 16l-8-15c2-6 4-12 7-16Z" fill="#FFFFFF" opacity=".5"/>
    <!-- 조끼 단추 -->
    <circle cx="66" cy="126" r="1.5" fill="#8E7A3E"/><circle cx="66" cy="140" r="1.5" fill="#8E7A3E"/>
    <circle cx="94" cy="126" r="1.5" fill="#8E7A3E"/><circle cx="94" cy="140" r="1.5" fill="#8E7A3E"/>

    <!-- 목 -->
    <path d="M69 58h22v30c0 8-5 13-11 13s-11-5-11-13Z" fill="#E3BA97"/>
    <path d="M69 66c4 8 18 8 22 0v7c-3 7-19 7-22 0Z" fill="#8C5638" opacity=".2"/>
    <!-- 셔츠 깃 -->
    <path d="M70 92l10 8 10-8 6 6-16 13-16-13Z" fill="#FBF9F3"/>
    <path d="M80 100l16-8 4 5-14 12-6-6Z" fill="#EDEAE1"/>
    <!-- 보타이 -->
    <path d="M80 99l-8-3.5c-2 3-2 7 0 10l8-2.5Z" fill="#0E1119"/>
    <path d="M80 99l8-3.5c2 3 2 7 0 10l-8-2.5Z" fill="#141824"/>
    <rect x="77.8" y="98.6" width="4.4" height="5.2" rx="1.3" fill="#232838"/>

    <!-- 귀 -->
    <ellipse cx="59" cy="48" rx="3.4" ry="4.8" fill="#E3BA97"/>
    <ellipse cx="101" cy="48" rx="3.4" ry="4.8" fill="#E3BA97"/>
    <!-- 얼굴 -->
    <path d="M80 18c13 0 22 10 22 24 0 7-2 14-5 19-4 6-10 10-17 10s-13-4-17-10c-3-5-5-12-5-19 0-14 9-24 22-24Z" fill="url(#${uid}skin)"/>
    <!-- 짧은 머리 -->
    <path d="M80 16c13 0 22 9 23 22-2-2-4-4-6-5-1 2-3 4-5 5 1-4 0-6-2-8-5 4-14 5-24 4-2 0-3 2-3 4-2-1-3-2-5-4 1-11 10-18 22-18Z" fill="url(#${uid}hair)"/>
    <path d="M57 36c-1 7 0 12 2 17-3-1-4-4-4-8 0-4 1-7 2-9Z" fill="#171009"/>
    <path d="M103 36c1 7 0 12-2 17 3-1 4-4 4-8 0-4-1-7-2-9Z" fill="#171009"/>
    <!-- 눈썹 · 눈 · 입 -->
    <path d="M69 43c3-2 6-2 9 0M82 43c3-2 6-2 9 0" stroke="#3B2717" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    <path d="M69 50c2.4-1.8 5.4-1.8 7.8 0-1.8 2.2-5.8 2.2-7.8 0ZM83.2 50c2.4-1.8 5.4-1.8 7.8 0-1.8 2.2-5.8 2.2-7.8 0Z" fill="#241608"/>
    <circle cx="73.2" cy="50.3" r=".8" fill="#fff"/><circle cx="89.4" cy="50.3" r=".8" fill="#fff"/>
    <path d="M80 51v7l2.6.9" stroke="#C4906A" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <path d="M74 66c4.2 2.2 8.8 2.2 13 0" stroke="#A9573F" stroke-width="2" fill="none" stroke-linecap="round"/>
    <!-- 금장 이름표 -->
    <rect x="91" y="116" width="19" height="8.5" rx="2" fill="url(#${uid}gold)" transform="rotate(-7 91 116)"/>
    <rect x="93" y="118" width="15" height="4.6" rx="1" fill="#6E4C0C" opacity=".55" transform="rotate(-7 91 116)"/>
  </svg>`;
}

/* ---------- 라이브 스튜디오 딜러 실루엣 (장식) ---------- */
export function dealerSilhouette() {
  const uid = `dlr${(dealerSilhouette.n = (dealerSilhouette.n || 0) + 1)}`;
  return `<svg class="dealer-svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${uid}a" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#241016"/><stop offset="1" stop-color="#0A0507"/>
      </linearGradient>
      <linearGradient id="${uid}b" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="rgba(246,227,163,.5)"/><stop offset="1" stop-color="rgba(246,227,163,0)"/>
      </linearGradient>
    </defs>
    <ellipse cx="60" cy="113" rx="44" ry="6" fill="rgba(0,0,0,.45)"/>
    <path d="M60 24c9.4 0 15.4 7.2 15.4 16.4S69.4 57 60 57s-15.4-7.2-15.4-16.6S50.6 24 60 24Z" fill="url(#${uid}a)"/>
    <path d="M20 113c1.6-23 18-39 40-39s38.4 16 40 39Z" fill="url(#${uid}a)"/>
    <path d="M60 24c9.4 0 15.4 7.2 15.4 16.4S69.4 57 60 57" fill="none" stroke="url(#${uid}b)" stroke-width="1.6"/>
    <path d="M20 113c1.6-23 18-39 40-39" fill="none" stroke="url(#${uid}b)" stroke-width="1.4" opacity=".8"/>
    <path d="M60 58l-8 6 8 14 8-14Z" fill="rgba(246,227,163,.16)"/>
    <circle cx="60" cy="70" r="2.4" fill="rgba(246,227,163,.45)"/>
  </svg>`;
}

