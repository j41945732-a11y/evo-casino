/* EVO CASINO · 자체 제작 SVG 아트 (외부 이미지 없음)
   게임 카드 썸네일, 로비 히어로, 인증 화면, 게임 테이블 요소를 모두 여기서 만든다. */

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
    <div class="pcard__s" style="align-self:flex-end;transform:rotate(180deg)">${SUITS[suit]}</div>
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

/* ---------- 게임 썸네일 ---------- */
function feltDefs(id) {
  return `<defs>
    <linearGradient id="felt${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#154436"/><stop offset=".55" stop-color="#0E2C24"/><stop offset="1" stop-color="#0A1F1A"/>
    </linearGradient>
    <radialGradient id="glow${id}" cx=".5" cy=".38" r=".72">
      <stop offset="0" stop-color="#4DBB94" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFF0B8"/><stop offset=".45" stop-color="#D4AF37"/><stop offset="1" stop-color="#8C6D1F"/>
    </linearGradient>
    <linearGradient id="paper${id}" x1="0" y1="0" x2=".4" y2="1">
      <stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#E4DDCB"/>
    </linearGradient>
  </defs>`;
}

function miniCard(x, y, rot, rank, suit, id, scale = 1) {
  const red = RED.has(suit);
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})">
    <rect x="-21" y="-30" width="42" height="60" rx="5" fill="url(#paper${id})" stroke="#0A0B0F" stroke-opacity=".45"/>
    <text x="-14" y="-12" font-family="Georgia,serif" font-size="15" font-weight="700" fill="${red ? '#B91C1C' : '#15171D'}">${rankOf(rank)}</text>
    <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="20" fill="${red ? '#B91C1C' : '#15171D'}" opacity=".82">${SUITS[suit]}</text>
    <text x="14" y="26" text-anchor="end" font-family="Georgia,serif" font-size="11" fill="${red ? '#B91C1C' : '#15171D'}" opacity=".62">${SUITS[suit]}</text>
  </g>`;
}

function chipStack(cx, cy, id, colors = ['#B33A3A', '#1F3A5F', '#2E7D5B']) {
  let out = '';
  colors.forEach((c, i) => {
    const y = cy - i * 7;
    out += `<g transform="translate(${cx} ${y})">
      <ellipse cx="0" cy="0" rx="21" ry="8.5" fill="${c}"/>
      <ellipse cx="0" cy="-2.4" rx="21" ry="8.5" fill="${c}" stroke="#000" stroke-opacity=".28"/>
      <ellipse cx="0" cy="-2.4" rx="21" ry="8.5" fill="none" stroke="#FFF" stroke-opacity=".24" stroke-dasharray="3.4 3.4"/>
    </g>`;
  });
  return out;
}

const artCache = new Map();
export function gameArt(slug, seed = 0) {
  const key = `${slug}:${seed}`;
  if (artCache.has(key)) return artCache.get(key);
  const id = `${slug.replace(/[^a-z0-9]/g, '')}${seed || ''}`;
  const svg = `<svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${slug}">${artBody(slug, id)}</svg>`;
  artCache.set(key, svg);
  return svg;
}

function artBody(slug, id) {
  switch (slug) {
    case 'baccarat': return `${feltDefs(id)}
      <rect width="320" height="200" fill="url(#felt${id})"/>
      <rect width="320" height="200" fill="url(#glow${id})"/>
      <ellipse cx="160" cy="104" rx="118" ry="72" fill="none" stroke="url(#gold${id})" stroke-opacity=".35" stroke-width="1.2"/>
      <ellipse cx="160" cy="104" rx="96" ry="58" fill="none" stroke="url(#gold${id})" stroke-opacity=".18" stroke-dasharray="4 6"/>
      ${chipStack(64, 158, id, ['#8C2B2B', '#1F3A5F', '#2E7D5B'])}
      ${miniCard(136, 104, -13, 1, 's', id, 1.22)}
      ${miniCard(184, 100, 9, 12, 'h', id, 1.22)}
      <g transform="translate(262 54)"><circle r="22" fill="#0A0C12" stroke="url(#gold${id})" stroke-opacity=".55"/>
        <text y="6" text-anchor="middle" font-family="Georgia,serif" font-size="16" font-weight="700" fill="#F5D061">B</text></g>`;

    case 'roulette': {
      const segs = 24;
      let paths = '';
      for (let i = 0; i < segs; i++) {
        const n = ROULETTE_ORDER[Math.floor(i * ROULETTE_ORDER.length / segs)];
        const c = n === 0 ? '#0E7A5A' : ROULETTE_RED.has(n) ? '#B33A3A' : '#191C24';
        paths += `<path d="${sector(160, 100, 46, 84, i * (360 / segs), (i + 1) * (360 / segs))}" fill="${c}" stroke="#05070A" stroke-width=".8"/>`;
      }
      return `<defs>
        <radialGradient id="rg${id}" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#2A2E3A"/><stop offset="1" stop-color="#0A0B10"/></radialGradient>
        <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF0B8"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#7A5F18"/></linearGradient>
      </defs>
      <rect width="320" height="200" fill="#0B0D13"/>
      <rect width="320" height="200" fill="url(#rg${id})" opacity=".9"/>
      <circle cx="160" cy="100" r="90" fill="#0A0C11" stroke="url(#gold${id})" stroke-width="2.4"/>
      <circle cx="160" cy="100" r="86" fill="none" stroke="#F5D061" stroke-opacity=".28"/>
      ${paths}
      <circle cx="160" cy="100" r="45" fill="url(#rg${id})" stroke="url(#gold${id})" stroke-width="1.6"/>
      <circle cx="160" cy="100" r="30" fill="none" stroke="#F5D061" stroke-opacity=".3" stroke-dasharray="2 4"/>
      <g stroke="#FFF6DA" stroke-opacity=".85"><line x1="160" y1="100" x2="160" y2="82" stroke-width="2.4"/></g>
      <circle cx="160" cy="100" r="5" fill="url(#gold${id})"/>
      <g fill="#F5D061" opacity=".7"><circle cx="160" cy="12" r="2.4"/><circle cx="248" cy="100" r="2.4"/><circle cx="160" cy="188" r="2.4"/><circle cx="72" cy="100" r="2.4"/></g>`;
    }

    case 'blackjack': return `${feltDefs(id)}
      <rect width="320" height="200" fill="url(#felt${id})"/>
      <rect width="320" height="200" fill="url(#glow${id})"/>
      <ellipse cx="160" cy="110" rx="120" ry="66" fill="none" stroke="url(#gold${id})" stroke-opacity=".28"/>
      ${miniCard(116, 112, -16, 1, 's', id, 1.28)}
      ${miniCard(160, 104, -2, 13, 'h', id, 1.28)}
      ${miniCard(204, 110, 13, 7, 'd', id, 1.28)}
      <g transform="translate(252 52)">
        <circle r="24" fill="#0A0C12" stroke="url(#gold${id})" stroke-opacity=".6"/>
        <text y="7" text-anchor="middle" font-family="Georgia,serif" font-size="18" font-weight="700" fill="#F5D061">21</text>
      </g>`;

    case 'sicbo': return `<defs>
        <linearGradient id="pf${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#241E3F"/><stop offset="1" stop-color="#100D1D"/></linearGradient>
        <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF0B8"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#7A5F18"/></linearGradient>
        <linearGradient id="die${id}" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#DCD4C2"/></linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#pf${id})"/>
      <ellipse cx="160" cy="112" rx="126" ry="62" fill="none" stroke="url(#gold${id})" stroke-opacity=".3"/>
      ${die(96, 108, -12, 5, id)}
      ${die(160, 96, 4, 3, id)}
      ${die(224, 112, 14, 6, id)}`;

    case 'dragon-tiger': return `<defs>
        <linearGradient id="df${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A1414"/><stop offset=".55" stop-color="#1A0C10"/><stop offset="1" stop-color="#0C1424"/></linearGradient>
        <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF0B8"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#7A5F18"/></linearGradient>
        <linearGradient id="paper${id}" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#E4DDCB"/></linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#df${id})"/>
      <path d="M160 0v200" stroke="url(#gold${id})" stroke-opacity=".4" stroke-width="1.2"/>
      <text x="52" y="120" font-family="Georgia,serif" font-size="72" fill="#F87171" opacity=".22">龍</text>
      <text x="268" y="120" text-anchor="end" font-family="Georgia,serif" font-size="72" fill="#60A5FA" opacity=".22">虎</text>
      ${miniCard(120, 104, -8, 13, 's', id, 1.16)}
      ${miniCard(200, 104, 8, 9, 'd', id, 1.16)}
      <text x="160" y="188" text-anchor="middle" font-family="Georgia,serif" font-size="11" letter-spacing="6" fill="#F5D061" opacity=".7">DRAGON · TIGER</text>`;

    case 'slots': return `<defs>
        <linearGradient id="sf${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A0F22"/><stop offset="1" stop-color="#12060C"/></linearGradient>
        <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF0B8"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#7A5F18"/></linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#sf${id})"/>
      <g transform="translate(160 104)">
        <rect x="-118" y="-62" width="236" height="124" rx="16" fill="#08070B" stroke="url(#gold${id})" stroke-opacity=".55" stroke-width="1.4"/>
        ${[0, 1, 2].map((i) => `<g transform="translate(${-76 + i * 76} 0)">
          <rect x="-34" y="-50" width="68" height="100" rx="9" fill="#151926" stroke="#FFF" stroke-opacity=".08"/>
          ${i === 0 ? `<text y="18" text-anchor="middle" font-family="Georgia,serif" font-size="46" font-weight="700" fill="#F5D061">7</text>` : ''}
          ${i === 1 ? symbolSVG('diamond', 0, 6, 44) : ''}
          ${i === 2 ? symbolSVG('bell', 0, 4, 42) : ''}
        </g>`).join('')}
        <rect x="-118" y="-62" width="236" height="124" rx="16" fill="none" stroke="#F5D061" stroke-opacity=".18"/>
      </g>`;

    case 'crazy-time': {
      const segs = [
        { c: '#8B5CF6', t: '1x' }, { c: '#22C55E', t: '2x' }, { c: '#F59E0B', t: '5x' }, { c: '#EF4444', t: '10x' },
        { c: '#06B6D4', t: 'C' }, { c: '#EC4899', t: 'F' }, { c: '#EAB308', t: 'P' }, { c: '#1F2937', t: '×' },
      ];
      let paths = '';
      segs.forEach((s2, i) => {
        const a0 = i * 45 + 6, a1 = (i + 1) * 45 - 6;
        paths += `<path d="${sector(160, 100, 30, 82, a0, a1)}" fill="${s2.c}" stroke="#0A0812" stroke-width="1.4"/>`;
        const [tx, ty] = P(160, 100, 60, (a0 + a1) / 2 + 4);
        paths += `<text x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="middle" font-family="Georgia,serif" font-size="12" font-weight="700" fill="#0B0710" opacity=".85">${s2.t}</text>`;
      });
      return `<defs>
        <radialGradient id="cg${id}" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="#2A1B4A"/><stop offset="1" stop-color="#0A0712"/></radialGradient>
        <linearGradient id="gold${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF0B8"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#7A5F18"/></linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#cg${id})"/>
      <circle cx="160" cy="100" r="90" fill="#0B0812" stroke="url(#gold${id})" stroke-width="2.2"/>
      ${paths}
      <circle cx="160" cy="100" r="28" fill="#0B0812" stroke="url(#gold${id})" stroke-width="2"/>
      <text x="160" y="106" text-anchor="middle" font-family="Georgia,serif" font-size="14" fill="#F5D061">EVO</text>
      <path d="M160 4 l9 16 h-18 z" fill="#F5D061"/>
      <g fill="#F5D061" opacity=".45"><circle cx="36" cy="30" r="2"/><circle cx="286" cy="40" r="2.6"/><circle cx="270" cy="170" r="2"/><circle cx="44" cy="164" r="2.4"/></g>`;
    }

    case 'coin-flip': return `<defs>
        <radialGradient id="bg${id}" cx=".5" cy=".35" r=".85"><stop offset="0" stop-color="#0E2C3A"/><stop offset="1" stop-color="#050A0F"/></radialGradient>
        <linearGradient id="coin${id}" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#FFF6CE"/><stop offset=".45" stop-color="#E4C25A"/><stop offset=".8" stop-color="#A9822A"/><stop offset="1" stop-color="#6E5317"/></linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#bg${id})"/>
      <g opacity=".22" stroke="#7DD3FC"><path d="M20 150 Q 90 40 160 110 T 300 60" fill="none" stroke-width="2" stroke-dasharray="6 8"/></g>
      <ellipse cx="160" cy="118" rx="52" ry="14" fill="#000" opacity=".45"/>
      <g transform="translate(160 96)">
        <ellipse rx="52" ry="52" fill="url(#coin${id})" stroke="#F7E7A6" stroke-width="2"/>
        <ellipse rx="43" ry="43" fill="none" stroke="#6E5317" stroke-opacity=".45" stroke-width="1.4" stroke-dasharray="3 4"/>
        <text y="14" text-anchor="middle" font-family="Georgia,serif" font-size="40" font-weight="700" fill="#5C4410" opacity=".9">E</text>
      </g>
      <g stroke="#F5D061" stroke-opacity=".55" stroke-width="2" stroke-linecap="round">
        <path d="M84 54l14 6"/><path d="M240 140l14 6"/><path d="M232 46l10 10"/>
      </g>`;
    default: return `<rect width="320" height="200" fill="#101319"/>`;
  }
}

function die(x, y, rot, value, id) {
  const faces = {
    1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]],
    4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
    6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
  };
  const pips = (faces[value] || []).map(([cx, cy]) => `<circle cx="${-14 + cx * 14}" cy="${-14 + cy * 14}" r="4.1" fill="#22262F"/>`).join('');
  return `<g transform="translate(${x} ${y}) rotate(${rot})">
    <rect x="-27" y="-27" width="54" height="54" rx="11" fill="url(#die${id})" stroke="#0A0B10" stroke-opacity=".25"/>
    <rect x="-22" y="-22" width="44" height="44" rx="8" fill="none" stroke="#000" stroke-opacity=".06"/>
    ${pips}
  </g>`;
}

/* ---------- 슬롯 심볼 ---------- */
export function symbolSVG(name, x = 0, y = 0, size = 48) {
  const g = `<svg x="${x}" y="${y}" viewBox="-26 -26 52 52" width="${size}" height="${size}" aria-hidden="true"><g>`;
  const body = {
    cherry: `<g><circle cx="-9" cy="8" r="9" fill="#E11D48"/><circle cx="10" cy="11" r="7.5" fill="#BE123C"/><path d="M-9 0C-4-8 2-11 9-12" stroke="#4ADE80" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M10 4C12-4 16-7 20-8" stroke="#22C55E" stroke-width="2.6" fill="none" stroke-linecap="round"/>`,
    lemon: `<g><ellipse cx="0" cy="2" rx="14" ry="11" fill="#FACC15"/><ellipse cx="-4" cy="-1" rx="7" ry="4.5" fill="#FEF08A" opacity=".7"/><path d="M2-9l6-4" stroke="#65A30D" stroke-width="3" stroke-linecap="round"/></g>`,
    bell: `<g><path d="M0-14c7 0 11 5 11 12 0 4 2 5 3 7H-14c1-2 3-3 3-7 0-7 4-12 11-12Z" fill="#FBBF24"/><rect x="-5" y="6" width="10" height="4" rx="2" fill="#B45309"/><circle cx="0" cy="12" r="3" fill="#F59E0B"/><path d="M-3-6c1-3 3-4 5-4" stroke="#FEF3C7" stroke-width="2" fill="none" stroke-linecap="round"/></g>`,
    bar: `<g><rect x="-15" y="-8" width="30" height="17" rx="4" fill="#0EA5E9"/><rect x="-15" y="-8" width="30" height="6" rx="3" fill="#7DD3FC" opacity=".7"/><text y="6" text-anchor="middle" font-family="Georgia,serif" font-size="12" font-weight="700" fill="#082F49">BAR</text></g>`,
    seven: `<g><text y="13" text-anchor="middle" font-family="Georgia,serif" font-size="40" font-weight="700" fill="#F43F5E" stroke="#7F1D1D" stroke-width="1.2">7</text></g>`,
    diamond: `<g><path d="M0-16L14-2 0 16-14-2Z" fill="#67E8F9"/><path d="M0-16L14-2 0-2Z" fill="#A5F3FC" opacity=".85"/><path d="M0-2L14-2 0 16Z" fill="#22D3EE"/><path d="M-14-2H14" stroke="#0E7490" stroke-width="1.2" opacity=".5"/></g>`,
  }[name] || '';
  return `${g}${body}</g></svg>`;
}

/* ---------- 로비 히어로 ---------- */
export function heroArt() {
  let wheel = '';
  for (let i = 0; i < 16; i++) {
    const c = i % 2 ? '#B33A3A' : '#15181F';
    wheel += `<path d="${sector(210, 120, 62, 108, i * 22.5, (i + 1) * 22.5)}" fill="${c}" stroke="#08090C" stroke-width="1.4"/>`;
  }
  return `<svg viewBox="0 0 400 300" role="img" aria-label="EVO CASINO 프리미엄 가상 카지노">
    <defs>
      <linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF3C4"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#8A6A1D"/></linearGradient>
      <linearGradient id="hp" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#FFFDF6"/><stop offset="1" stop-color="#DFD7C4"/></linearGradient>
      <radialGradient id="hgl" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#D4AF37" stop-opacity=".28"/><stop offset="1" stop-color="#D4AF37" stop-opacity="0"/></radialGradient>
    </defs>
    <circle cx="210" cy="118" r="150" fill="url(#hgl)"/>
    <g transform="rotate(-8 210 120)">
      <circle cx="210" cy="120" r="116" fill="#0A0C11" stroke="url(#hg)" stroke-width="3"/>
      <circle cx="210" cy="120" r="111" fill="none" stroke="#F5D061" stroke-opacity=".22"/>
      ${wheel}
      <circle cx="210" cy="120" r="62" fill="#0C0E14" stroke="url(#hg)" stroke-width="2"/>
      <circle cx="210" cy="120" r="46" fill="none" stroke="#F5D061" stroke-opacity=".3" stroke-dasharray="3 5"/>
      <g stroke="url(#hg)" stroke-width="2.2"><path d="M210 120L210 90"/></g>
      <circle cx="210" cy="120" r="7" fill="url(#hg)"/>
    </g>
    <g transform="translate(96 214) rotate(-16)">
      <rect x="-30" y="-42" width="60" height="84" rx="7" fill="url(#hp)" stroke="#0A0B0F" stroke-opacity=".4"/>
      <text x="-20" y="-14" font-family="Georgia,serif" font-size="22" font-weight="700" fill="#B91C1C">A</text>
      <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="26" fill="#B91C1C">♥</text>
      <text x="20" y="34" text-anchor="end" font-family="Georgia,serif" font-size="13" fill="#B91C1C" opacity=".6">♥</text>
    </g>
    <g transform="translate(150 236) rotate(6)">
      <rect x="-30" y="-42" width="60" height="84" rx="7" fill="url(#hp)" stroke="#0A0B0F" stroke-opacity=".4"/>
      <text x="-20" y="-14" font-family="Georgia,serif" font-size="22" font-weight="700" fill="#15171D">K</text>
      <text x="0" y="16" text-anchor="middle" font-family="Georgia,serif" font-size="26" fill="#15171D">♠</text>
      <text x="20" y="34" text-anchor="end" font-family="Georgia,serif" font-size="13" fill="#15171D" opacity=".6">♠</text>
    </g>
    <g transform="translate(318 232)">
      ${[0, 1, 2, 3].map((i) => `<g transform="translate(0 ${-i * 9})">
        <ellipse rx="34" ry="13" fill="${['#8C2B2B', '#1F3A5F', '#2E7D5B', '#8C2B2B'][i]}"/>
        <ellipse cy="-3" rx="34" ry="13" fill="${['#A83535', '#26496F', '#37906A', '#A83535'][i]}" stroke="#000" stroke-opacity=".2"/>
        <ellipse cy="-3" rx="34" ry="13" fill="none" stroke="#FFF" stroke-opacity=".3" stroke-dasharray="4 4"/>
      </g>`).join('')}
    </g>
    <g fill="#F5D061" opacity=".55"><circle cx="64" cy="70" r="2.4"/><circle cx="344" cy="84" r="3"/><circle cx="330" cy="42" r="2"/><circle cx="60" cy="150" r="2"/></g>
  </svg>`;
}

/* ---------- 인증 화면 아트 ---------- */
export function authArt() {
  return `<svg viewBox="0 0 360 300" role="img" aria-label="EVO CASINO 칩">
    <defs>
      <linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF3C4"/><stop offset=".5" stop-color="#D4AF37"/><stop offset="1" stop-color="#7A5F18"/></linearGradient>
      <radialGradient id="agl" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#D4AF37" stop-opacity=".3"/><stop offset="1" stop-color="#D4AF37" stop-opacity="0"/></radialGradient>
    </defs>
    <circle cx="180" cy="146" r="140" fill="url(#agl)"/>
    <g transform="rotate(-6 180 150)">
      <ellipse cx="180" cy="232" rx="86" ry="22" fill="#000" opacity=".45"/>
      <circle cx="180" cy="150" r="92" fill="#0E1017" stroke="url(#ag)" stroke-width="3"/>
      <circle cx="180" cy="150" r="80" fill="none" stroke="#F5D061" stroke-opacity=".4" stroke-dasharray="7 6"/>
      <circle cx="180" cy="150" r="54" fill="none" stroke="#F5D061" stroke-opacity=".22"/>
      <text x="180" y="164" text-anchor="middle" font-family="Georgia,serif" font-size="34" font-weight="700" letter-spacing="2" fill="#F5D061">EVO</text>
      <text x="180" y="184" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="8" letter-spacing="4" fill="#D4AF37" opacity=".7">CASINO</text>
    </g>
    <g transform="translate(78 96) rotate(-18)">
      <rect x="-26" y="-36" width="52" height="72" rx="6" fill="#FFFDF6" stroke="#0A0B0F" stroke-opacity=".35"/>
      <text x="-17" y="-12" font-family="Georgia,serif" font-size="19" font-weight="700" fill="#B91C1C">Q</text>
      <text x="0" y="14" text-anchor="middle" font-family="Georgia,serif" font-size="22" fill="#B91C1C">♦</text>
    </g>
    <g transform="translate(288 208) rotate(13)">
      <rect x="-26" y="-36" width="52" height="72" rx="6" fill="#FFFDF6" stroke="#0A0B0F" stroke-opacity=".35"/>
      <text x="-17" y="-12" font-family="Georgia,serif" font-size="19" font-weight="700" fill="#15171D">J</text>
      <text x="0" y="14" text-anchor="middle" font-family="Georgia,serif" font-size="22" fill="#15171D">♣</text>
    </g>
    <g fill="#F5D061" opacity=".5"><circle cx="60" cy="52" r="2.2"/><circle cx="306" cy="86" r="2.6"/><circle cx="318" cy="266" r="2"/><circle cx="44" cy="238" r="2.2"/></g>
  </svg>`;
}

/* ---------- 카드/심볼 공용 (게임 화면) ---------- */
export const suitFor = (i) => ['s', 'h', 'd', 'c'][i % 4];
