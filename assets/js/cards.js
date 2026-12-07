/* EVO CASINO · 플레이 카드 렌더러 (SVG)
   라이트닝 드래곤 타이거 · XXXtreme/라이트닝 라이트닝 바카라 화면에서 쓴다.
   - 일반(스피드) 바카라의 깔끔한 카드(.pcard)와 같은 디자인으로 통일했다.
     흰 바탕 + 얇은 이중 테두리, 좌상단/우하단(180°) 인덱스(숫자 위·무늬 아래),
     가운데 큰 무늬 하나. 숫자 배열(Pip)이나 코트 일러스트는 쓰지 않는다.
   - 뒷면: 남색 바탕 + 금색 대각선 격자 + 이중 금색 테두리(.pcard__back 과 같은 톤)
   - horizontal(obj): 3번째 카드처럼 가로로 놓이는 카드 — viewBox 를 140×100 으로 돌려 그린다
*/

const HEART = 'M50 92 C50 92 6 64 6 38 C6 20 19 8 33 8 C42 8 47 12 50 18 C53 12 58 8 67 8 C81 8 94 20 94 38 C94 64 50 92 50 92 Z';
const SPADE = 'M50 6 C50 6 86 34 86 58 C86 72 76 82 64 82 C58 82 53 78 50 72 C47 78 42 82 36 82 C24 82 14 72 14 58 C14 34 50 6 50 6 Z';
const DIAMOND = 'M50 5 L87 52 L50 99 L13 52 Z';
const CLUB = '<circle cx="50" cy="29" r="17"/><circle cx="29" cy="61" r="17"/><circle cx="71" cy="61" r="17"/><path d="M45 64 h10 l7 28 h-24 z"/>';

export const SUIT_GLYPH = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED = new Set(['h', 'd']);
/* 카드 무늬 잉크 — ♥·♦ 는 선명한 빨강, ♠·♣ 는 검정 (v20) */
const INK_RED = '#dc2626';
const INK_SUIT_RED = '#e11d48';
const INK_BLACK = '#111318';

function suitShape(suit) {
  if (suit === 'h') return `<path d="${HEART}"/>`;
  if (suit === 'd') return `<path d="${DIAMOND}"/>`;
  if (suit === 'c') return `<g>${CLUB}</g>`;
  return `<g><path d="${SPADE}"/><path d="M45 76 L55 76 L57 94 L43 94 Z"/></g>`;
}

/** 문양 하나 — x,y 중심에 size(0~100 기준) 크기로. flip 이면 180° 돌린다(카드 아래쪽). */
function pip(suit, x, y, size, flip) {
  const s = size / 100;
  const rot = flip ? ' rotate(180)' : '';
  return `<g transform="translate(${x} ${y})${rot} scale(${s}) translate(-50 -50)" fill="currentColor">${suitShape(suit)}</g>`;
}

const RANK_TEXT = (r) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[r] || String(r));
const isCourt = (r) => r === 11 || r === 12 || r === 13;

/** 좌상단 인덱스(숫자 위 + 무늬 아래). 카드 중심 180° 회전본이 우하단 인덱스가 된다.
    scale>1 이면 인덱스(숫자+무늬)를 카드 모서리 기준으로 함께 키운다 — 배당방 카드용. */
function indexBlock(rank, suit, scale = 1) {
  const t = RANK_TEXT(rank);
  const fs = t.length > 1 ? 15.5 : 20;
  const tf = scale && scale !== 1 ? ` transform="scale(${scale})"` : '';
  return `<g fill="currentColor"${tf}>
    <text x="9" y="20" font-family="Georgia,'Times New Roman',serif" font-size="${fs}" font-weight="700" letter-spacing="-.6">${t}</text>
    <g transform="translate(9.5 28) scale(.115) translate(-50 -50)">${suitShape(suit)}</g>
  </g>`;
}

/** (미사용 · 예전 실사 코트 일러스트 — 카드 디자이너를 일반 바카라 카드로 통일하며 호출을 끊었다) */
function courtArt(rank, suit) {
  const ink = '#2a2018';
  const robe = RED.has(suit) ? '#a51d2b' : '#1e2a46';
  const robe2 = RED.has(suit) ? '#d8495a' : '#3d5480';
  const gold = '#c99b32';
  const skin = '#f3d7b8';
  const hair = RED.has(suit) ? '#5b3a1e' : '#2c2620';
  const half = (() => {
    const headgear = rank === 13
      ? `<path d="M36 32 L36 19 L44 26 L50 14 L56 26 L64 19 L64 32 Z" fill="${gold}" stroke="${ink}" stroke-width="1"/>`
        + `<path d="M50 14 L50 9" stroke="${gold}" stroke-width="1.6"/><circle cx="50" cy="8" r="1.6" fill="${gold}"/>`
        + `<circle cx="50" cy="23" r="1.5" fill="#e23b4a"/><circle cx="40" cy="27" r="1.2" fill="#3b82f6"/><circle cx="60" cy="27" r="1.2" fill="#3b82f6"/>`
        + `<rect x="35" y="31" width="30" height="3.4" rx="1.2" fill="${gold}" stroke="${ink}" stroke-width=".6"/>`
      : rank === 12
        ? `<path d="M37 31 C37 19 63 19 63 31 Z" fill="${gold}" stroke="${ink}" stroke-width="1"/>`
          + `<circle cx="50" cy="12" r="2.4" fill="#e2e8f0" stroke="${ink}" stroke-width=".5"/>`
          + `<circle cx="42" cy="16" r="1.6" fill="#e23b4a"/><circle cx="58" cy="16" r="1.6" fill="#e23b4a"/>`
          + `<rect x="37" y="29" width="26" height="3" rx="1.2" fill="${gold}" stroke="${ink}" stroke-width=".6"/>`
        : `<path d="M38 31 C38 21 62 21 62 31 Z" fill="${robe2}" stroke="${ink}" stroke-width="1"/>`
          + `<rect x="37" y="29" width="26" height="3" rx="1.2" fill="${robe}" stroke="${ink}" stroke-width=".6"/>`
          + `<path d="M58 24 C64 16 68 18 71 10" stroke="${gold}" stroke-width="1.4" fill="none"/>`;
    const prop = rank === 13
      ? `<path d="M72 62 L72 26" stroke="#e2e8f0" stroke-width="2.8"/><path d="M72 24 L72 17" stroke="${gold}" stroke-width="2.8"/>`
        + `<path d="M66 36 L78 36" stroke="${gold}" stroke-width="2"/><circle cx="72" cy="58" r="3.2" fill="${skin}" stroke="${ink}" stroke-width=".6"/>`
      : rank === 12
        ? `<path d="M72 62 L72 34" stroke="#4b7b45" stroke-width="1.6"/>`
          + `<circle cx="72" cy="29" r="3.6" fill="#e23b4a"/><circle cx="67.5" cy="24" r="2.8" fill="#e23b4a"/><circle cx="76.5" cy="24" r="2.8" fill="#e23b4a"/>`
          + `<circle cx="72" cy="27" r="1.4" fill="#f6d365"/><circle cx="72" cy="58" r="3.2" fill="${skin}" stroke="${ink}" stroke-width=".6"/>`
        : `<path d="M72 62 L72 28" stroke="${gold}" stroke-width="1.8"/>`
          + `<path d="M72 30 C80 27 80 17 70 16 Z" fill="#cbd5e1" stroke="${ink}" stroke-width=".8"/>`
          + `<circle cx="72" cy="58" r="3.2" fill="${skin}" stroke="${ink}" stroke-width=".6"/>`;
    return `
      ${prop}
      <path d="M29 69 C29 57 38 50 50 50 C62 50 71 57 71 69 Z" fill="${robe}" stroke="${ink}" stroke-width="1"/>
      <path d="M50 50 L60 60 L50 69 L40 60 Z" fill="${robe2}" stroke="${ink}" stroke-width=".7"/>
      <path d="M41 51 L50 60 L59 51" fill="none" stroke="#f6e3b8" stroke-width="1.5"/>
      <path d="M44 50 L50 57 L56 50" fill="#f6e3b8" stroke="${ink}" stroke-width=".5"/>
      <rect x="47" y="44" width="6" height="6" fill="${skin}" stroke="${ink}" stroke-width=".5"/>
      <ellipse cx="50" cy="39" rx="7.4" ry="8.4" fill="${skin}" stroke="${ink}" stroke-width=".8"/>
      <path d="M42.6 39 C42.6 30.5 57.4 30.5 57.4 39 C57.4 33.5 53.6 31.6 50 31.6 C46.4 31.6 42.6 33.5 42.6 39 Z" fill="${hair}"/>
      <circle cx="47.2" cy="38.5" r=".95" fill="${ink}"/><circle cx="52.8" cy="38.5" r=".95" fill="${ink}"/>
      <path d="M48 43.6 L52 43.6" stroke="${ink}" stroke-width=".9"/>
      ${headgear}`;
  })();
  return `
    <rect x="19" y="21" width="62" height="98" rx="3" fill="#f8efd8" stroke="${ink}" stroke-width="1.3"/>
    <rect x="21.6" y="23.6" width="56.8" height="92.8" fill="none" stroke="${gold}" stroke-width=".7" opacity=".75"/>
    <g stroke="${gold}" stroke-width=".4" opacity=".22">
      <path d="M23 40 L36 23"/><path d="M23 62 L62 23"/><path d="M23 84 L79 28"/><path d="M28 119 L79 68"/><path d="M50 119 L79 90"/>
    </g>
    <g>${half}</g>
    <g transform="rotate(180 50 70)">${half}</g>
    <path d="M19 70 L81 70" stroke="${gold}" stroke-width=".9" opacity=".8"/>
    <circle cx="50" cy="70" r="3.4" fill="${gold}" stroke="${ink}" stroke-width=".5"/>`;
}

/** 카드 앞면 SVG (viewBox 0 0 100 140) — 일반 바카라 카드와 같은 단순한 디자인 */
function faceSVG(rank, suit, { rankScale = 1 } = {}) {
  const r = Number(rank);
  const red = RED.has(suit);
  const ink = red ? INK_RED : INK_BLACK;
  /* 가운데 큰 무늬도 같은 잉크색 — fill 이 없으면 SVG 기본값(검정)으로 그려져
     ♥·♦ 가 검게 보이던 버그가 있었다(v20 수정). */
  return `<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="color:${ink}">
    <rect x=".6" y=".6" width="98.8" height="138.8" rx="7.6" fill="#fffdf7" stroke="#d9d2c1" stroke-width="1.2"/>
    <rect x="3.2" y="3.2" width="93.6" height="133.6" rx="5.6" fill="none" stroke="#ece5d4" stroke-width=".8"/>
    <g transform="translate(50 70) scale(.52) translate(-50 -50)" opacity=".95" fill="${red ? INK_SUIT_RED : ink}">${suitShape(suit)}</g>
    ${indexBlock(r, suit, rankScale)}
    <g transform="rotate(180 50 70)">${indexBlock(r, suit, rankScale)}</g>
  </svg>`;
}

/** 카드 뒷면 SVG — 일반 바카라 카드와 같은 남색·금색 대각선 격자 */
function backSVG() {
  const step = 7;
  const lines = [];
  for (let i = -136; i <= 216; i += step) {
    lines.push(`M${i} 0 L${i + 128} 128`);
    lines.push(`M${i} 128 L${i + 128} 0`);
  }
  return `<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x=".6" y=".6" width="98.8" height="138.8" rx="7.6" fill="#f7f2e4" stroke="#d9d2c1" stroke-width="1.2"/>
    <svg x="4.5" y="4.5" width="91" height="131">
      <defs>
        <linearGradient id="bfill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#2E2358"/><stop offset=".62" stop-color="#171130"/><stop offset="1" stop-color="#0D0A1C"/>
        </linearGradient>
      </defs>
      <rect width="91" height="131" fill="url(#bfill)"/>
      <g stroke="#f6e3a3" stroke-width=".55" opacity=".16">${lines.map((d) => `<path d="${d}"/>`).join('')}</g>
      <rect x="2.5" y="2.5" width="86" height="126" fill="none" stroke="#d0a94b" stroke-width="1.1" opacity=".75"/>
      <rect x="4.6" y="4.6" width="81.8" height="121.8" fill="none" stroke="#d0a94b" stroke-width=".5" opacity=".35"/>
      <g fill="#e6c876" opacity=".6" transform="translate(45.5 65.5) scale(.2) translate(-50 -50)">
        ${suitShape('s')}
      </g>
    </svg>
  </svg>`;
}

/** 카드 하나 — cw(px) 로 크기 지정, flip 이면 뒷면에서 앞면으로 3D 회전 */
export function cardHTML(rank, suit, opts = {}) {
  const { horizontal = false, flip = true, cw = 44, cls = '', rankScale = 1 } = opts;
  const ink = RED.has(suit) ? INK_RED : INK_BLACK;
  const face = horizontal
    ? `<svg viewBox="0 0 140 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="rc__svg">
         <g transform="translate(140 0) rotate(90)" style="color:${ink}">${faceSVG(rank, suit, { rankScale }).replace(/<\/?svg[^>]*>/g, '')}</g>
       </svg>`
    : `<span class="rc__svg">${faceSVG(rank, suit, { rankScale })}</span>`;
  const back = `<span class="rc__svg rc__svg--back">${backSVG()}</span>`;
  const inner = flip
    ? `<span class="rc__3d"><span class="rc__side rc__side--b">${back}</span><span class="rc__side rc__side--f">${face}</span></span>`
    : `<span class="rc__3d rc__3d--static"><span class="rc__side">${face}</span></span>`;
  return `<span class="rc${horizontal ? ' is-hor' : ''}${flip ? ' rc--flip' : ''}${cls ? ` ${cls}` : ''}" style="--cw:${cw}px" data-rc="${RANK_TEXT(rank)}${SUIT_GLYPH[suit] || ''}">${inner}</span>`;
}

/** 라이트닝 무늬 카드 — 검은 카드 + 금색 프레임 + 2× + 무늬
    8× 이상은 금색 대신 빨간 프레임·네온으로 빛난다 */
export function lightningCardHTML(mult, suit, opts = {}) {
  const { cw = 58, dim = '', down = false } = opts;
  const high = Number(mult) >= 8;
  const frame = high ? '#ef4444' : '#e5b45a';
  const inner = high ? '#f87171' : '#f5c542';
  const ink = '#f4ead2';
  const glyph = SUIT_GLYPH[suit] || '♠';
  const face = down
    ? `<g stroke="${inner}" stroke-width="1.1" opacity=".55" fill="none">
         <path d="M50 34 L40 66 L52 64 L44 104 L64 62 L52 64 Z" fill="${inner}" fill-opacity=".16"/>
         <path d="M50 34 L40 66 L52 64 L44 104 L64 62 L52 64 Z"/>
       </g>`
    : `<text x="50" y="40" text-anchor="middle" font-family="Georgia,serif" font-size="${high ? 28 : 26}" font-weight="700" fill="${high ? '#ff8a80' : '#f5cf4a'}">${mult}×</text>
       <g transform="translate(50 88) scale(.5) translate(-50 -50)" fill="${ink}">${suitShape(suit)}</g>`;
  return `<span class="lcr${dim ? ` ${dim}` : ''}${down ? ' is-down' : ''}${high ? ' is-high' : ''}" style="--cw:${cw}px" data-lc-card="${down ? '' : glyph}">
    <svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="1" y="1" width="98" height="138" rx="8" fill="#141210" stroke="${frame}" stroke-width="${high ? 2.6 : 2}"/>
      <rect x="6" y="6" width="88" height="128" rx="5" fill="#0b0a09" stroke="${inner}" stroke-width=".8" opacity=".75"/>
      <g stroke="${inner}" stroke-width=".7" opacity=".35">
        <path d="M10 30 L24 18"/><path d="M90 30 L76 18"/><path d="M10 110 L24 122"/><path d="M90 110 L76 122"/>
      </g>
      ${face}
    </svg>
  </span>`;
}
