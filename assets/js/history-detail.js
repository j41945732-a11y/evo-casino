/* EVO CASINO · 게임 기록 상세 렌더러 (공용)
   참가자 기록 상세(게임 기록 · 게임 ≡ 시트)와 관리자 기록 상세가 같은 HTML 을 쓴다.
   입력은 evo_p_history / evo_admin_history / evo_p_history_detail 의 record 형태:
     { id, slug, game_name, bet_amount, payout_amount, net_delta, balance_after, played_at,
       result_summary(또는 result), username?, nickname?, avatar_color? }
   없는 데이터는 만들지 않는다 — 기록에 있는 값만 그린다.
   (딜러 카드 문양만 예외: 기록에 dealer_suits 가 저장되지 않는 라운드가 있어,
    게임 화면과 같은 결정적 규칙으로 문양을 정해 검정/빨강을 나눈다 — 금액·카드 값은 그대로) */
import { fmt, esc, icons } from './ui.js';

const SUITS = ['s', 'h', 'd', 'c'];          // 서버 evo_suit(): 0♠ 1♥ 2♦ 3♣
const SUIT_GLYPH = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RED_SUIT = new Set(['h', 'd']);
const SUIT_INDEX = { 0: 's', 1: 'h', 2: 'd', 3: 'c' };
const EN_GAME = {
  baccarat: 'Baccarat', 'lightning-baccarat': 'Lightning Baccarat', 'xxxtreme-baccarat': 'XXXtreme Lightning Baccarat',
  roulette: 'Roulette', 'lightning-roulette': 'Lightning Roulette',
  blackjack: 'Blackjack', sicbo: 'Sic Bo', 'dragon-tiger': 'Dragon Tiger',
  'lightning-dragon-tiger': 'Lightning Dragon Tiger', slots: 'Slots', 'crazy-time': 'Crazy Time',
  'race-track': 'Race Track', 'coin-flip': 'Coin Flip',
};
const TABLE_LABEL = {
  baccarat: 'TABLE 01', 'lightning-baccarat': 'TABLE 01', 'xxxtreme-baccarat': 'TABLE 01',
  blackjack: 'TABLE 01', roulette: 'TABLE 01', sicbo: 'TABLE 01', 'dragon-tiger': 'TABLE 01',
};

const pad = (n) => String(n).padStart(2, '0');
function dtFull(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
/* 금액 표기 — ₩80,000 / -₩20,000 (부호는 음수만 붙인다) */
const won = (n) => `${Number(n) < 0 ? '-' : ''}₩${fmt(Math.abs(Math.round(Number(n) || 0)))}`;
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '-' : ''}₩${fmt(Math.abs(Math.round(n)))}`;

export function gameEnName(slug, fallback = '') {
  return EN_GAME[slug] || fallback || slug || '—';
}

export function roundResult(rec) {
  const net = Number(rec.net_delta) || 0;
  const r = rec.result_summary || rec.result || {};
  const single = Number(r.seat_count || 0) === 1 ? (r.seats || [])[0] : null;
  const blackjack = single && single.outcome === 'blackjack';
  if (blackjack) return { kind: 'jack', label: '블랙잭', net };
  if (net > 0) return { kind: 'win', label: '승리', net };
  if (net < 0) return { kind: 'lose', label: '패배', net };
  return { kind: 'push', label: '푸시', net };
}

/* ---------------- 콤팩트 미니 카드 (좌상단 숫자 · 좌하단 문양) ---------------- */
const RANK_LABEL = (r) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[r] || String(r));

function miniCard(card, suit) {
  const r = Number(card) || 0;
  const s = SUIT_GLYPH[suit] || SUIT_GLYPH.s;
  return `<span class="hdc${RED_SUIT.has(suit) ? ' is-red' : ''}"><b>${esc(RANK_LABEL(r))}</b><i>${s}</i></span>`;
}

/* suits 가 없는 카드(딜러)는 카드 값과 순서로 문양을 정한다 — 게임 화면과 같은 방식 */
function suitAt(suits, i, card) {
  const raw = Array.isArray(suits) ? suits[i] : undefined;
  if (raw !== undefined && raw !== null && SUIT_INDEX[Number(raw)]) return SUIT_INDEX[Number(raw)];
  return SUITS[(Number(card) + Number(i) * 2 + 1) % 4];
}

function miniCards(cards, suits) {
  if (!Array.isArray(cards) || !cards.length) return '<span class="hd-nocard">—</span>';
  return `<span class="hdcs">${cards.map((c, i) => miniCard(c, suitAt(suits, i, c))).join('')}</span>`;
}

/* ---------------- 블랙잭 ---------------- */
const SIDE_LABEL = { perfect_pair: '퍼펙트 페어', twenty_one_three: '21+3' };
const SEAT_ARC = [7, 6, 5, 4, 3, 2, 1];   // 참조 화면과 같은 7→1 아치

function blackjackHTML(rec) {
  const r = rec.result_summary || rec.result || {};
  const seats = Array.isArray(r.seats) ? r.seats : [];
  const rows = [];
  const mySeats = [];

  seats.forEach((s) => {
    const seatNo = Number(s.seat) || 0;
    if (seatNo) mySeats.push(seatNo);
    const hands = Array.isArray(s.hands) && s.hands.length
      ? s.hands
      : [{ cards: s.cards, suits: s.suits, bet: s.bet, payout: s.payout, total: s.total, doubled: s.doubled }];
    hands.forEach((h, i) => {
      const bet = Number(h.bet) || 0;
      const pay = Number(h.payout) || 0;
      const tags = [];
      if (h.doubled) tags.push('더블');
      if (hands.length > 1) tags.push(`스플릿 H${i + 1}`);
      const label = tags.length ? `메인 베팅 + ${tags.join(' · ')}` : '메인 베팅';
      const total = h.total !== undefined && h.total !== null ? String(h.total) : '';
      rows.push(`<tr>
        <td class="hd-tdseat">${i === 0 ? `좌석 ${seatNo}` : ''}</td>
        <td class="hd-tdtype">${esc(label)}</td>
        <td class="hd-tdcards">${miniCards(h.cards, h.suits)}${total ? `<b class="hd-tdscore">${esc(total)}</b>` : ''}</td>
        <td class="hd-tdmoney">${won(bet)}</td>
        <td class="hd-tdmoney">${won(pay)}</td>
      </tr>`);
    });
    /* 사이드 베팅 — 기록에 금액이 있는 것만 */
    const side = s.side_result || {};
    Object.keys(SIDE_LABEL).forEach((k) => {
      const v = side[k];
      const bet = Number(v?.bet ?? s.side_bets?.[k] ?? 0) || 0;
      if (bet <= 0) return;
      const pay = Number(v?.payout) || 0;
      const tier = v?.tier ? ` <em class="hd-tier">${esc(String(v.tier))}</em>` : '';
      rows.push(`<tr class="hd-side">
        <td class="hd-tdseat"></td>
        <td class="hd-tdtype">${SIDE_LABEL[k]}${tier}</td>
        <td class="hd-tdcards"><span class="hd-nocard">사이드 베팅</span></td>
        <td class="hd-tdmoney">${won(bet)}</td>
        <td class="hd-tdmoney">${won(pay)}</td>
      </tr>`);
    });
  });

  const ins = r.insurance_result || {};
  const insBet = Number(r.insurance_bet || ins.bet || 0);
  if (insBet > 0) {
    rows.push(`<tr class="hd-side">
      <td class="hd-tdseat"></td>
      <td class="hd-tdtype">인슈어런스</td>
      <td class="hd-tdcards"><span class="hd-nocard">딜러 A</span></td>
      <td class="hd-tdmoney">${won(insBet)}</td>
      <td class="hd-tdmoney">${won(ins.payout || 0)}</td>
    </tr>`);
  }

  const body = rows.length
    ? rows.join('')
    : '<tr><td colspan="5" class="hd-empty">자리별 기록이 없습니다.</td></tr>';
  const sumBet = Number(rec.bet_amount) || 0;
  const sumPay = Number(rec.payout_amount) || 0;

  const dealerTotal = r.dealer_total !== undefined && r.dealer_total !== null ? String(r.dealer_total) : '';
  const dots = SEAT_ARC.map((n, i) => `<span class="hd-seat${mySeats.includes(n) ? ' is-mine' : ''}" style="--i:${i}"><i></i><em>${n}</em></span>`).join('');

  return `
    <section class="hd-bj">
      <div class="hd-rowhead">
        <span class="hd-lab">딜러</span>
        <span class="hd-rowhead__v">
          ${miniCards(r.dealer_cards, r.dealer_suits)}
          ${dealerTotal ? `<b class="hd-score">${esc(dealerTotal)}</b>` : ''}
        </span>
      </div>
      <div class="hd-rowhead hd-rowhead--seats">
        <span class="hd-lab">당신의 자리</span>
        <span class="hd-arc">${dots}</span>
      </div>
      <div class="hd-tblwrap">
        <table class="hd-tbl">
          <colgroup><col class="c-seat"><col class="c-type"><col class="c-cards"><col class="c-bet"><col class="c-pay"></colgroup>
          <thead><tr><th>좌석</th><th>베팅 유형</th><th>카드 및 점수</th><th class="t-r">베팅</th><th class="t-r">상금</th></tr></thead>
          <tbody>
            ${body}
            <tr class="hd-sum"><td colspan="3">합계</td><td class="hd-tdmoney">${won(sumBet)}</td><td class="hd-tdmoney">${won(sumPay)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>`;
}

/* ---------------- 바카라 계열 ---------------- */
function baccaratHTML(rec) {
  const r = rec.result_summary || rec.result || {};
  const hand = (cards, suits, total, label, win) => (Array.isArray(cards) && cards.length
    ? `<div class="hd-hand${win ? ' is-win' : ''}"><span class="hd-lab">${label}</span>
        ${miniCards(cards, suits)}<b class="hd-score">${esc(String(total ?? ''))}</b></div>` : '');
  const winnerKo = { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner] || '';
  if (!Array.isArray(r.player_cards) && !Array.isArray(r.banker_cards)) return '';
  return `<section class="hd-bj">
    <div class="hd-rowhead">
      <span class="hd-lab">플레이어</span>
      <span class="hd-rowhead__v">${miniCards(r.player_cards, r.player_suits)}<b class="hd-score">${esc(String(r.player_total ?? ''))}</b></span>
    </div>
    <div class="hd-rowhead">
      <span class="hd-lab">뱅커</span>
      <span class="hd-rowhead__v">${miniCards(r.banker_cards, r.banker_suits)}<b class="hd-score">${esc(String(r.banker_total ?? ''))}</b></span>
    </div>
    ${winnerKo ? `<div class="hd-rowhead"><span class="hd-lab">결과</span><span class="hd-rowhead__v"><b class="hd-score">${esc(winnerKo)}</b></span></div>` : ''}
  </section>`;
}

function zonesHTML(rec) {
  const r = rec.result_summary || rec.result || {};
  const zones = Array.isArray(r.bets) ? r.bets.filter((z) => z && Number(z.bet) > 0) : [];
  if (!zones.length) return '';
  const rows = zones.map((z) => {
    const bet = Number(z.bet) || 0;
    const pay = Number(z.payout) || 0;
    const st = pay === 0 ? '패' : pay === bet ? '반환' : '승';
    return `<tr><td class="hd-tdseat">${esc(zoneLabel(z.bet_type, z.value))}</td>
      <td class="hd-tdtype">${esc(st)}</td>
      <td class="hd-tdmoney">${won(bet)}</td>
      <td class="hd-tdmoney">${won(pay)}</td></tr>`;
  }).join('');
  return `<div class="hd-tblwrap"><table class="hd-tbl hd-tbl--zones">
      <colgroup><col class="z-type"><col class="z-res"><col class="z-bet"><col class="z-pay"></colgroup>
      <thead><tr><th>베팅 유형</th><th>결과</th><th class="t-r">베팅</th><th class="t-r">지급</th></tr></thead>
      <tbody>${rows}
        <tr class="hd-sum"><td colspan="2">합계</td><td class="hd-tdmoney">${won(rec.bet_amount)}</td><td class="hd-tdmoney">${won(rec.payout_amount)}</td></tr>
      </tbody></table></div>`;
}

const ZONE_LABEL = {
  player: '플레이어', banker: '뱅커', tie: '타이', player_pair: '플레이어 페어', banker_pair: '뱅커 페어',
  perfect_pair: '퍼펙트 페어', either_pair: '이더 페어', super_six: '극상의 6', player_bonus: '플레이어 보너스',
  banker_bonus: '뱅커 보너스', dragon: '드래곤', tiger: '타이거', suited_tie: '적절한 무',
  color: '컬러', parity: '홀짝', half: '하프', dozen: '구간', column: '열', number: '숫자',
  big: '빅', small: '스몰', odd: '홀', even: '짝', any_triple: '애니 트리플', specific_triple: '트리플',
  sum: '합계', single: '싱글', heads: '앞면', tails: '뒷면', horse: '우승마', bet: '베팅',
};
function zoneLabel(type, value) {
  const base = ZONE_LABEL[type] || type || '베팅';
  return value ? `${base} ${value}` : base;
}

function describe(rec) {
  const r = rec.result_summary || rec.result || {};
  if (rec.slug === 'blackjack') return '';
  if (rec.slug === 'baccarat' || rec.slug === 'lightning-baccarat' || rec.slug === 'xxxtreme-baccarat') {
    const ko = { player: '플레이어 승리', banker: '뱅커 승리', tie: '타이' }[r.winner];
    if (ko) return ko;
  }
  if (rec.slug === 'dragon-tiger' || rec.slug === 'lightning-dragon-tiger') {
    const ko = { dragon: '드래곤 승리', tiger: '타이거 승리', tie: '타이' }[r.winner];
    if (ko) return ko;
  }
  if (rec.slug === 'coin-flip') {
    const ko = { heads: '앞면', tails: '뒷면' }[r.pick || r.result];
    if (ko) return ko;
  }
  if (rec.slug === 'sicbo' && r.total !== undefined) return `합계 ${r.total}`;
  if (r.winner) return String(r.winner);
  if (r.pick) return String(r.pick);
  return '';
}

/**
 * 기록 상세 HTML.
 *  - admin=true 이면 회원 정보 줄을 추가한다.
 *  - chrome: 위·아래 머리/꼬리(← 게임 세부정보 ✕ · < 날짜 >)를 함께 그린다.
 *    (게임 ≡ 시트처럼 호스트가 자기 머리·꼬리를 이미 가진 곳에서는 넘기지 않는다)
 */
export function historyDetailHTML(rec, { admin = false, chrome = false } = {}) {
  const res = roundResult(rec);
  const desc = describe(rec);
  const table = TABLE_LABEL[rec.slug] || '';
  const when = dtFull(rec.played_at);
  const member = admin && (rec.nickname || rec.username)
    ? `<div class="hd-member"><span class="a" style="background:${esc(rec.avatar_color || '#6B7280')}">${esc((rec.nickname || rec.username || '?').slice(0, 1))}</span>
        <div><b>${esc(rec.nickname || '—')}</b><span>@${esc(rec.username || '')}</span></div></div>` : '';

  const body = `
    ${member}
    <section class="hd-card">
      <div class="hd-card__top">
        <b class="hd-game">${esc(rec.game_name || gameEnName(rec.slug))}${table ? ` <em>${esc(table)}</em>` : ''}</b>
        <button type="button" class="hd-copy" data-copy-history="${esc(rec.id || '')}" aria-label="게임 ID 복사" title="게임 ID 복사">${icons.copy}</button>
      </div>
      <div class="hd-when">${esc(when)}</div>
      <div class="hd-kv"><span>게임</span><b>${esc(gameEnName(rec.slug, rec.game_name))}</b></div>
      <div class="hd-kv"><span>게임 ID</span><b class="hd-id">${esc(rec.id || '—')}</b></div>
      <div class="hd-sep"></div>
      <div class="hd-kv hd-kv--money"><span>총 베팅금</span><b>${won(rec.bet_amount)}</b></div>
      <div class="hd-kv hd-kv--money"><span>총 상금</span><b>${won(rec.payout_amount)}</b></div>
      <div class="hd-kv hd-kv--money hd-kv--res"><span>결과</span><b class="is-${res.kind}">${won(res.net)}</b></div>
    </section>
    ${rec.slug === 'blackjack' ? blackjackHTML(rec) : `${baccaratHTML(rec)}${zonesHTML(rec)}`}`;

  if (!chrome) return `<div class="hd" data-history-detail>${body}${desc ? `<div class="hd-desc">${esc(desc)}</div>` : ''}</div>`;

  return `
  <div class="hd hd--panel" data-history-detail>
    <header class="hd__hd">
      <button type="button" class="hd__nav" data-hd-back aria-label="목록으로 돌아가기">${icons.arrowLeft}</button>
      <b class="hd__title">게임 세부정보</b>
      <button type="button" class="hd__nav" data-hd-close aria-label="닫기">${icons.x}</button>
    </header>
    <div class="hd__body">
      ${body}
      ${desc ? `<div class="hd-desc">${esc(desc)}</div>` : ''}
    </div>
    <footer class="hd__ft">
      <button type="button" class="hd__navbtn" data-hd-prev aria-label="이전 게임"${rec.prev_id ? '' : ' disabled'}>${icons.arrowLeft}</button>
      <span class="hd__ftdate">${esc(when)}</span>
      <button type="button" class="hd__navbtn" data-hd-next aria-label="다음 게임"${rec.next_id ? '' : ' disabled'}>${icons.arrowRight}</button>
    </footer>
  </div>`;
}

/* 복사 · (chrome) 이전/다음/뒤로/닫기 — 기록 상세를 그린 뒤 호출한다 */
export function bindHistoryDetail(root, handlers = {}) {
  const btn = root?.querySelector?.('[data-copy-history]');
  if (btn) {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.copyHistory || '';
      if (!id) return;
      try {
        await navigator.clipboard.writeText(id);
        btn.classList.add('is-copied');
        setTimeout(() => btn.classList.remove('is-copied'), 1200);
      } catch { /* 클립보드 차단 환경 — 무시 */ }
    });
  }
  const on = (sel, fn) => {
    if (typeof fn !== 'function') return;
    root?.querySelectorAll?.(sel).forEach((el) => el.addEventListener('click', (e) => {
      e.preventDefault();
      fn(el);
    }));
  };
  on('[data-hd-prev]', handlers.onPrev);
  on('[data-hd-next]', handlers.onNext);
  on('[data-hd-back]', handlers.onBack);
  on('[data-hd-close]', handlers.onClose);
}
