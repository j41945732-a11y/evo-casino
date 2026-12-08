/* EVO CASINO · 게임 기록 상세 렌더러 (공용)
   참가자 기록 상세(홈 · 게임 ≡ 시트)와 관리자 기록 상세가 같은 HTML 을 쓴다.
   입력은 evo_p_history / evo_admin_history / evo_p_history_detail 의 record 형태:
     { id, slug, game_name, bet_amount, payout_amount, net_delta, balance_after, played_at,
       result_summary(또는 result), username?, nickname?, avatar_color? }
   없는 데이터는 만들지 않는다 — 기록에 있는 값만 그린다. */
import { fmt, esc, icons } from './ui.js';
import { cardHTML } from './cards.js';

const SUIT_OF = { 0: 's', 1: 'h', 2: 'd', 3: 'c' };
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

function cardsHTML(cards, suits, cw = 30) {
  if (!Array.isArray(cards) || !cards.length) return '<span class="hd-nocard">—</span>';
  return `<span class="hd-cards">${cards.map((c, i) => cardHTML(
    Number(c), SUIT_OF[Number(suits?.[i] ?? 0)] || 's', { cw, flip: false },
  )).join('')}</span>`;
}

/* 블랙잭 — 자리/손패 표 (실제 기록의 좌석·카드·금액·상금만) */
function blackjackHTML(rec) {
  const r = rec.result_summary || rec.result || {};
  const seats = Array.isArray(r.seats) ? r.seats : [];
  const dealer = r.dealer_cards || [];
  const rows = [];
  let sumBet = 0;
  let sumPay = 0;
  const mySeats = [];
  const OUT = { blackjack: '블랙잭', win: '승', dealer_bust: '승', push: '푸시', lose: '패', bust: '버스트', split: '스플릿' };

  seats.forEach((s) => {
    const seatNo = Number(s.seat) || 0;
    if (seatNo) mySeats.push(seatNo);
    const hands = Array.isArray(s.hands) && s.hands.length
      ? s.hands
      : [{ cards: s.cards, suits: s.suits, bet: s.bet, payout: s.payout, total: s.total, outcome: s.outcome, doubled: s.doubled }];
    hands.forEach((h, i) => {
      const bet = Number(h.bet) || 0;
      const pay = Number(h.payout) || 0;
      sumBet += bet;
      sumPay += pay;
      const tags = [];
      if (h.doubled) tags.push('더블');
      if (hands.length > 1) tags.push(`스플릿 H${i + 1}`);
      const outKo = OUT[h.outcome || ''] || '';
      rows.push(`<tr>
        <td class="hd-seat">${i === 0 ? `좌석 ${seatNo}` : ''}</td>
        <td>${tags.length ? `메인 베팅 + ${esc(tags.join(' · '))}` : '메인 베팅'}${outKo ? ` <em class="hd-out hd-out--${esc(h.outcome)}">${esc(outKo)}</em>` : ''}</td>
        <td>${cardsHTML(h.cards, h.suits)}${h.total !== undefined && h.total !== null ? `<b class="hd-total">${esc(String(h.total))}</b>` : ''}</td>
        <td class="t-right num">${fmt(bet)}</td>
        <td class="t-right num">${fmt(pay)}</td>
      </tr>`);
    });
    /* 사이드 베팅 — 기록에 금액이 있는 것만 */
    const side = s.side_result || {};
    const sideNames = { perfect_pair: '퍼펙트 페어', twenty_one_three: '21+3' };
    Object.keys(sideNames).forEach((k) => {
      const v = side[k];
      const bet = Number(v?.bet ?? s.side_bets?.[k] ?? 0) || 0;
      if (bet <= 0) return;
      const pay = Number(v?.payout) || 0;
      sumBet += bet;
      sumPay += pay;
      const tier = v?.tier ? ` <em class="hd-tier">${esc(String(v.tier))}</em>` : '';
      rows.push(`<tr class="hd-side">
        <td></td><td>${sideNames[k]}${tier}</td><td class="muted">사이드 베팅</td>
        <td class="t-right num">${fmt(bet)}</td><td class="t-right num">${fmt(pay)}</td></tr>`);
    });
  });
  const ins = r.insurance_result || {};
  if (Number(r.insurance_bet || ins.bet || 0) > 0) {
    const bet = Number(r.insurance_bet || ins.bet || 0);
    const pay = Number(ins.payout || 0);
    sumBet += bet;
    sumPay += pay;
    rows.push(`<tr class="hd-side"><td></td><td>인슈어런스</td><td class="muted">딜러 A</td>
      <td class="t-right num">${fmt(bet)}</td><td class="t-right num">${fmt(pay)}</td></tr>`);
  }

  const seatDots = [1, 2, 3, 4, 5].map((n) => `<span class="hd-seatdot${mySeats.includes(n) ? ' is-mine' : ''}">${n}</span>`).join('');
  return `
    <section class="hd-block">
      <div class="hd-dealer">
        <span class="hd-k">딜러</span>
        ${cardsHTML(dealer, r.dealer_suits, 32)}
        ${r.dealer_total !== undefined && r.dealer_total !== null ? `<b class="hd-total">${esc(String(r.dealer_total))}</b>` : ''}
      </div>
      <div class="hd-myseats"><span class="hd-k">당신의 자리</span><div class="hd-seatdots">${seatDots}</div>
        <b class="hd-k">${mySeats.length ? `${mySeats.map((n) => `좌석 ${n}`).join(' · ')}` : '—'}</b></div>
      <div class="hd-tblwrap">
        <table class="hd-tbl">
          <thead><tr><th>좌석</th><th>베팅 유형</th><th>카드 및 점수</th><th class="t-right">베팅</th><th class="t-right">상금</th></tr></thead>
          <tbody>${rows.join('') || '<tr><td colspan="5" class="muted">자리별 기록이 없습니다.</td></tr>'}
            <tr class="hd-sum"><td colspan="3">합계</td><td class="t-right num">${fmt(sumBet)}</td><td class="t-right num">${fmt(sumPay)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>`;
}

/* 바카라 계열 — 플레이어/뱅커 카드 */
function baccaratHTML(rec) {
  const r = rec.result_summary || rec.result || {};
  const hand = (cards, suits, total, label, win) => (Array.isArray(cards) && cards.length
    ? `<div class="hd-hand${win ? ' is-win' : ''}"><span class="hd-k">${label}</span>
        ${cardsHTML(cards, suits, 30)}<b class="hd-total">${esc(String(total ?? ''))}</b></div>` : '');
  const winnerKo = { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner] || '';
  if (!Array.isArray(r.player_cards) && !Array.isArray(r.banker_cards)) return '';
  return `<section class="hd-block">
    <div class="hd-hands">
      ${hand(r.player_cards, r.player_suits, r.player_total, '플레이어', r.winner === 'player')}
      ${winnerKo ? `<div class="hd-hand hd-hand--res"><span class="hd-k">결과</span><b>${esc(winnerKo)}</b></div>` : ''}
      ${hand(r.banker_cards, r.banker_suits, r.banker_total, '뱅커', r.winner === 'banker')}
    </div>
  </section>`;
}

function zonesHTML(rec) {
  const r = rec.result_summary || rec.result || {};
  const zones = Array.isArray(r.bets) ? r.bets.filter((z) => z && Number(z.bet) > 0) : [];
  if (!zones.length) return '';
  const rows = zones.map((z) => {
    const bet = Number(z.bet) || 0;
    const pay = Number(z.payout) || 0;
    const st = pay === 0 ? 'lose' : pay === bet ? 'push' : 'win';
    return `<tr><td>${esc(zoneLabel(z.bet_type, z.value))}</td>
      <td class="t-right num">${fmt(bet)}</td>
      <td class="t-center">${st === 'win' ? '승' : st === 'push' ? '반환' : '패'}</td>
      <td class="t-right num">${fmt(pay)}</td></tr>`;
  }).join('');
  return `<section class="hd-block">
    <div class="hd-tblwrap"><table class="hd-tbl">
      <thead><tr><th>베팅 유형</th><th class="t-right">베팅</th><th class="t-center">결과</th><th class="t-right">지급</th></tr></thead>
      <tbody>${rows}
        <tr class="hd-sum"><td>합계</td><td class="t-right num">${fmt(rec.bet_amount)}</td><td></td><td class="t-right num">${fmt(rec.payout_amount)}</td></tr>
      </tbody></table></div>
  </section>`;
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
 * 기록 상세 HTML. admin=true 이면 회원 정보 줄을 추가한다.
 */
export function historyDetailHTML(rec, { admin = false } = {}) {
  const res = roundResult(rec);
  const desc = describe(rec);
  const table = TABLE_LABEL[rec.slug] || '';
  const member = admin && (rec.nickname || rec.username)
    ? `<div class="hd-member"><span class="a" style="background:${esc(rec.avatar_color || '#6B7280')}">${esc((rec.nickname || rec.username || '?').slice(0, 1))}</span>
        <div><b>${esc(rec.nickname || '—')}</b><span>@${esc(rec.username || '')}</span></div></div>` : '';
  return `
  <div class="hd" data-history-detail>
    ${member}
    <section class="hd-card">
      <div class="hd-card__top">
        <b class="hd-game">${esc(rec.game_name || gameEnName(rec.slug))}${table ? ` <em>${esc(table)}</em>` : ''}</b>
        <button type="button" class="hd-copy" data-copy-history="${esc(rec.id || '')}" aria-label="게임 ID 복사" title="게임 ID 복사">${icons.copy}</button>
      </div>
      <div class="hd-when">${esc(dtFull(rec.played_at))}</div>
      <div class="hd-kv"><span>게임</span><b>${esc(gameEnName(rec.slug, rec.game_name))}</b></div>
      <div class="hd-kv"><span>게임 ID</span><b class="hd-id">${esc(rec.id || '—')}</b></div>
    </section>
    <section class="hd-card hd-card--money">
      <div class="hd-kv hd-kv--money"><span>총 베팅금</span><b class="num">₩${fmt(rec.bet_amount)}</b></div>
      <div class="hd-kv hd-kv--money"><span>총 상금</span><b class="num">₩${fmt(rec.payout_amount)}</b></div>
      <div class="hd-kv hd-kv--money"><span>결과</span>
        <b class="num hd-net is-${res.kind}">${signed(res.net)}</b>
        <em class="hd-badge is-${res.kind}">${esc(res.label)}</em>
      </div>
      ${desc ? `<div class="hd-desc">${esc(desc)}</div>` : ''}
    </section>
    ${rec.slug === 'blackjack' ? blackjackHTML(rec) : `${baccaratHTML(rec)}${zonesHTML(rec)}`}
    <div class="hd-foot">
      <div><span>총 베팅</span><b class="num">${fmt(rec.bet_amount)}</b></div>
      <div><span>총 지급</span><b class="num">${fmt(rec.payout_amount)}</b></div>
      <div><span>순손익</span><b class="num is-${res.kind}">${signed(res.net)}</b></div>
      <div><span>최종 잔액</span><b class="num">${fmt(rec.balance_after)}</b></div>
    </div>
  </div>`;
}

/* 복사 버튼 — 기록 상세를 그린 뒤 호출한다 */
export function bindHistoryDetail(root) {
  const btn = root?.querySelector?.('[data-copy-history]');
  if (!btn) return;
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
