/* EVO CASINO · 8개 게임 화면 (라이브 테이블 UI)
   모든 결과는 서버(evo-api /play)가 만들고, 화면은 그 결과로만 애니메이션한다.
   같은 베팅을 다시 보낼 때는 같은 idempotency_key 를 재사용해 이중 차감을 막는다. */

import { api } from './api.js?v=20261205e';
import {
  fmt, shortChips, icons, toast, randKey, esc, describeResult, outcomeKind, rankLabel, segmentKo,
} from './ui.js?v=20261205e';
import {
  cardFaceHTML, cardPlaceholder, symbolSVG, rouletteColor,
  ROULETTE_ORDER, ROULETTE_RED,
} from './art.js?v=20261205e';

/* ---------------- 공통 ---------------- */
const pickKo = { player: '플레이어', banker: '뱅커', tie: '타이', dragon: '드래곤', tiger: '타이거', heads: '앞면', tails: '뒷면' };

const rouletteLabel = (type, value) => {
  if (type === 'color') return value === 'red' ? '레드' : '블랙';
  if (type === 'parity') return value === 'odd' ? '홀' : '짝';
  if (type === 'half') return value === 'low' ? '1–18' : '19–36';
  if (type === 'dozen') return `${value}구간`;
  if (type === 'column') return `${value}열`;
  if (type === 'number') return `숫자 ${value}`;
  return value || type;
};

/* ============================================================
   게임 정의
   ============================================================ */
const DEFS = {
  /* ============ 바카라 ============ */
  baccarat: {
    theme: 'felt--baccarat', tag: 'LIVE TABLE', action: '베팅 · 딜',
    needsPick: true, hint: '뱅커 · 플레이어 · 타이 중 한 곳을 선택하세요',
    note: '플레이어 2.00배 · 뱅커 1.95배 · 타이 9.00배 · 타이 시 P/B 반환',
    pays: [['플레이어', '2.00×'], ['뱅커', '1.95×'], ['타이', '9.00×']],
    stage: () => `
      <div class="bac">
        <div class="bac__brand">EVO BACCARAT</div>
        <button type="button" class="zone bac__zone bac__zone--banker" data-zone-type="banker" data-zone-value="" data-zone-label="뱅커">
          <span class="l"><b>BANKER</b><span>1.95×</span></span>
          <span class="bac__handwrap"><span class="hand" data-hand="banker">${cardPlaceholder()}${cardPlaceholder()}</span></span>
          <span class="bac__tot"><small>TOTAL</small><b data-total="banker">—</b></span>
        </button>
        <div class="bac__vs">
          <button type="button" class="zone bac__tie" data-zone-type="tie" data-zone-value="" data-zone-label="타이">TIE · 9.00×</button>
        </div>
        <button type="button" class="zone bac__zone bac__zone--player" data-zone-type="player" data-zone-value="" data-zone-label="플레이어">
          <span class="l"><b>PLAYER</b><span>2.00×</span></span>
          <span class="bac__handwrap"><span class="hand" data-hand="player">${cardPlaceholder()}${cardPlaceholder()}</span></span>
          <span class="bac__tot"><small>TOTAL</small><b data-total="player">—</b></span>
        </button>
      </div>`,
    clearStage(s) {
      ['player', 'banker'].forEach((k) => {
        const hand = s.q(`[data-hand="${k}"]`);
        if (hand) hand.innerHTML = cardPlaceholder() + cardPlaceholder();
        const tot = s.q(`[data-total="${k}"]`);
        if (tot) tot.textContent = '—';
        s.q(`[data-zone-type="${k}"]`)?.classList.remove('is-win');
      });
      s.q('[data-zone-type="tie"]')?.classList.remove('is-win');
    },
    async animate(s, res) {
      const r = res.result || {};
      await s.wait(380);
      const hands = { player: r.player_cards || [], banker: r.banker_cards || [] };
      const maxLen = Math.max(hands.player.length, hands.banker.length);
      for (let i = 0; i < maxLen; i++) {
        for (const side of ['banker', 'player']) {
          const card = hands[side][i];
          if (card === undefined) continue;
          const hand = s.q(`[data-hand="${side}"]`);
          const target = hand?.querySelector('.pcard--empty, .pcard--back');
          const html = cardFaceHTML(card, s.suitFor(side, i, card), { delay: 0 });
          if (target) target.outerHTML = html; else hand?.insertAdjacentHTML('beforeend', html);
          await s.wait(150);
        }
      }
      const pt = s.q('[data-total="player"]'); if (pt) pt.textContent = r.player_total ?? '—';
      const bt = s.q('[data-total="banker"]'); if (bt) bt.textContent = r.banker_total ?? '—';
      const winner = r.winner === 'tie' ? 'tie' : r.winner;
      s.q(`[data-zone-type="${winner}"]`)?.classList.add('is-win');
      const tie = s.q('[data-zone-type="tie"]');
      if (tie) tie.textContent = r.winner === 'tie' ? 'TIE · 적중' : 'TIE · 9.00×';
    },
    bead: (r) => (r?.winner === 'player' ? ['P', 'p'] : r?.winner === 'banker' ? ['B', 'b'] : ['T', 't']),
  },

  /* ============ 룰렛 ============ */
  roulette: {
    theme: 'felt--roulette', tag: 'LIVE TABLE', action: '스핀',
    needsPick: true, hint: '룰렛 보드에서 베팅 구역을 선택하세요',
    note: '컬러 · 홀짝 · 하프 2배 · 더즌 · 컬럼 3배 · 숫자 36배',
    pays: [['컬러/홀짝', '2×'], ['더즌/컬럼', '3×'], ['숫자', '36×']],
    stage: () => {
      const nums = Array.from({ length: 36 }, (_, i) => i + 1);
      return `
      <div class="rl">
        <div class="rl__wheel"><canvas width="600" height="600" aria-label="유러피언 룰렛 휠"></canvas><div class="rl__num" data-number>—</div></div>
        <div class="rl__board">
          <div class="rl__main">
            <button type="button" class="zone rl__zero" data-zone-type="number" data-zone-value="0" data-zone-label="숫자 0">0</button>
            <div class="rl__nums">
              ${nums.map((n) => `<button type="button" class="zone rln ${ROULETTE_RED.has(n) ? 'red' : 'black'}" data-zone-type="number" data-zone-value="${n}" data-zone-label="숫자 ${n}">${n}</button>`).join('')}
            </div>
            <div class="rl__cols">
              ${[3, 2, 1].map((c) => `<button type="button" class="zone rl__col" data-zone-type="column" data-zone-value="${c}" data-zone-label="${c}열">2:1</button>`).join('')}
            </div>
          </div>
          <div class="rl__dozens">
            ${[1, 2, 3].map((d) => `<button type="button" class="zone rl__dozen" data-zone-type="dozen" data-zone-value="${d}" data-zone-label="${d}구간">${d === 1 ? '1st' : d === 2 ? '2nd' : '3rd'} 12</button>`).join('')}
          </div>
          <div class="rl__outside">
            <button type="button" class="zone rl__out" data-zone-type="half" data-zone-value="low" data-zone-label="1–18">1–18</button>
            <button type="button" class="zone rl__out" data-zone-type="parity" data-zone-value="even" data-zone-label="짝">EVEN</button>
            <button type="button" class="zone rl__out red" data-zone-type="color" data-zone-value="red" data-zone-label="레드">RED</button>
            <button type="button" class="zone rl__out black" data-zone-type="color" data-zone-value="black" data-zone-label="블랙">BLACK</button>
            <button type="button" class="zone rl__out" data-zone-type="parity" data-zone-value="odd" data-zone-label="홀">ODD</button>
            <button type="button" class="zone rl__out" data-zone-type="half" data-zone-value="high" data-zone-label="19–36">19–36</button>
          </div>
          <p class="rl__hint">아래쪽 1–18 · EVEN · RED · BLACK · ODD · 19–36 · 12개 묶음(더즌) · 세로줄(컬럼)</p>
        </div>
      </div>`;
    },
    init(s) { s.wheel = new Wheel(s.q('canvas')); s.wheel.draw(0); },
    clearStage(s) {
      const el = s.q('[data-number]');
      if (el) { el.textContent = '—'; el.className = 'rl__num'; }
    },
    async animate(s, res) {
      const n = res.result?.number ?? 0;
      await s.wheel.spinTo(n);
      const el = s.q('[data-number]');
      el.textContent = String(n);
      el.className = `rl__num ${rouletteColor(n)}`;
    },
    bead: (r) => [String(r?.number ?? '—'), r?.color === 'red' ? 'r' : r?.color === 'black' ? 'k' : 'g'],
  },

  /* ============ 블랙잭 ============ */
  blackjack: {
    theme: 'felt--blackjack', tag: 'TABLE', action: '딜 & 스탠드',
    needsPick: false, hint: '딜을 누르면 서버가 기본 전략으로 자동 진행합니다',
    note: '블랙잭 2.50배 · 승리 2.00배 · 푸시 1.00배 · 17 미만 자동 히트',
    pays: [['블랙잭', '2.50×'], ['승리', '2.00×'], ['푸시', '1.00×']],
    stage: () => `
      <div class="bj">
        <svg class="bj__arc" viewBox="0 0 700 320" preserveAspectRatio="none" aria-hidden="true">
          <defs><path id="bjArcPath" d="M62,316 A288,268 0 0 1 638,316"/></defs>
          <path d="M62,316 A288,268 0 0 1 638,316" fill="none" stroke="rgba(246,227,163,.32)" stroke-width="2"/>
          <path d="M108,316 A242,226 0 0 1 592,316" fill="none" stroke="rgba(246,227,163,.12)" stroke-dasharray="7 9"/>
        </svg>
        <div class="bj__seat bj__seat--dealer">
          <span class="seat-label">DEALER <b class="bj__total" data-total="dealer">—</b></span>
          <span class="hand" data-hand="dealer">${cardPlaceholder()}${cardPlaceholder()}</span>
        </div>
        <div class="bj__center">
          <button type="button" class="zone bj__deal" data-zone-type="deal" data-zone-value="" data-zone-label="딜">DEAL</button>
          <span class="bj__line" data-outcome-line>BLACKJACK PAYS 3:2</span>
        </div>
        <div class="bj__seat bj__seat--player">
          <span class="seat-label">PLAYER <b class="bj__total" data-total="player">—</b></span>
          <span class="hand" data-hand="player">${cardPlaceholder()}${cardPlaceholder()}</span>
        </div>
      </div>`,
    clearStage(s) {
      ['dealer', 'player'].forEach((k) => {
        const hand = s.q(`[data-hand="${k}"]`);
        if (hand) hand.innerHTML = cardPlaceholder() + cardPlaceholder();
        const t = s.q(`[data-total="${k}"]`); if (t) t.textContent = '—';
        s.q(`[data-hand="${k}"]`)?.closest('.bj__seat')?.classList.remove('is-win');
      });
      const line = s.q('[data-outcome-line]');
      if (line) line.textContent = 'BLACKJACK PAYS 3:2';
    },
    async animate(s, res) {
      const r = res.result || {};
      await s.wait(360);
      const p = r.player_cards || [];
      const d = r.dealer_cards || [];
      const maxLen = Math.max(p.length, d.length);
      for (let i = 0; i < maxLen; i++) {
        for (const side of ['dealer', 'player']) {
          const cards = side === 'player' ? p : d;
          if (cards[i] === undefined) continue;
          const hand = s.q(`[data-hand="${side}"]`);
          const target = hand?.querySelector('.pcard--empty, .pcard--back');
          const html = cardFaceHTML(cards[i], s.suitFor(side, i, cards[i]), { delay: 0 });
          if (target) target.outerHTML = html; else hand?.insertAdjacentHTML('beforeend', html);
          await s.wait(120);
        }
      }
      s.q('[data-total="player"]').textContent = r.player_total ?? '—';
      s.q('[data-total="dealer"]').textContent = r.dealer_total ?? '—';
      const winSide = ['blackjack', 'win', 'dealer_bust'].includes(r.outcome) ? 'player' : ['lose', 'bust'].includes(r.outcome) ? 'dealer' : '';
      if (winSide) s.q(`[data-hand="${winSide}"]`)?.closest('.bj__seat')?.classList.add('is-win');
      s.q('[data-outcome-line]').textContent = ({ blackjack: 'BLACKJACK · PLAYER', win: 'PLAYER WIN', push: 'PUSH', lose: 'DEALER WIN', bust: 'BUST', dealer_bust: 'DEALER BUST' })[r.outcome] || '—';
    },
    bead: (r) => (['blackjack', 'win', 'dealer_bust'].includes(r?.outcome) ? ['W', 'w'] : r?.outcome === 'push' ? ['P', 't'] : ['L', 'l']),
  },

  /* ============ 식보 ============ */
  sicbo: {
    theme: 'felt--dice', tag: 'DICE', action: '주사위 굴리기',
    needsPick: true, hint: '빅/스몰 · 홀짝 · 합계 · 트리플 · 싱글 중 선택',
    note: '빅·스몰·홀짝 2배 · 합계 7~61배 · 트리플 31/181배 · 싱글 2~4배',
    pays: [['빅/스몰', '2×'], ['합계', '7~61×'], ['트리플', '31/181×']],
    stage: () => `
      <div class="sb">
        <div class="sb__stage">
          <div class="sb__dome" data-dome>
            ${[0, 1, 2].map(() => `<div class="die" data-die>${Array.from({ length: 9 }, (_, i) => `<div class="${i === 4 ? 'pip' : ''}"></div>`).join('')}</div>`).join('')}
          </div>
          <div class="sb__total" data-total>합계 —</div>
        </div>
        <div class="sb__board">
          <div class="sb__row sb__row--4">
            <button type="button" class="zone sbt sbt--hl" data-zone-type="big" data-zone-value="" data-zone-label="빅">빅<small>11–17 · 2×</small></button>
            <button type="button" class="zone sbt sbt--hl" data-zone-type="small" data-zone-value="" data-zone-label="스몰">스몰<small>4–10 · 2×</small></button>
            <button type="button" class="zone sbt" data-zone-type="odd" data-zone-value="" data-zone-label="홀">홀<small>2×</small></button>
            <button type="button" class="zone sbt" data-zone-type="even" data-zone-value="" data-zone-label="짝">짝<small>2×</small></button>
          </div>
          <div class="sb__lbl">합계 TOTAL</div>
          <div class="sb__row sb__row--7">
            ${[4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="zone sbt" data-zone-type="sum" data-zone-value="${n}" data-zone-label="합계 ${n}">${n}<small>${sumOdds(n)}×</small></button>`).join('')}
          </div>
          <div class="sb__row sb__row--7">
            ${[11, 12, 13, 14, 15, 16, 17].map((n) => `<button type="button" class="zone sbt" data-zone-type="sum" data-zone-value="${n}" data-zone-label="합계 ${n}">${n}<small>${sumOdds(n)}×</small></button>`).join('')}
          </div>
          <div class="sb__lbl">트리플 TRIPLE</div>
          <div class="sb__row sb__row--7">
            <button type="button" class="zone sbt" data-zone-type="any_triple" data-zone-value="" data-zone-label="애니 트리플">ANY<small>31×</small></button>
            ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="zone sbt" data-zone-type="specific_triple" data-zone-value="${n}-${n}-${n}" data-zone-label="${n}·${n}·${n}">${n}${n}${n}<small>181×</small></button>`).join('')}
          </div>
          <div class="sb__lbl">싱글 SINGLE</div>
          <div class="sb__row sb__row--7" style="grid-template-columns:repeat(6,minmax(0,1fr))">
            ${[1, 2, 3, 4, 5, 6].map((n) => `<button type="button" class="zone sbt" data-zone-type="single" data-zone-value="${n}" data-zone-label="싱글 ${n}">${n}<small>2~4×</small></button>`).join('')}
          </div>
        </div>
      </div>`,
    clearStage(s) {
      const t = s.q('[data-total]'); if (t) t.textContent = '합계 —';
      s.$$('[data-die]').forEach((d) => d.classList.remove('roll'));
    },
    async animate(s, res) {
      const r = res.result || {};
      const dice = r.dice || [1, 1, 1];
      const els = s.$$('[data-die]');
      els.forEach((d) => { d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll'); });
      await s.wait(380);
      els.forEach((d, i) => { d.innerHTML = pipHTML(dice[i]); });
      await s.wait(340);
      els.forEach((d) => d.classList.remove('roll'));
      s.q('[data-total]').textContent = `합계 ${r.total}${r.triple ? ' · 트리플' : ''}`;
    },
    bead: (r) => [String(r?.total ?? '—'), r?.triple ? 't' : (r?.total ?? 0) >= 11 ? 'b' : 'p'],
  },

  /* ============ 드래곤 타이거 ============ */
  'dragon-tiger': {
    theme: 'felt--dragon', tag: 'LIVE TABLE', action: '베팅 · 딜',
    needsPick: true, hint: '드래곤 · 타이거 · 타이 중 한 곳을 선택하세요',
    note: '드래곤·타이거 승리 2.00배 · 타이 9.00배 · 타이 시 D/T 반환',
    pays: [['드래곤', '2.00×'], ['타이거', '2.00×'], ['타이', '9.00×']],
    stage: () => `
      <div class="dt">
        <button type="button" class="zone dt__zone dt__zone--dragon" data-zone-type="dragon" data-zone-value="" data-zone-label="드래곤">
          <span class="dt__name">DRAGON</span>
          <span class="hand" data-hand="dragon">${cardPlaceholder()}</span>
          <span class="dt__mult">적중 2.00× <b data-total="dragon" class="bj__total">—</b></span>
        </button>
        <div class="dt__mid">
          <span class="dt__vs">V S</span>
          <button type="button" class="zone dt__tie" data-zone-type="tie" data-zone-value="" data-zone-label="타이">TIE 9×</button>
        </div>
        <button type="button" class="zone dt__zone dt__zone--tiger" data-zone-type="tiger" data-zone-value="" data-zone-label="타이거">
          <span class="dt__name">TIGER</span>
          <span class="hand" data-hand="tiger">${cardPlaceholder()}</span>
          <span class="dt__mult">적중 2.00× <b data-total="tiger" class="bj__total">—</b></span>
        </button>
      </div>`,
    clearStage(s) {
      ['dragon', 'tiger'].forEach((k) => {
        const hand = s.q(`[data-hand="${k}"]`);
        if (hand) hand.innerHTML = cardPlaceholder();
        const t = s.q(`[data-total="${k}"]`); if (t) t.textContent = '—';
        s.q(`[data-zone-type="${k}"]`)?.classList.remove('is-win');
      });
      s.q('[data-zone-type="tie"]')?.classList.remove('is-win');
    },
    async animate(s, res) {
      const r = res.result || {};
      await s.wait(400);
      for (const [side, card] of [['dragon', r.dragon_card], ['tiger', r.tiger_card]]) {
        const hand = s.q(`[data-hand="${side}"]`);
        const target = hand?.querySelector('.pcard--empty, .pcard--back');
        const html = cardFaceHTML(card, s.suitFor(side, 0, card), { delay: 0 });
        if (target) target.outerHTML = html;
        s.q(`[data-total="${side}"]`).textContent = rankLabel(card);
        await s.wait(180);
      }
      s.q(`[data-zone-type="${r.winner}"]`)?.classList.add('is-win');
    },
    bead: (r) => (r?.winner === 'dragon' ? ['D', 'b'] : r?.winner === 'tiger' ? ['T', 'p'] : ['E', 't']),
  },

  /* ============ 슬롯머신 ============ */
  slots: {
    theme: 'felt--slot', tag: 'SLOT', action: '릴 회전',
    needsPick: false, hint: '레버를 당기거나 스핀을 누르세요',
    note: '다이아 50배 · 세븐 35배 · 바 20배 · 페어 2~3배 · 체리 2배',
    pays: [['다이아 3', '50×'], ['세븐 3', '35×'], ['바 3', '20×'], ['벨 3', '12×'], ['레몬 3', '8×'], ['체리 3', '5×']],
    stage: () => `
      <div class="sl">
        <div class="sl__marquee">EVO SLOTS</div>
        <div class="sl__cab">
          <div class="sl__reels">
            ${[0, 1, 2].map(() => `<div class="reel" data-reel><div class="reel__strip" data-strip>${['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'].map((sym) => `<div class="reel__cell">${symbolSVG(sym)}</div>`).join('')}</div></div>`).join('')}
          </div>
          <button type="button" class="sl__lever" data-lever aria-label="스핀 레버"><i></i><b></b></button>
        </div>
        <div class="sl__pay">
          <h4>Paytable · 3개 일치</h4>
          ${[['다이아', 50], ['세븐', 35], ['바', 20], ['벨', 12], ['레몬', 8], ['체리', 5]].map(([n, m]) => `<div><span>${n}</span><b>${m}×</b></div>`).join('')}
          <div><span>페어</span><b>2~3×</b></div>
          <div><span>체리 1개</span><b>2×</b></div>
        </div>
      </div>`,
    bind(s) { s.q('[data-lever]')?.addEventListener('click', () => s.play()); },
    clearStage(s) {
      s.$$('[data-reel]').forEach((r) => r.classList.remove('reel--win'));
      s.$$('[data-strip]').forEach((strip) => {
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'].map((sym) => `<div class="reel__cell">${symbolSVG(sym)}</div>`).join('');
      });
    },
    async animate(s, res) {
      const r = res.result || {};
      const reels = r.reels || ['cherry', 'cherry', 'cherry'];
      const strips = s.$$('[data-strip]');
      const cells = s.$$('[data-reel]');
      const syms = ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'];
      const cellH = () => s.q('.reel__cell')?.offsetHeight || 112;
      await s.wait(60);
      strips.forEach((strip, i) => {
        const filler = Array.from({ length: 7 }, () => syms[Math.floor(Math.random() * syms.length)]);
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = [...filler, reels[i]].map((sym) => `<div class="reel__cell">${symbolSVG(sym)}</div>`).join('');
        void strip.offsetHeight;
        const dur = 850 + i * 240;
        strip.style.transition = `transform ${dur}ms cubic-bezier(.12,.72,.24,1)`;
        strip.style.transform = `translateY(-${filler.length * cellH()}px)`;
      });
      await s.wait(850 + 2 * 240 + 80);
      if ((r.multiplier || 0) > 0) cells.forEach((c) => c.classList.add('reel--win'));
      strips.forEach((strip, i) => {
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = `<div class="reel__cell">${symbolSVG(reels[i])}</div>`;
      });
    },
    bead: (r) => [`${r?.multiplier || 0}×`, (r?.multiplier || 0) >= 5 ? 'w' : (r?.multiplier || 0) > 0 ? 't' : 'k'],
  },

  /* ============ 크레이지 타임 ============ */
  'crazy-time': {
    theme: 'felt--show', tag: 'GAME SHOW', action: '휠 스핀',
    needsPick: true, hint: '멀티플라이어 구역을 선택하세요',
    note: '1배 2× · 2배 3× · 5배 6× · 10배 11× · 보너스 15~25× · 꽝 구간 주의',
    pays: [['1x', '2×'], ['2x', '3×'], ['5x', '6×'], ['10x', '11×'], ['보너스', '15~25×']],
    stage: () => `
      <div class="ct">
        <div class="ct__wheel">
          <canvas width="600" height="600" aria-label="크레이지 타임 휠"></canvas>
          <svg class="ct__pointer" width="26" height="26" viewBox="0 0 26 26"><path d="M13 24 3 6h20Z" fill="#F6E3A3" stroke="#7E6220" stroke-width="1.4"/></svg>
          <div class="ct__seg"><b data-seglabel>READY</b></div>
        </div>
        <div class="ct__board">
          ${[['1x', '1배', 2, '#8B5CF6'], ['2x', '2배', 3, '#22C55E'], ['5x', '5배', 6, '#F59E0B'], ['10x', '10배', 11, '#EF4444']].map(([k, l, m, c]) => `<button type="button" class="zone ctb" style="--c:${c}" data-zone-type="${k}" data-zone-value="" data-zone-label="${l}"><span>${l}</span><small>${m}×</small></button>`).join('')}
          ${[['cash_hunt', 'CASH HUNT', 20, '#06B6D4'], ['coin_flip', 'COIN FLIP', 15, '#EC4899'], ['pachinko', 'PACHINKO', 25, '#EAB308']].map(([k, l, m, c]) => `<button type="button" class="zone ctb ctb--wide" style="--c:${c}" data-zone-type="${k}" data-zone-value="" data-zone-label="${l}"><span>${l}</span><small>${m}×</small></button>`).join('')}
          <p class="ct__note">휠에는 ×(꽝) 구간이 있습니다. 선택한 구역에 정지해야 지급됩니다.</p>
        </div>
      </div>`,
    init(s) { s.wheel = new SegmentWheel(s.q('canvas'), CRAZY_SEGMENTS); s.wheel.draw(0); },
    clearStage(s) { const el = s.q('[data-seglabel]'); if (el) el.textContent = 'SPIN'; },
    async animate(s, res) {
      const seg = res.result?.segment || 'loss';
      await s.wheel.spinTo(seg);
      const el = s.q('[data-seglabel]');
      if (el) el.textContent = segmentKo(seg);
    },
    bead: (r) => {
      const map = { '1x': ['1x', 'm'], '2x': ['2x', 'p'], '5x': ['5x', 'g'], '10x': ['10x', 'r'], cash_hunt: ['C', 'v'], coin_flip: ['F', 'v'], pachinko: ['P', 'v'], loss: ['×', 'k'] };
      return map[r?.segment] || ['—', 'm'];
    },
  },

  /* ============ 코인 플립 ============ */
  'coin-flip': {
    theme: 'felt--arcade', tag: 'ARCADE', action: '코인 던지기',
    needsPick: true, hint: '앞면 · 뒷면 중 한 곳을 선택하세요',
    note: '앞면 / 뒷면 적중 시 1.97배',
    pays: [['앞면', '1.97×'], ['뒷면', '1.97×']],
    stage: () => `
      <div class="cf">
        <div class="cf__stage">
          <div class="cf__coin" data-coin>
            <div class="cf__face">H</div>
            <div class="cf__face cf__face--back">T</div>
          </div>
        </div>
        <div class="cf__calls">
          <button type="button" class="zone cf__btn" data-zone-type="heads" data-zone-value="" data-zone-label="앞면"><span>앞면 HEADS</span><small>1.97×</small></button>
          <button type="button" class="zone cf__btn" data-zone-type="tails" data-zone-value="" data-zone-label="뒷면"><span>뒷면 TAILS</span><small>1.97×</small></button>
        </div>
      </div>`,
    clearStage(s) {
      const coin = s.q('[data-coin]');
      if (!coin) return;
      coin.classList.remove('spin');
      coin.style.transition = 'none';
      coin.style.transform = 'rotateY(0deg)';
      setTimeout(() => { coin.style.transition = ''; }, 30);
    },
    async animate(s, res) {
      const side = res.result?.side || 'heads';
      const coin = s.q('[data-coin]');
      coin.classList.remove('spin');
      void coin.offsetWidth;
      coin.style.transition = '';
      coin.style.transform = '';
      coin.classList.add('spin');
      await s.wait(1750);
      coin.classList.remove('spin');
      coin.style.transition = 'none';
      coin.style.transform = `rotateY(${side === 'heads' ? 1800 : 1980}deg)`;
      await s.wait(40);
    },
    bead: (r) => [r?.side === 'heads' ? 'H' : 'T', r?.win ? 'w' : 'l'],
  },
};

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

const sumOdds = (n) => ({ 4: 61, 17: 61, 5: 31, 16: 31, 6: 19, 15: 19, 7: 13, 14: 13, 8: 9, 13: 9 }[n] || 7);
const pipHTML = (v) => {
  const map = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const on = new Set(map[v] || []);
  return Array.from({ length: 9 }, (_, i) => `<div class="${on.has(i) ? 'pip' : ''}"></div>`).join('');
};

/* ============================================================
   캔버스 휠
   ============================================================ */
class Wheel {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.rot = 0;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();
    window.addEventListener('resize', () => { this.resize(); this.draw(this.rot); });
  }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(200, Math.min(rect.width || 280, 300));
    this.canvas.width = size * this.dpr;
    this.canvas.height = size * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.size = size; this.cx = size / 2; this.cy = size / 2; this.r = size / 2 - 4;
  }
  draw(rot) {
    const { ctx, cx, cy, r } = this;
    const size = this.size;
    ctx.clearRect(0, 0, size, size);
    // 외곽 나무 링
    const rim = ctx.createLinearGradient(0, 0, size, size);
    rim.addColorStop(0, '#4A2E12'); rim.addColorStop(.35, '#6B4A24'); rim.addColorStop(.55, '#3A2410'); rim.addColorStop(1, '#1E1206');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = rim; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(246,227,163,.55)'; ctx.stroke();
    // 포켓
    ctx.beginPath(); ctx.arc(cx, cy, r - 12, 0, Math.PI * 2); ctx.fillStyle = '#0A0C10'; ctx.fill();
    const seg = (Math.PI * 2) / 37;
    for (let i = 0; i < 37; i++) {
      const start = rot + i * seg - Math.PI / 2;
      const n = ROULETTE_ORDER[i];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r - 16, start, start + seg);
      ctx.closePath();
      ctx.fillStyle = n === 0 ? '#0E7A5A' : ROULETTE_RED.has(n) ? '#A9242E' : '#14161C';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(start + seg / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = n === 0 ? '#D9FBEE' : '#F4F6F9';
      ctx.font = `700 ${Math.max(8, r * 0.052)}px ui-monospace, monospace`;
      ctx.fillText(String(n), r - 28, 3.4);
      ctx.restore();
    }
    // 허브
    const hub = ctx.createRadialGradient(cx - r * .14, cy - r * .18, 2, cx, cy, r * .34);
    hub.addColorStop(0, '#3D3318'); hub.addColorStop(.55, '#1A1509'); hub.addColorStop(1, '#0A0906');
    ctx.beginPath(); ctx.arc(cx, cy, r * .34, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(208,169,75,.55)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * .25, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246,227,163,.25)'; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
    [0, 90, 180, 270].forEach((d) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((d * Math.PI) / 180);
      const g = ctx.createLinearGradient(0, -r * .32, 0, 0);
      g.addColorStop(0, 'rgba(246,227,163,.9)'); g.addColorStop(1, 'rgba(126,98,32,.2)');
      ctx.fillStyle = g; ctx.fillRect(-2, -r * .3, 4, r * .19);
      ctx.restore();
    });
    // 볼
    const ballA = rot * 1.0 + Math.PI * 0.6;
    const bx = cx + Math.cos(ballA) * (r - 22), by = cy + Math.sin(ballA) * (r - 22);
    ctx.beginPath(); ctx.arc(bx, by, Math.max(3, r * .028), 0, Math.PI * 2);
    ctx.fillStyle = '#FFFDF6'; ctx.shadowColor = 'rgba(255,253,246,.9)'; ctx.shadowBlur = 8; ctx.fill(); ctx.shadowBlur = 0;
    // 포인터
    ctx.beginPath(); ctx.moveTo(cx, cy - r + 4); ctx.lineTo(cx - 6, cy - r + 18); ctx.lineTo(cx + 6, cy - r + 18); ctx.closePath();
    ctx.fillStyle = '#F6E3A3'; ctx.fill();
  }
  async spinTo(number) {
    const idx = ROULETTE_ORDER.indexOf(number);
    const seg = 360 / 37;
    const centerDeg = (idx + 0.5) * seg;
    const start = this.rot;
    const startDeg = (start * 180) / Math.PI;
    const jitter = (Math.random() - 0.5) * seg * 0.5;
    let targetDeg = -centerDeg + jitter;
    while (targetDeg < startDeg + 360 * 4) targetDeg += 360;
    const total = targetDeg - startDeg;
    const dur = 2600;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const frame = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - p, 3.2);
        this.rot = ((startDeg + total * e) * Math.PI) / 180;
        this.draw(this.rot);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }
}

class SegmentWheel {
  constructor(canvas, segments) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.segments = segments;
    this.rot = 0;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();
    window.addEventListener('resize', () => { this.resize(); this.draw(this.rot); });
  }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(200, Math.min(rect.width || 280, 300));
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
    rim.addColorStop(0, '#FFFBEA'); rim.addColorStop(.45, '#E4C36A'); rim.addColorStop(1, '#6E5518');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#0B0712'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = rim; ctx.stroke();
    for (let i = 0; i < n; i++) {
      const a0 = rot + i * seg - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r - 12, a0, a0 + seg); ctx.closePath();
      ctx.fillStyle = segments[i].color; ctx.fill();
      ctx.strokeStyle = 'rgba(8,6,14,.9)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a0 + seg / 2);
      ctx.textAlign = 'center'; ctx.fillStyle = segments[i].key === 'loss' ? '#F6E3A3' : '#0B0710';
      ctx.font = `700 ${Math.max(8, r * .058)}px Georgia, serif`;
      ctx.fillText(segments[i].label, r * .66, 3.6); ctx.restore();
    }
    const hub = ctx.createRadialGradient(cx - 8, cy - 10, 2, cx, cy, r * .28);
    hub.addColorStop(0, '#2A1F4E'); hub.addColorStop(1, '#0A0712');
    ctx.beginPath(); ctx.arc(cx, cy, r * .28, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(208,169,75,.65)'; ctx.stroke();
    ctx.fillStyle = '#F6E3A3'; ctx.font = `700 ${Math.max(9, r * .07)}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('EVO', cx, cy + 4);
  }
  async spinTo(key) {
    const i = Math.max(0, this.segments.findIndex((s2) => s2.key === key));
    const seg = 360 / this.segments.length;
    const startDeg = (this.rot * 180) / Math.PI;
    let target = -(i + 0.5) * seg + (Math.random() - 0.5) * seg * 0.4;
    while (target < startDeg + 360 * 4) target += 360;
    const total = target - startDeg;
    const t0 = performance.now();
    const dur = 2700;
    await new Promise((resolve) => {
      const frame = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        const e = 1 - Math.pow(1 - p, 3.4);
        this.rot = ((startDeg + total * e) * Math.PI) / 180;
        this.draw(this.rot);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      };
      requestAnimationFrame(frame);
    });
  }
}

/* ============================================================
   게임 화면
   ============================================================ */
class GameScreen {
  constructor(ctx, def) {
    this.ctx = ctx;
    this.def = def;
    this.game = ctx.game;
    this.min = Number(this.game.min_bet) || 100;
    this.max = Number(this.game.max_bet) || 1000000;
    this.baseBet = Math.min(this.max, Math.max(this.min, 1000));
    this.bet = this.baseBet;
    this.pick = null;
    this.busy = false;
    this.key = null;
    this.lastResult = null;
  }

  q(sel) { return this.host.querySelector(sel); }
  $$(sel) { return [...this.host.querySelectorAll(sel)]; }
  wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
  suitFor(side, i, card) {
    const base = side === 'player' || side === 'dragon' ? 0 : 1;
    return ['s', 'h', 'd', 'c'][(base * 3 + i + (card % 4)) % 4];
  }
  step() { return this.min >= 1000 ? this.min : this.min >= 500 ? 500 : 100; }

  mount(host) {
    this.host = host;
    const d = this.def;
    host.innerHTML = `
      <div class="gp">
        <div class="gp__hd">
          <a class="gp__back" href="#/lobby" aria-label="로비로">${icons.arrowLeft}</a>
          <div class="gp__title">
            <span class="gp__crumb"><a href="#/lobby">로비</a> · ${esc(catLabel(this.game.category))} · 라이브 테이블</span>
            <h1>${esc(this.game.name)} <span class="tag ${d.tag === 'LIVE TABLE' ? 'tag--live' : d.tag === 'GAME SHOW' ? 'tag--show' : ''}">${d.tag === 'LIVE TABLE' ? '<i class="dot dot--live"></i>' : ''}${d.tag}</span></h1>
          </div>
          <div class="gp__meta">
            <span class="limit">베팅 <b>${fmt(this.min)} ~ ${fmt(this.max)}</b></span>
            <span class="limit">보유 <b data-balance-pill>${fmt(this.ctx.balance())}</b></span>
            <a class="btn btn--ghost btn--sm" href="#/lobby">로비로</a>
          </div>
        </div>

        <div class="gp__board">
          <div class="gp__table">
            <div class="felt ${d.theme}" data-stage>
              <div class="felt__top">
                <span class="felt__live"><i class="dot dot--live"></i>LIVE TABLE</span>
                <span class="felt__id">EVO · ${esc(this.game.name)} · TABLE 01</span>
              </div>
              <div class="felt__scene" data-scene>${d.stage()}</div>
              <div class="felt__bar">
                <span class="st" data-stage-hint>${esc(d.hint)}</span>
                <span class="felt__limits">${fmt(this.min)} ~ ${fmt(this.max)}</span>
              </div>
              <div class="resultpop" data-outcome hidden></div>
            </div>
          </div>

          <aside class="rail">
            <div class="slip">
              <div class="slip__hd"><span>베팅 슬립</span><span class="slip__state" data-slipstate>READY</span></div>
              <div class="slip__pick" data-pick>${d.needsPick ? '베팅 구역을 선택하세요' : '금액을 정하고 시작하세요'}</div>
              <div class="slip__amt"><span>베팅 금액</span><b data-amt>${fmt(this.bet)}</b><em>CHIPS</em></div>
              <div class="slip__quick">
                <button type="button" class="qbtn" data-add="1000">1K</button>
                <button type="button" class="qbtn" data-add="5000">5K</button>
                <button type="button" class="qbtn" data-add="10000">10K</button>
                <button type="button" class="qbtn qbtn--op" data-op="half">½</button>
                <button type="button" class="qbtn qbtn--op" data-op="double">2×</button>
                <button type="button" class="qbtn qbtn--op" data-op="max">MAX</button>
              </div>
              <div class="slip__stepper">
                <button type="button" data-step="-1" aria-label="베팅 줄이기">${icons.minus}</button>
                <input class="num" data-amt-input inputmode="numeric" value="${this.bet}" aria-label="베팅 금액 직접 입력">
                <button type="button" data-step="1" aria-label="베팅 늘리기">${icons.plus}</button>
              </div>
              <div class="slip__row">
                <button type="button" class="btn btn--ghost" data-cancel>베팅 취소</button>
                <button type="button" class="btn btn--ghost" data-reset>초기화</button>
              </div>
              <button type="button" class="btn btn--gold slip__play" data-play>${esc(d.action)}</button>
              <p class="slip__note" data-note>${esc(d.note)}</p>
              <div class="slip__result" data-resultline hidden></div>
            </div>

            <div class="railcard">
              <div class="railcard__hd"><span>최근 결과</span><span data-streak>—</span></div>
              <div class="beads" data-beads><span class="hint">아직 기록이 없습니다</span></div>
              <div class="recentrows" data-recent-list></div>
            </div>

            <div class="railcard">
              <div class="railcard__hd"><span>베팅 안내</span><span>PAYOUT</span></div>
              <div class="recentrows">
                ${d.pays.map(([n, m]) => `<div class="rrow"><span>${esc(n)}</span><b class="gold">${esc(m)}</b></div>`).join('')}
              </div>
              <p class="hint" style="margin-top:10px">결과·지급·잔액은 모두 서버에서 계산됩니다. 베팅 1회당 1개의 구역만 선택할 수 있습니다.</p>
            </div>
          </aside>
        </div>
      </div>`;

    this.bindZones();
    this.renderQuickState();
    this.bindAmount();
    this.q('[data-play]').addEventListener('click', () => this.play());
    this.def.bind?.(this);
    this.def.init?.(this);
    this.updateSlip();
    this.loadRecent();
  }

  bindZones() {
    this.$$('[data-zone-type]').forEach((z) => {
      z.addEventListener('click', () => {
        if (this.busy) return;
        this.setPick(z);
      });
    });
  }

  setPick(zone) {
    const { zoneType, zoneValue = '', zoneLabel } = zone.dataset;
    this.pick = { type: zoneType, value: zoneValue, label: zoneLabel || zoneType, el: zone };
    this.$$('[data-zone-type]').forEach((z) => z.classList.remove('is-picked'));
    this.$$('.zonechip').forEach((c) => c.remove());
    zone.classList.add('is-picked');
    const chip = document.createElement('span');
    chip.className = 'zonechip';
    chip.textContent = shortChips(this.bet);
    zone.appendChild(chip);
    this.updateSlip();
  }

  paintPick() {
    this.$$('[data-zone-type]').forEach((z) => z.classList.remove('is-picked'));
    this.$$('.zonechip').forEach((c) => c.remove());
    if (!this.pick) return;
    const zone = this.$$('[data-zone-type]').find((z) => z.dataset.zoneType === this.pick.type && String(z.dataset.zoneValue ?? '') === String(this.pick.value ?? ''));
    if (!zone) return;
    zone.classList.add('is-picked');
    const chip = document.createElement('span');
    chip.className = 'zonechip';
    chip.textContent = shortChips(this.bet);
    zone.appendChild(chip);
  }

  updateSlip() {
    const pickEl = this.q('[data-pick]');
    if (!pickEl) return;
    if (this.pick) {
      pickEl.classList.add('has');
      pickEl.innerHTML = `${esc(this.pick.label)} <b>${fmt(this.bet)}</b>`;
    } else {
      pickEl.classList.remove('has');
      pickEl.textContent = this.def.needsPick ? '베팅 구역을 선택하세요' : '금액을 정하고 시작하세요';
    }
    const state = this.q('[data-slipstate]');
    if (state) {
      state.className = 'slip__state';
      if (this.busy) { state.classList.add('busy'); state.textContent = 'PLAYING'; }
      else if (!this.def.needsPick || this.pick) { state.classList.add('on'); state.textContent = 'READY'; }
      else state.textContent = 'SELECT BET';
    }
    const hint = this.q('[data-stage-hint]');
    if (hint) hint.textContent = this.pick ? `선택 ${this.pick.label} · ${fmt(this.bet)} 칩` : this.def.hint;
    if (this.pick) {
      const chip = this.pick.el.querySelector('.zonechip');
      if (chip) chip.textContent = shortChips(this.bet);
    }
  }

  renderQuickState() { this.updateSlip(); }

  bindAmount() {
    this.$$('[data-add]').forEach((b) => b.addEventListener('click', () => this.setBet(this.bet + Number(b.dataset.add))));
    this.$$('[data-op]').forEach((b) => b.addEventListener('click', () => {
      const op = b.dataset.op;
      if (op === 'half') this.setBet(Math.round(this.bet / 2));
      else if (op === 'double') this.setBet(this.bet * 2);
      else this.setBet(Math.min(this.max, this.ctx.balance()));
    }));
    this.q('[data-step="-1"]').addEventListener('click', () => this.setBet(this.bet - this.step()));
    this.q('[data-step="1"]').addEventListener('click', () => this.setBet(this.bet + this.step()));
    const input = this.q('[data-amt-input]');
    input.addEventListener('change', () => this.setBet(Number(String(input.value).replace(/[^\d]/g, '')) || this.min));
    input.addEventListener('blur', () => { input.value = this.bet; });
    this.q('[data-cancel]').addEventListener('click', () => this.cancelBet());
    this.q('[data-reset]').addEventListener('click', () => this.resetBet());
  }

  setBet(next) {
    const clamped = Math.min(this.max, Math.max(this.min, Math.round(Number(next) || 0)));
    this.bet = clamped;
    this.key = null;
    const amt = this.q('[data-amt]');
    if (amt) amt.textContent = fmt(clamped);
    const input = this.q('[data-amt-input]');
    if (input && document.activeElement !== input) input.value = clamped;
    this.updateSlip();
  }

  /* 취소: 이번 라운드에 올린 베팅만 회수 */
  cancelBet() {
    if (this.busy) return;
    if (!this.pick) {
      toast('아직 선택한 베팅이 없습니다.', { type: 'info' });
      return;
    }
    this.pick = null;
    this.paintPick();
    this.updateSlip();
    toast('베팅을 취소했습니다.', { type: 'ok', timeout: 2000 });
  }

  /* 초기화: 베팅 구역 + 금액을 처음 상태로 */
  resetBet() {
    if (this.busy) return;
    this.pick = null;
    this.paintPick();
    this.bet = this.baseBet;
    this.key = null;
    const input = this.q('[data-amt-input]'); if (input) input.value = this.bet;
    this.setBet(this.baseBet);
    toast('베팅을 초기화했습니다.', { type: 'ok', timeout: 2000 });
  }

  setBusy(busy) {
    this.busy = busy;
    const btn = this.q('[data-play]');
    if (!btn) return;
    btn.disabled = busy;
    if (busy) {
      btn.dataset.label = btn.dataset.label || btn.innerHTML;
      btn.innerHTML = '<span class="spin"></span> 진행 중';
    } else if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    this.updateSlip();
  }

  async loadRecent() {
    try {
      const { history } = await api.history(8, this.game.slug);
      this.recentList = (history || []).map((h) => ({
        bet: Number(h.bet_amount), payout: Number(h.payout_amount), net: Number(h.net_delta), summary: h.result_summary,
      }));
      this.renderRecent(this.recentList);
    } catch { /* 기록 없음 */ }
  }

  renderRecent(list) {
    const beads = this.q('[data-beads]');
    const rows = this.q('[data-recent-list]');
    const streak = this.q('[data-streak]');
    if (!beads) return;
    if (!list || !list.length) {
      beads.innerHTML = '<span class="hint">아직 기록이 없습니다</span>';
      if (rows) rows.innerHTML = '';
      if (streak) streak.textContent = '—';
      return;
    }
    const beadOf = this.def.bead || (() => ['·', 'm']);
    beads.innerHTML = list.slice(0, 10).map((h) => {
      const [text, cls] = beadOf(h.summary);
      return `<span class="bead ${cls}" title="${esc(describeResult(this.game.slug, h.summary))}">${esc(text)}</span>`;
    }).join('');
    if (streak) {
      const wins = list.filter((h) => h.net > 0).length;
      streak.textContent = `${list.length}회 · ${wins}승`;
    }
    if (rows) {
      rows.innerHTML = list.slice(0, 3).map((h) => {
        const kind = outcomeKind(h.payout, h.bet);
        return `<div class="rrow"><span>${esc(describeResult(this.game.slug, h.summary))}</span><b class="${kind}">${h.net > 0 ? '+' : ''}${fmt(h.net)}</b></div>`;
      }).join('');
    }
  }

  async play() {
    if (this.busy) return;
    if (this.def.needsPick && !this.pick) {
      toast('먼저 베팅할 구역을 선택해 주세요.', { type: 'err', title: '베팅 구역 미선택' });
      this.q('.slip__pick')?.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 220 });
      return;
    }
    if (this.bet > this.ctx.balance()) {
      toast('보유 칩이 부족합니다. 지갑에서 잔액을 확인해 주세요.', { type: 'err', title: '베팅할 수 없습니다' });
      return;
    }
    let choice = {};
    if (this.def.needsPick && this.pick) {
      choice = ['roulette', 'sicbo'].includes(this.game.slug)
        ? { type: this.pick.type, value: String(this.pick.value ?? '') }
        : { pick: this.pick.type };
    }

    if (this.key === null) this.key = randKey(`evo-${this.game.slug}`);
    this.setBusy(true);
    this.clearOutcome();
    try { this.def.clearStage?.(this); } catch { /* noop */ }

    try {
      const res = await api.play({ slug: this.game.slug, bet: this.bet, choice, key: this.key });
      this.key = null;
      this.lastResult = res;
      try { await this.def.animate(this, res); } catch { /* 애니메이션 실패해도 결과 표시 */ }
      this.applyResult(res);
      this.showOutcome(res);
      this.ctx.onBalance(res.balance);
      const line = this.q('[data-balance]');
      if (line) line.textContent = fmt(res.balance);
      this.recentList = [{ bet: res.bet, payout: res.payout, net: res.net, summary: res.result }, ...(this.recentList || [])].slice(0, 8);
      this.renderRecent(this.recentList);
    } catch (err) {
      if (err.isAuth) { this.ctx.onAuthError(); return; }
      toast(err.message, { type: 'err', title: '게임을 진행하지 못했습니다' });
      const line = this.q('[data-resultline]');
      if (line) {
        line.hidden = false;
        line.innerHTML = `<span class="tone-red">${esc(err.message)}</span>`;
      }
      if (!err.isNetwork) this.key = null;
    } finally {
      this.setBusy(false);
    }
  }

  applyResult(res) {
    const line = this.q('[data-resultline]');
    if (!line) return;
    const kind = outcomeKind(res.payout, res.bet);
    line.hidden = false;
    line.innerHTML = `<span class="muted">지급 ${fmt(res.payout)}</span>
      <b class="${kind === 'win' ? 'tone-green' : kind === 'lose' ? 'tone-red' : 'gold'}">${res.net > 0 ? '+' : ''}${fmt(res.net)}</b>`;
  }

  showOutcome(res) {
    const el = this.q('[data-outcome]');
    if (!el) return;
    const net = res.net;
    const kind = net > 0 ? 'win' : net === 0 ? 'push' : 'lose';
    const title = kind === 'win' ? '승리' : kind === 'push' ? '푸시' : '아쉽습니다';
    el.hidden = false;
    el.innerHTML = `<div class="resultpop__main">
        <div class="resultpop__title ${kind}">${title}</div>
        <div class="resultpop__sub">${esc(describeResult(this.game.slug, res.result))} · 보유 ${fmt(res.balance)}</div>
      </div>
      <div class="resultpop__amt ${net >= 0 ? 'plus' : 'minus'}">${net > 0 ? '+' : ''}${fmt(net)} 칩</div>`;
    clearTimeout(this.outcomeTimer);
    this.outcomeTimer = setTimeout(() => this.clearOutcome(), 3600);
  }

  clearOutcome() {
    const el = this.q('[data-outcome]');
    if (el) { el.hidden = true; el.innerHTML = ''; }
    clearTimeout(this.outcomeTimer);
  }
}

const catLabel = (c) => ({ table: '테이블 게임', slot: '슬롯', live: '라이브 스타일 게임', arcade: '게임쇼 · 아케이드' }[c] || c);

export function mountGame(host, ctx) {
  const def = DEFS[ctx.game.slug];
  if (!def) {
    host.innerHTML = `<div class="empty">${icons.info}<strong>준비 중인 게임입니다</strong><p>다른 게임을 이용해 주세요.</p></div>`;
    return null;
  }
  const screen = new GameScreen(ctx, def);
  screen.mount(host);
  return screen;
}

export const GAME_ORDER = ['baccarat', 'roulette', 'blackjack', 'sicbo', 'dragon-tiger', 'slots', 'crazy-time', 'coin-flip'];
export const GAME_TAG = {
  baccarat: 'LIVE', roulette: 'TABLE', blackjack: 'TABLE', sicbo: 'DICE',
  'dragon-tiger': 'LIVE', slots: 'SLOT', 'crazy-time': 'GAME SHOW', 'coin-flip': 'ARCADE',
};
export const GAME_CATEGORY = { table: '테이블 게임', slot: '슬롯', live: '라이브 스타일 게임', arcade: '게임쇼 · 아케이드' };
