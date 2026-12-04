/* EVO CASINO · 8개 게임 화면
   모든 결과는 서버(evo-api /play)가 만들고, 화면은 그 결과로만 애니메이션한다.
   같은 베팅을 다시 보낼 때는 같은 idempotency_key 를 재사용해 이중 차감을 막는다. */

import { api } from './api.js';
import {
  fmt, icons, toast, randKey, esc, describeResult, outcomeKind, rankLabel, multiplierOf, segmentKo,
} from './ui.js';
import {
  cardFaceHTML, cardBackHTML, cardPlaceholder, symbolSVG, rouletteColor,
  ROULETTE_ORDER, ROULETTE_RED,
} from './art.js';

/* ---------------- 공용 헬퍼 ---------------- */
const chipSteps = (min, max) => {
  const out = [];
  [1, 2, 5, 10, 20, 50].forEach((m) => {
    const v = min * m;
    if (v <= max && !out.includes(v)) out.push(v);
  });
  return out.slice(0, 5);
};

const won = (net) => net > 0;

/* ---------------- 정의 ---------------- */
const DEFS = {
  /* ============ 바카라 ============ */
  baccarat: {
    stageClass: '',
    action: '플레이어 / 뱅커 배팅',
    note: '플레이어 2배 · 뱅커 1.95배 · 타이 9배(타이 시 P/B 반환)',
    defaultOpt: 'player',
    stage: () => `
      <div class="felt-mark">EVO BACCARAT</div>
      <div class="seat" data-seat="banker">
        <div class="seat-label">BANKER <b data-total="banker">—</b></div>
        <div class="hand" data-hand="banker">${cardPlaceholder()}<div class="pcard pcard--empty"></div></div>
      </div>
      <div class="vs">V S</div>
      <div class="seat" data-seat="player">
        <div class="seat-label">PLAYER <b data-total="player">—</b></div>
        <div class="hand" data-hand="player"><div class="pcard pcard--empty"></div><div class="pcard pcard--empty"></div></div>
      </div>`,
    options: () => `
      <div class="opt-grid opt-grid--3">
        <button class="opt" data-opt="player"><b>플레이어</b><small>2.00배</small></button>
        <button class="opt" data-opt="tie"><b>타이</b><small>9.00배</small></button>
        <button class="opt" data-opt="banker"><b>뱅커</b><small>1.95배</small></button>
      </div>
      <p class="hint mt-8">세 번째 카드는 서버가 바카라 룰대로 자동 처리합니다.</p>`,
    bind: (s2) => s2.bindSimpleOpt(),
    choice: (s2) => ({ pick: s2.opt.type }),
    clearStage: (s2) => {
      ['player', 'banker'].forEach((k) => {
        const hand = s2.q(`[data-hand="${k}"]`);
        hand.innerHTML = `<div class="pcard pcard--back"></div><div class="pcard pcard--back"></div>`;
        s2.q(`[data-total="${k}"]`).textContent = '—';
        s2.q(`[data-seat="${k}"]`).classList.remove('seat--win');
      });
      s2.$('.vs').textContent = 'V S';
    },
    animate: async (s2, res) => {
      const r = res.result || {};
      const pCards = r.player_cards || [];
      const bCards = r.banker_cards || [];
      await s2.wait(520);
      const hands = { player: pCards, banker: bCards };
      const maxLen = Math.max(pCards.length, bCards.length);
      for (let i = 0; i < maxLen; i++) {
        for (const side of ['player', 'banker']) {
          const card = hands[side][i];
          if (card === undefined) continue;
          const hand = s2.q(`[data-hand="${side}"]`);
          const target = hand.querySelector('.pcard--back, .pcard--empty');
          const html = cardFaceHTML(card, s2.suitFor(side, i, card), { delay: 0 });
          if (target) target.outerHTML = html;
          else hand.insertAdjacentHTML('beforeend', html);
          s2.tick(180);
          await s2.wait(150);
        }
      }
      s2.q('[data-total="player"]').textContent = r.player_total ?? '—';
      s2.q('[data-total="banker"]').textContent = r.banker_total ?? '—';
      s2.q(`[data-seat="${r.winner}"]`)?.classList.add('seat--win');
      s2.$('.vs').textContent = r.winner === 'tie' ? 'TIE' : 'VS';
    },
  },

  /* ============ 룰렛 ============ */
  roulette: {
    stageClass: '',
    action: '룰렛 스핀',
    note: '컬러·홀짝·하프 2배 · 더즌·컬럼 3배 · 숫자 36배',
    defaultOpt: 'color',
    defaultValue: 'red',
    stage: () => `
      <div class="roulette-wrap">
        <canvas width="760" height="760" aria-label="룰렛 휠"></canvas>
        <div class="roulette-result"><b data-number>—</b></div>
      </div>`,
    options: () => `
      <div class="row-between"><span class="bp-label">컬러</span></div>
      <div class="opt-grid opt-grid--2">
        <button class="opt opt--red" data-type="color" data-value="red">빨강 <small>2배</small></button>
        <button class="opt opt--black" data-type="color" data-value="black">검정 <small>2배</small></button>
      </div>
      <div class="row-between mt-12"><span class="bp-label">홀 / 짝</span></div>
      <div class="opt-grid opt-grid--2">
        <button class="opt" data-type="parity" data-value="odd">홀 <small>2배</small></button>
        <button class="opt" data-type="parity" data-value="even">짝 <small>2배</small></button>
      </div>
      <div class="row-between mt-12"><span class="bp-label">구간</span></div>
      <div class="opt-grid opt-grid--2">
        <button class="opt" data-type="half" data-value="low">1–18 <small>2배</small></button>
        <button class="opt" data-type="half" data-value="high">19–36 <small>2배</small></button>
      </div>
      <div class="row-between mt-12"><span class="bp-label">더즌 · 컬럼</span></div>
      <div class="opt-grid opt-grid--3">
        ${[1, 2, 3].map((d) => `<button class="opt" data-type="dozen" data-value="${d}">${d}구간 <small>3배</small></button>`).join('')}
      </div>
      <div class="opt-grid opt-grid--3 mt-8">
        ${[1, 2, 3].map((c2) => `<button class="opt" data-type="column" data-value="${c2}">${c2}열 <small>3배</small></button>`).join('')}
      </div>
      <div class="row-between mt-16"><span class="bp-label">숫자 직접 선택</span><span class="hint">36배</span></div>
      <div class="numgrid">
        <button class="green" data-type="number" data-value="0">0</button>
        ${Array.from({ length: 36 }, (_, i) => i + 1).map((n) => `<button class="${ROULETTE_RED.has(n) ? 'red' : 'black'}" data-type="number" data-value="${n}">${n}</button>`).join('')}
      </div>`,
    bind: (s2) => s2.bindRadio('[data-type]'),
    choice: (s2) => s2.rouletteChoice(),
    clearStage: (s2) => {
      s2.q('[data-number]').textContent = '—';
      s2.q('[data-number]').className = '';
    },
    init: (s2) => { s2.wheel = new Wheel(s2.$('canvas'), s2.def); s2.wheel.draw(0); },
    animate: async (s2, res) => {
      const n = res.result?.number ?? 0;
      await s2.wheel.spinTo(n);
      const el = s2.q('[data-number]');
      el.textContent = String(n);
      el.className = rouletteColor(n);
    },
  },

  /* ============ 블랙잭 ============ */
  blackjack: {
    stageClass: '',
    action: '딜 & 스탠드',
    note: '블랙잭 2.5배 · 승리 2배 · 푸시 1배 · 17 미만 자동 히트',
    defaultOpt: 'deal',
    stage: () => `
      <div class="seat" data-seat="dealer">
        <div class="seat-label">DEALER <b data-total="dealer">—</b></div>
        <div class="hand" data-hand="dealer"><div class="pcard pcard--empty"></div><div class="pcard pcard--empty"></div></div>
      </div>
      <div class="vs" data-outcome-line>BLACKJACK</div>
      <div class="seat" data-seat="player">
        <div class="seat-label">PLAYER <b data-total="player">—</b></div>
        <div class="hand" data-hand="player"><div class="pcard pcard--empty"></div><div class="pcard pcard--empty"></div></div>
      </div>`,
    options: () => `
      <div class="opt-grid">
        <button class="opt" data-opt="deal" style="min-height:58px"><b>딜 시작</b><small>서버가 기본 전략으로 자동 플레이</small></button>
      </div>
      <p class="hint mt-8">17 미만이면 자동으로 카드를 더 받습니다. 결과와 지급은 한 번에 처리됩니다.</p>`,
    bind: (s2) => s2.bindSimpleOpt(),
    choice: () => ({}),
    clearStage: (s2) => {
      ['dealer', 'player'].forEach((k) => {
        s2.q(`[data-hand="${k}"]`).innerHTML = `<div class="pcard pcard--back"></div><div class="pcard pcard--back"></div>`;
        s2.q(`[data-total="${k}"]`).textContent = '—';
        s2.q(`[data-seat="${k}"]`).classList.remove('seat--win');
      });
      s2.q('[data-outcome-line]').textContent = 'BLACKJACK';
    },
    animate: async (s2, res) => {
      const r = res.result || {};
      await s2.wait(480);
      const p = r.player_cards || [];
      const d = r.dealer_cards || [];
      const maxLen = Math.max(p.length, d.length);
      for (let i = 0; i < maxLen; i++) {
        for (const side of ['player', 'dealer']) {
          const cards = side === 'player' ? p : d;
          if (cards[i] === undefined) continue;
          const hand = s2.q(`[data-hand="${side}"]`);
          const target = hand.querySelectorAll('.pcard--back')[0];
          const html = cardFaceHTML(cards[i], s2.suitFor(side, i, cards[i]), { delay: 0 });
          if (target) target.outerHTML = html; else hand.insertAdjacentHTML('beforeend', html);
          await s2.wait(130);
        }
      }
      s2.q('[data-total="player"]').textContent = r.player_total ?? '—';
      s2.q('[data-total="dealer"]').textContent = r.dealer_total ?? '—';
      const winnerSeat = ['blackjack', 'win', 'dealer_bust'].includes(r.outcome)
        ? 'player'
        : ['lose', 'bust'].includes(r.outcome) ? 'dealer' : '';
      if (winnerSeat) s2.q(`[data-seat="${winnerSeat}"]`)?.classList.add('seat--win');
      s2.q('[data-outcome-line]').textContent = ({ blackjack: 'BLACKJACK', win: 'PLAYER WIN', push: 'PUSH', lose: 'DEALER WIN', bust: 'BUST', dealer_bust: 'DEALER BUST' })[r.outcome] || '—';
    },
  },

  /* ============ 식보 ============ */
  sicbo: {
    stageClass: 'stage--dice',
    action: '주사위 굴리기',
    note: '빅·스몰·홀짝 2배 · 합계 7~61배 · 트리플 31/181배 · 싱글 2~4배',
    defaultOpt: 'big',
    stage: () => `
      <div class="dice-tray" data-tray>
        ${[0, 1, 2].map(() => `<div class="die" data-die>${Array.from({ length: 9 }, (_, i) => `<div class="${i % 2 === 0 ? 'pip' : ''}"></div>`).join('')}</div>`).join('')}
      </div>
      <div class="dice-total" data-total>합계 —</div>`,
    options: () => `
      <div class="opt-grid opt-grid--4">
        <button class="opt" data-type="big" data-value="">빅 <small>2배</small></button>
        <button class="opt" data-type="small" data-value="">스몰 <small>2배</small></button>
        <button class="opt" data-type="odd" data-value="">홀 <small>2배</small></button>
        <button class="opt" data-type="even" data-value="">짝 <small>2배</small></button>
      </div>
      <div class="opt-grid opt-grid--2 mt-8">
        <button class="opt" data-type="any_triple" data-value="">애니 트리플 <small>31배</small></button>
        <button class="opt" data-type="specific_triple" data-triple="1" data-value="1-1-1">지정 트리플 <small>181배</small></button>
      </div>
      <div class="row mt-12" style="gap:8px">
        <label class="field grow"><span class="bp-label">합계</span>
          <select class="select" data-sum><option value="">선택 안 함</option>${Array.from({ length: 14 }, (_, i) => i + 4).map((n) => `<option value="${n}">${n} (${sumOdds(n)}배)</option>`).join('')}</select>
        </label>
        <label class="field grow"><span class="bp-label">싱글</span>
          <select class="select" data-single><option value="">선택 안 함</option>${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}">${n} (2~4배)</option>`).join('')}</select>
        </label>
      </div>
      <p class="hint mt-8">주사위 3개가 모두 같으면 빅·스몰·홀짝은 꽝입니다.</p>`,
    bind: (s2) => {
      s2.bindRadio('[data-type]');
      s2.$('[data-sum]').addEventListener('change', (e) => {
        const v = e.target.value;
        if (v) {
          s2.$('[data-single]').value = '';
          s2.setOpt('sum', v);
          s2.syncPressed('[data-type="sum"]', true);
        } else if (s2.opt.type === 'sum') s2.setOpt('big', '');
      });
      s2.$('[data-single]').addEventListener('change', (e) => {
        const v = e.target.value;
        if (v) {
          s2.$('[data-sum]').value = '';
          s2.setOpt('single', v);
        } else if (s2.opt.type === 'single') s2.setOpt('big', '');
      });
      s2.$('[data-triple]').addEventListener('click', () => {
        const cur = Number(s2.$('[data-triple]').dataset.triple || 1);
        const next = (cur % 6) + 1;
        s2.$('[data-triple]').dataset.triple = String(next);
        s2.$('[data-triple]').dataset.value = `${next}-${next}-${next}`;
        s2.$('[data-triple]').querySelector('small').textContent = `${next}·${next}·${next} · 181배`;
        s2.setOpt('specific_triple', `${next}-${next}-${next}`);
      });
      s2.syncPressed();
    },
    choice: (s2) => ({ type: s2.opt.type, value: s2.opt.value ?? '' }),
    clearStage: (s2) => {
      s2.q('[data-total]').textContent = '합계 —';
      s2.$$('[data-die]').forEach((d) => { d.classList.remove('roll'); d.style.transform = ''; });
    },
    animate: async (s2, res) => {
      const r = res.result || {};
      const dice = r.dice || [1, 1, 1];
      const els = s2.$$('[data-die]');
      els.forEach((d) => { d.classList.remove('roll'); void d.offsetWidth; d.classList.add('roll'); });
      await s2.wait(420);
      els.forEach((d, i) => { d.innerHTML = pipHTML(dice[i]); });
      await s2.wait(380);
      els.forEach((d) => d.classList.remove('roll'));
      s2.q('[data-total]').textContent = `합계 ${r.total}${r.triple ? ' · 트리플' : ''}`;
    },
  },

  /* ============ 드래곤 타이거 ============ */
  'dragon-tiger': {
    stageClass: '',
    action: '드래곤 / 타이거 배팅',
    note: '드래곤·타이거 승리 2배 · 타이 9배',
    defaultOpt: 'dragon',
    stage: () => `
      <div class="row" style="width:100%;gap:18px;justify-content:center;align-items:stretch">
        <div class="seat" data-seat="dragon" style="flex:1">
          <div class="seat-label" style="color:#FCA5A5">DRAGON <b data-total="dragon">—</b></div>
          <div class="hand" data-hand="dragon">${cardPlaceholder()}</div>
        </div>
        <div class="vs" style="align-self:center">V S</div>
        <div class="seat" data-seat="tiger" style="flex:1">
          <div class="seat-label" style="color:#93C5FD">TIGER <b data-total="tiger">—</b></div>
          <div class="hand" data-hand="tiger">${cardPlaceholder()}</div>
        </div>
      </div>`,
    options: () => `
      <div class="opt-grid opt-grid--3">
        <button class="opt" data-opt="dragon" style="border-color:rgba(248,113,113,.4)"><b>드래곤</b><small>2.00배</small></button>
        <button class="opt" data-opt="tie"><b>타이</b><small>9.00배</small></button>
        <button class="opt" data-opt="tiger" style="border-color:rgba(96,165,250,.4)"><b>타이거</b><small>2.00배</small></button>
      </div>`,
    bind: (s2) => s2.bindSimpleOpt(),
    choice: (s2) => ({ pick: s2.opt.type }),
    clearStage: (s2) => {
      ['dragon', 'tiger'].forEach((k) => {
        s2.q(`[data-hand="${k}"]`).innerHTML = `<div class="pcard pcard--back"></div>`;
        s2.q(`[data-total="${k}"]`).textContent = '—';
        s2.q(`[data-seat="${k}"]`).classList.remove('seat--win');
      });
    },
    animate: async (s2, res) => {
      const r = res.result || {};
      await s2.wait(480);
      for (const [side, card] of [['dragon', r.dragon_card], ['tiger', r.tiger_card]]) {
        const hand = s2.q(`[data-hand="${side}"]`);
        const back = hand.querySelector('.pcard--back');
        const html = cardFaceHTML(card, s2.suitFor(side, 0, card), { delay: 0 });
        if (back) back.outerHTML = html;
        s2.q(`[data-total="${side}"]`).textContent = rankLabel(card);
        await s2.wait(200);
      }
      s2.q(`[data-seat="${r.winner}"]`)?.classList.add('seat--win');
    },
  },

  /* ============ 슬롯머신 ============ */
  slots: {
    stageClass: 'stage--slot',
    action: '스핀',
    note: '3개 일치 5~50배 · 페어 2~3배 · 체리 2배',
    defaultOpt: 'spin',
    stage: () => `
      <div class="slot-marquee">EVO SLOTS</div>
      <div class="slot-machine">
        <div class="slot-reels">
          ${[0, 1, 2].map(() => `<div class="reel" data-reel><div class="reel__strip" data-strip>${['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'].map((sym) => `<div class="reel__cell">${symbolSVG(sym)}</div>`).join('')}</div></div>`).join('')}
        </div>
      </div>`,
    options: () => `
      <div class="opt-grid">
        <button class="opt" data-opt="spin" style="min-height:58px"><b>릴 회전</b><small>3개 심볼이 일치하면 지급</small></button>
      </div>`,
    bind: (s2) => s2.bindSimpleOpt(),
    choice: () => ({}),
    clearStage: (s2) => {
      s2.$$('[data-reel]').forEach((r) => r.classList.remove('reel--win'));
      s2.$$('[data-strip]').forEach((strip, i) => {
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'].map((sym) => `<div class="reel__cell">${symbolSVG(sym)}</div>`).join('');
      });
    },
    animate: async (s2, res) => {
      const r = res.result || {};
      const reels = r.reels || ['cherry', 'cherry', 'cherry'];
      const strips = s2.$$('[data-strip]');
      const cells = s2.$$('[data-reel]');
      await s2.wait(80);
      strips.forEach((strip, i) => {
        const filler = Array.from({ length: 7 }, () => ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'][Math.floor(Math.random() * 6)]);
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = [...filler, reels[i]].map((sym) => `<div class="reel__cell">${symbolSVG(sym)}</div>`).join('');
        void strip.offsetHeight;
        const dur = 900 + i * 260;
        strip.style.transition = `transform ${dur}ms cubic-bezier(.12,.72,.24,1)`;
        strip.style.transform = `translateY(-${(filler.length) * 112}px)`;
      });
      await s2.wait(900 + 2 * 260 + 90);
      const win = (r.multiplier || 0) > 0;
      if (win) cells.forEach((c) => c.classList.add('reel--win'));
      strips.forEach((strip, i) => {
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        strip.innerHTML = `<div class="reel__cell">${symbolSVG(reels[i])}</div>`;
      });
    },
  },

  /* ============ 크레이지 타임 ============ */
  'crazy-time': {
    stageClass: 'stage--live',
    action: '휠 스핀',
    note: '1x 2배 · 2x 3배 · 5x 6배 · 10x 11배 · 캐시헌트 20배 · 코인플립 15배 · 파친코 25배',
    defaultOpt: '1x',
    stage: () => `
      <div class="wheel-wrap">
        <canvas width="760" height="760" aria-label="크레이지 타임 휠"></canvas>
        <svg class="wheel-pointer" width="26" height="26" viewBox="0 0 26 26"><path d="M13 24 3 6h20Z" fill="#F5D061" stroke="#8C6D1F" stroke-width="1.4"/></svg>
      </div>`,
    options: () => `
      <div class="opt-grid opt-grid--4">
        ${[['1x', '1배', 2], ['2x', '2배', 3], ['5x', '5배', 6], ['10x', '10배', 11]].map(([k, l, m]) => `<button class="opt" data-opt="${k}"><b>${l}</b><small>${m}배</small></button>`).join('')}
      </div>
      <div class="opt-grid opt-grid--3 mt-8">
        ${[['cash_hunt', '캐시 헌트', 20], ['coin_flip', '코인 플립', 15], ['pachinko', '파친코', 25]].map(([k, l, m]) => `<button class="opt" data-opt="${k}"><b>${l}</b><small>${m}배</small></button>`).join('')}
      </div>
      <p class="hint mt-8">휠에는 꽝(×) 구간도 있습니다. 선택한 구간에 멈춰야 지급됩니다.</p>`,
    bind: (s2) => s2.bindSimpleOpt(),
    choice: (s2) => ({ pick: s2.opt.type }),
    init: (s2) => { s2.wheel = new SegmentWheel(s2.$('canvas'), CRAZY_SEGMENTS); s2.wheel.draw(0); },
    clearStage: () => {},
    animate: async (s2, res) => {
      const seg = res.result?.segment || 'loss';
      await s2.wheel.spinTo(seg);
    },
  },

  /* ============ 코인 플립 ============ */
  'coin-flip': {
    stageClass: 'stage--arcade',
    action: '코인 던지기',
    note: '앞면 / 뒷면 적중 시 1.97배',
    defaultOpt: 'heads',
    stage: () => `
      <div class="coin-stage">
        <div class="coin" data-coin>
          <div class="coin__face">H</div>
          <div class="coin__face coin__face--back">T</div>
        </div>
      </div>`,
    options: () => `
      <div class="opt-grid opt-grid--2">
        <button class="opt" data-opt="heads"><b>앞면 (H)</b><small>1.97배</small></button>
        <button class="opt" data-opt="tails"><b>뒷면 (T)</b><small>1.97배</small></button>
      </div>`,
    bind: (s2) => s2.bindSimpleOpt(),
    choice: (s2) => ({ pick: s2.opt.type }),
    clearStage: (s2) => {
      const coin = s2.$('[data-coin]');
      coin.classList.remove('spin');
      coin.style.transform = 'rotateY(0deg)';
    },
    animate: async (s2, res) => {
      const side = res.result?.side || 'heads';
      const coin = s2.$('[data-coin]');
      coin.classList.remove('spin');
      void coin.offsetWidth;
      coin.style.transform = '';
      coin.classList.add('spin');
      await s2.wait(1750);
      coin.classList.remove('spin');
      coin.style.transition = 'none';
      coin.style.transform = `rotateY(${side === 'heads' ? 1800 : 1980}deg)`;
      await s2.wait(30);
      coin.style.transition = '';
    },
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
  { key: 'loss', label: '×', color: '#1F2937' },
];

const sumOdds = (n) => ({ 4: 61, 17: 61, 5: 31, 16: 31, 6: 19, 15: 19, 7: 13, 14: 13, 8: 9, 13: 9 }[n] || 7);
const pipHTML = (v) => {
  const map = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const on = new Set(map[v] || []);
  return Array.from({ length: 9 }, (_, i) => `<div class="${on.has(i) ? 'pip' : ''}"></div>`).join('');
};

/* ---------------- 캔버스 휠 ---------------- */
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
    const size = Math.max(240, Math.min(rect.width || 360, 420));
    this.canvas.width = size * this.dpr;
    this.canvas.height = size * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.size = size;
    this.cx = size / 2;
    this.cy = size / 2;
    this.r = size / 2 - 6;
  }
  draw(rot) {
    const { ctx, cx, cy, r } = this;
    const size = this.size;
    ctx.clearRect(0, 0, size, size);
    // 바깥 골드 림
    const rim = ctx.createLinearGradient(0, 0, size, size);
    rim.addColorStop(0, '#F7E7A6'); rim.addColorStop(.5, '#B08E2C'); rim.addColorStop(1, '#6E5317');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#0A0C11'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = rim; ctx.stroke();

    const seg = (Math.PI * 2) / 37;
    for (let i = 0; i < 37; i++) {
      const start = rot + i * seg - Math.PI / 2;
      const n = ROULETTE_ORDER[i];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r - 12, start, start + seg);
      ctx.closePath();
      ctx.fillStyle = n === 0 ? '#0E7A5A' : ROULETTE_RED.has(n) ? '#A8272B' : '#171A22';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 1; ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + seg / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = n === 0 ? '#D1FAE5' : '#F3F4F6';
      ctx.font = `${Math.max(9, r * 0.055)}px ui-monospace, monospace`;
      ctx.fillText(String(n), r - 26, 4);
      ctx.restore();
    }
    // 허브
    const hub = ctx.createRadialGradient(cx - r * .12, cy - r * .16, 2, cx, cy, r * .34);
    hub.addColorStop(0, '#3A3F4C'); hub.addColorStop(1, '#0B0D12');
    ctx.beginPath(); ctx.arc(cx, cy, r * .34, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(212,175,55,.55)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * .26, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245,208,97,.25)'; ctx.setLineDash([4, 5]); ctx.stroke(); ctx.setLineDash([]);
    // 포인터 삼각형
    ctx.beginPath(); ctx.moveTo(cx, cy - r + 2); ctx.lineTo(cx - 7, cy - r + 16); ctx.lineTo(cx + 7, cy - r + 16); ctx.closePath();
    ctx.fillStyle = '#F5D061'; ctx.fill();
  }
  async spinTo(number) {
    const idx = ROULETTE_ORDER.indexOf(number);
    const seg = 360 / 37;
    const centerDeg = (idx + 0.5) * seg;
    const start = this.rot;
    const startDeg = (start * 180) / Math.PI;
    const jitter = (Math.random() - 0.5) * seg * 0.55;
    let targetDeg = -centerDeg + jitter;
    while (targetDeg < startDeg + 360 * 4) targetDeg += 360;
    const total = targetDeg - startDeg;
    const dur = 2700;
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
    const size = Math.max(240, Math.min(rect.width || 360, 420));
    this.canvas.width = size * this.dpr;
    this.canvas.height = size * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.size = size; this.cx = size / 2; this.cy = size / 2; this.r = size / 2 - 8;
  }
  draw(rot) {
    const { ctx, cx, cy, r, segments } = this;
    const n = segments.length;
    const seg = (Math.PI * 2) / n;
    ctx.clearRect(0, 0, this.size, this.size);
    const rim = ctx.createLinearGradient(0, 0, this.size, this.size);
    rim.addColorStop(0, '#FFF0B8'); rim.addColorStop(.6, '#C9A43B'); rim.addColorStop(1, '#6E5317');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = '#0B0812'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = rim; ctx.stroke();
    for (let i = 0; i < n; i++) {
      const a0 = rot + i * seg - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r - 12, a0, a0 + seg); ctx.closePath();
      ctx.fillStyle = segments[i].color; ctx.fill();
      ctx.strokeStyle = 'rgba(10,8,18,.85)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a0 + seg / 2);
      ctx.textAlign = 'center'; ctx.fillStyle = '#0B0710'; ctx.font = `700 ${Math.max(9, r * .062)}px Georgia, serif`;
      ctx.fillText(segments[i].label, r * .68, 4); ctx.restore();
    }
    const hub = ctx.createRadialGradient(cx - 10, cy - 12, 2, cx, cy, r * .3);
    hub.addColorStop(0, '#241B3C'); hub.addColorStop(1, '#0A0712');
    ctx.beginPath(); ctx.arc(cx, cy, r * .3, 0, Math.PI * 2); ctx.fillStyle = hub; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(212,175,55,.6)'; ctx.stroke();
    ctx.fillStyle = '#F5D061'; ctx.font = `700 ${Math.max(10, r * .075)}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('EVO', cx, cy + 5);
  }
  async spinTo(key) {
    const i = Math.max(0, this.segments.findIndex((s2) => s2.key === key));
    const seg = 360 / this.segments.length;
    const startDeg = (this.rot * 180) / Math.PI;
    let target = -(i + 0.5) * seg + (Math.random() - 0.5) * seg * 0.5;
    while (target < startDeg + 360 * 4) target += 360;
    const total = target - startDeg;
    const t0 = performance.now();
    const dur = 2800;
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

/* ---------------- 게임 화면 ---------------- */
class GameScreen {
  constructor(ctx, def) {
    this.ctx = ctx;
    this.def = def;
    this.game = ctx.game;
    this.min = this.game.min_bet;
    this.max = this.game.max_bet;
    this.bet = Math.min(this.max, Math.max(this.min, Math.round(1000 / this.min) * this.min));
    this.opt = { type: def.defaultOpt, value: def.defaultValue ?? '' };
    this.busy = false;
    this.key = null;
    this.lastResult = null;
    this.stageTimers = [];
  }

  q(sel) { return this.host.querySelector(sel); }
  $$(sel) { return [...this.host.querySelectorAll(sel)]; }
  $ (sel) { return this.host.querySelector(sel); }
  wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
  tick() {}
  suitFor(side, i, card) {
    const base = side === 'player' || side === 'dragon' ? 0 : 1;
    const idx = (base * 3 + i + (card % 4)) % 4;
    return ['s', 'h', 'd', 'c'][idx];
  }

  mount(host) {
    this.host = host;
    const d = this.def;
    host.innerHTML = `
      <div class="game-layout">
        <div class="col" style="gap:14px">
          <div class="stage ${d.stageClass || ''}" data-stage>
            <div class="stage__felt" data-felt>${d.stage()}</div>
            <div class="stage__bar">
              <span class="live"><i class="dot dot--live"></i>LIVE TABLE</span>
              <span data-stage-info>${esc(this.game.name)} · ${fmt(this.min)} ~ ${fmt(this.max)} 칩</span>
            </div>
            <div class="outcome" data-outcome hidden></div>
          </div>
          <div class="bp-card">
            <div class="row-between" style="margin-bottom:10px">
              <span class="bp-label">베팅 선택</span>
              <span class="hint" data-payout-hint>${esc(d.note)}</span>
            </div>
            <div data-options>${d.options()}</div>
          </div>
          <div class="bp-card">
            <div class="row-between" style="margin-bottom:8px">
              <span class="bp-label">이 게임 최근 기록</span>
              <button class="btn btn--sm btn--ghost" data-open-history>전체 기록</button>
            </div>
            <div class="hist-strip" data-recent><span class="hint">아직 기록이 없습니다</span></div>
            <div class="col" data-recent-list style="margin-top:10px;gap:6px"></div>
          </div>
        </div>

        <div class="betpanel" data-panel>
          <div class="bp-card">
            <div class="bp-row"><span class="bp-label">보유 칩</span><span class="bp-balance num" data-balance>${fmt(this.ctx.balance())}</span></div>
            <div class="bp-row" style="margin-top:14px"><span class="bp-label">베팅 금액</span><span class="hint">최소 ${fmt(this.min)} · 최대 ${fmt(this.max)}</span></div>
            <div class="bp-bet"><span data-bet>${fmt(this.bet)}</span><small>CHIPS</small></div>
            <div class="bp-stepper">
              <button class="btn btn--ghost" data-step="-1" aria-label="베팅 줄이기">${icons.minus}</button>
              <input class="input num" data-bet-input inputmode="numeric" value="${this.bet}" aria-label="베팅 금액 직접 입력" style="text-align:center">
              <button class="btn btn--ghost" data-step="1" aria-label="베팅 늘리기">${icons.plus}</button>
            </div>
            <div class="chip-row" data-chips></div>
          </div>
          <div class="bp-card">
            <button class="btn btn--gold bp-play" data-play>${esc(d.action)}</button>
            <p class="bp-note" data-note>${esc(d.note)}</p>
            <div class="bp-result mt-12" data-result-line style="display:none"></div>
          </div>
          <div class="bp-card">
            <div class="row-between"><span class="bp-label">최근 결과</span><span class="hint" data-streak></span></div>
            <div class="hist-strip" data-panel-hist><span class="hint">—</span></div>
          </div>
        </div>
      </div>

      <div class="betbar" data-betbar>
        <div class="betbar__row">
          <div class="betbar__amt"><span>베팅</span><b data-mbet>${fmt(this.bet)}</b></div>
          <div class="betbar__chips grow" data-mchips></div>
        </div>
        <button class="btn btn--gold" data-mplay style="width:100%;min-height:48px;margin-top:9px">${esc(d.action)}</button>
      </div>`;

    // 옵션 초기 상태
    this.syncPressed();
    if (d.bind) d.bind(this);
    if (d.init) d.init(this);
    this.renderChips();
    this.bindBet();
    this.q('[data-play]').addEventListener('click', () => this.play());
    this.q('[data-mplay]').addEventListener('click', () => this.play());
    this.q('[data-open-history]').addEventListener('click', () => this.ctx.go('#/history'));
    this.loadRecent();
  }

  syncPressed() {
    const { type, value } = this.opt;
    this.$$('[data-opt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.opt === type)));
    this.$$('[data-type]').forEach((b) => {
      const same = b.dataset.type === type && String(b.dataset.value ?? '') === String(value ?? '');
      b.setAttribute('aria-pressed', String(same));
    });
  }

  syncPressedDisplay() { this.syncPressed(); }

  bindSimpleOpt() {
    this.$$('[data-opt]').forEach((b) => b.addEventListener('click', () => {
      this.opt = { type: b.dataset.opt, value: '' };
      this.syncPressed();
    }));
  }

  bindRadio(sel) {
    this.$$(sel).forEach((b) => b.addEventListener('click', () => {
      this.opt = { type: b.dataset.type, value: b.dataset.value ?? '' };
      this.syncPressed();
    }));
  }

  setOpt(type, value = '') {
    this.opt = { type, value };
    this.syncPressed();
  }

  rouletteChoice() {
    const map = { color: 'color', parity: 'parity', half: 'half', dozen: 'dozen', column: 'column', number: 'number' };
    return { type: map[this.opt.type] || 'color', value: String(this.opt.value ?? 'red') };
  }

  renderChips() {
    const steps = chipSteps(this.min, this.max);
    const html = steps.map((v) => `<button class="chipbtn" data-chip="${v}" aria-pressed="${v === this.bet}"><span>${v >= 1000 ? `${v / 1000}K` : v}</span></button>`).join('');
    this.q('[data-chips]').innerHTML = html;
    const m = this.q('[data-mchips]');
    if (m) m.innerHTML = steps.slice(0, 4).map((v) => `<button class="chipbtn" data-chip="${v}" aria-pressed="${v === this.bet}"><span>${v >= 1000 ? `${v / 1000}K` : v}</span></button>`).join('');
    this.$$('[data-chip]').forEach((b) => b.addEventListener('click', () => this.setBet(+b.dataset.chip)));
  }

  bindBet() {
    this.q('[data-step="-1"]').addEventListener('click', () => this.setBet(this.bet - this.step()));
    this.q('[data-step="1"]').addEventListener('click', () => this.setBet(this.bet + this.step()));
    const input = this.q('[data-bet-input]');
    input.addEventListener('change', () => this.setBet(Number(String(input.value).replace(/[^\d]/g, '')) || this.min));
    input.addEventListener('blur', () => { input.value = this.bet; });
  }

  step() {
    return this.min >= 1000 ? this.min : Math.max(100, Math.round(this.min * 2));
  }

  setBet(next) {
    const clamped = Math.min(this.max, Math.max(this.min, Math.round(next)));
    this.bet = clamped;
    this.key = null;
    this.q('[data-bet]').textContent = fmt(clamped);
    this.q('[data-mbet]').textContent = fmt(clamped);
    this.q('[data-bet-input]').value = clamped;
    this.$$('[data-chip]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.chip === clamped)));
  }

  setBusy(busy) {
    this.busy = busy;
    const btns = [this.q('[data-play]'), this.q('[data-mplay]')];
    btns.forEach((b) => {
      b.disabled = busy;
      if (busy) {
        b.dataset.label = b.dataset.label || b.innerHTML;
        b.innerHTML = `<span class="spin"></span> 처리 중`;
      } else if (b.dataset.label) b.innerHTML = b.dataset.label;
    });
  }

  async loadRecent() {
    try {
      const { history } = await api.history(8, this.game.slug);
      this.recentList = (history || []).map((h) => ({
        bet_amount: h.bet_amount, payout_amount: h.payout_amount, net_delta: h.net_delta, result_summary: h.result_summary,
      }));
      this.renderRecent(this.recentList);
    } catch { /* 무시 */ }
  }

  renderRecent(list) {
    const strip = this.q('[data-recent]');
    const rows = this.q('[data-recent-list]');
    const ph = this.q('[data-panel-hist]');
    if (!list.length) return;
    strip.innerHTML = list.slice(0, 8).reverse().map((h) => {
      const kind = outcomeKind(h.payout_amount, h.bet_amount);
      return `<span class="hist-dot ${kind}">${kind === 'win' ? 'W' : kind === 'push' ? 'P' : 'L'}</span>`;
    }).join('');
    ph.innerHTML = strip.innerHTML;
    rows.innerHTML = list.slice(0, 4).map((h) => {
      const kind = outcomeKind(h.payout_amount, h.bet_amount);
      return `<div class="row-between" style="font-size:12px">
        <span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(describeResult(this.game.slug, h.result_summary))}</span>
        <b class="num" style="color:${kind === 'win' ? '#6EE7B7' : kind === 'lose' ? '#FCA5A5' : '#FCD34D'}">${h.net_delta > 0 ? '+' : ''}${fmt(h.net_delta)}</b>
      </div>`;
    }).join('');
  }

  async play() {
    if (this.busy) return;
    if (this.bet > this.ctx.balance()) {
      toast('보유 칩이 부족합니다. 지갑에서 정산·충전 상태를 확인해 주세요.', { type: 'err', title: '베팅할 수 없습니다' });
      return;
    }
    const choice = this.def.choice(this);
    if (this.key === null) this.key = randKey(`evo-${this.game.slug}`);

    this.setBusy(true);
    this.clearOutcome();
    try { this.def.clearStage?.(this); } catch { /* noop */ }

    try {
      const res = await api.play({ slug: this.game.slug, bet: this.bet, choice, key: this.key });
      this.key = null; // 성공 → 다음 베팅은 새 키
      this.applyResult(res);
      try { await this.def.animate(this, res); } catch (e) { /* 애니메이션 실패해도 결과는 표시 */ }
      this.showOutcome(res);
      this.ctx.onBalance(res.balance);
      this.recentList = [{
        bet_amount: res.bet, payout_amount: res.payout, net_delta: res.net, result_summary: res.result,
      }, ...(this.recentList || [])].slice(0, 8);
      this.renderRecent(this.recentList);
    } catch (err) {
      if (err.isAuth) { this.ctx.onAuthError(); return; }
      toast(err.message, { type: 'err', title: '게임을 진행하지 못했습니다' });
      const line = this.q('[data-result-line]');
      line.style.display = 'flex';
      line.innerHTML = `<span class="tone-red">${esc(err.message)}</span>`;
      // 네트워크 오류면 같은 키로 재시도할 수 있게 남겨 둔다.
      if (!err.isNetwork) this.key = null;
    } finally {
      this.setBusy(false);
    }
  }

  applyResult(res) {
    this.lastResult = res;
    const line = this.q('[data-result-line]');
    const kind = outcomeKind(res.payout, res.bet);
    line.style.display = 'flex';
    line.innerHTML = `<span class="muted">${esc(describeResult(this.game.slug, res.result))}</span>
      <b style="color:${kind === 'win' ? '#6EE7B7' : kind === 'lose' ? '#FCA5A5' : '#FCD34D'}">지급 ${fmt(res.payout)} <span class="dim">/</span> ${res.net > 0 ? '+' : ''}${fmt(res.net)}</b>`;
    this.q('[data-balance]').textContent = fmt(res.balance);
  }

  showOutcome(res) {
    const el = this.q('[data-outcome]');
    const net = res.net;
    const kind = net > 0 ? 'win' : net === 0 ? 'push' : 'lose';
    const title = kind === 'win' ? '승리' : kind === 'push' ? '푸시' : '아쉽습니다';
    el.hidden = false;
    el.innerHTML = `<div class="outcome__main">
        <div class="outcome__title ${kind === 'win' ? 'win' : kind === 'push' ? '' : 'lose'}">${title}</div>
        <div class="outcome__sub">${esc(describeResult(this.game.slug, res.result))} · 보유 ${fmt(res.balance)}</div>
      </div>
      <div class="outcome__amt ${net >= 0 ? 'plus' : 'minus'}">${net > 0 ? '+' : ''}${fmt(net)} 칩</div>`;
    clearTimeout(this.outcomeTimer);
    this.outcomeTimer = setTimeout(() => this.clearOutcome(), 3200);
  }

  clearOutcome() {
    const el = this.q('[data-outcome]');
    if (el) { el.hidden = true; el.innerHTML = ''; }
    clearTimeout(this.outcomeTimer);
  }
}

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
export const GAME_CATEGORY = { table: '테이블', slot: '슬롯', live: '라이브', arcade: '아케이드' };
