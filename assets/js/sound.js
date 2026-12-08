/* EVO CASINO · 사운드 — 실제 녹음 기반 효과음 + 라이브 스튜디오 BGM
   - 모든 효과음은 assets/audio/*.mp3 (실제 녹음 · CC0/사용자 조율 음원)를 디코딩해 재생한다.
   - BGM 은 게임별로 studio / gameshow 두 트랙을 크로스페이드로 전환한다(은은한 볼륨 0.22).
   - iOS Safari: 첫 터치에서 AudioContext 를 resume 한다. 그 전에는 소리를 내지 않는다.
   - 음소거 상태는 localStorage 에 저장되어 새로고침·페이지 이동 후에도 유지된다. */

const KEY = 'evo.casino.sound.v1';
const DIR = 'assets/audio/';
/* 내용이 바뀐 오디오만 리비전 쿼리를 붙여 브라우저 캐시(force-cache)를 우회한다.
   → 파일을 교체할 때 이 표에 새 리비전을 적으면 다음 방문에서 바로 새 소리를 받는다. */
const REV = { 'win-chips.mp3': '202612374' };
const audioUrl = (name) => DIR + name + (REV[name] ? '?r=' + REV[name] : '');

/* 이름 → 파일(여러 개면 매번 무작위로 골라 자연스럽게 반복) */
const FILES = {
  click: ['click.mp3'],
  chip: ['chip-place.mp3'],
  chipBack: ['chip-back.mp3'],
  card: ['card-flip.mp3', 'card-deal.mp3'],
  tick: ['wheel-tick.mp3'],
  dice: ['dice-roll.mp3'],
  diceShake: ['dice-shake.mp3'],
  roulette: ['roulette-spin.mp3'],
  lock: ['lock.mp3'],
  win: ['win-chips.mp3'],
  bigwin: ['win-big.mp3'],
  lose: ['lose.mp3'],
  bonus: ['bonus.mp3'],
  reveal: ['reveal.mp3'],
};

const SFX_GAIN = 0.75;   // 효과음 버스
const BGM_GAIN = 0.22;   // BGM 버스
const SCENES = { studio: 'bgm-studio.mp3', gameshow: 'bgm-gameshow.mp3' };
/* 크레이지타임·레이스트랙·게임쇼/아케이드 계열은 게임쇼 트랙 */
const GAMESHOW = new Set(['crazy-time', 'race-track', 'coin-flip', 'slots']);

const readPref = () => {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { muted: false };
    const v = JSON.parse(raw);
    return { muted: v?.muted === true };
  } catch { return { muted: false }; }
};

let pref = readPref();
let ac = null;
let master = null;
let sfxBus = null;
let bgmBus = null;
let unlocked = false;
let lastTick = 0;
let lastShake = 0;
let scene = null;                 // 화면이 요청한 BGM 장면
const bufs = new Map();           // 파일명 → AudioBuffer
const loads = new Map();          // 파일명 → Promise
const raws = new Map();           // 파일명 → ArrayBuffer (터치 전 미리 받아 둔 원본)
const failed = new Set();
let bgm = { scene: null, src: null, gain: null, url: null };

function makeCtx() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 1;
    master.connect(ac.destination);
    sfxBus = ac.createGain();
    sfxBus.gain.value = SFX_GAIN;
    sfxBus.connect(master);
    bgmBus = ac.createGain();
    bgmBus.gain.value = BGM_GAIN;
    bgmBus.connect(master);
  } catch {
    ac = null;
    return null;
  }
  return ac;
}

/* 음소거가 아니고 첫 터치로 잠금이 풀린 뒤에만 컨텍스트를 만든다(iOS Safari) */
function ctx() {
  if (pref.muted || !unlocked) return null;
  const c = makeCtx();
  if (!c) return null;
  if (c.state === 'suspended') c.resume().catch(() => {});
  return c;
}

/* 오디오 파일 원본만 미리 받아 둔다(디코딩은 컨텍스트가 생긴 뒤) */
function fetchRaw(name) {
  if (raws.has(name)) return raws.get(name);
  const p = fetch(audioUrl(name), { cache: 'force-cache' })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
    .then((ab) => ab)
    .catch(() => { failed.add(name); return null; });
  raws.set(name, p);
  return p;
}

function loadFile(name) {
  const c = makeCtx();
  if (!c || failed.has(name)) return Promise.resolve(null);
  if (bufs.has(name)) return Promise.resolve(bufs.get(name));
  if (loads.has(name)) return loads.get(name);
  const p = fetchRaw(name)
    .then((ab) => {
      if (!ab) return null;
      return new Promise((resolve, reject) => {
        const done = (b) => resolve(b);
        const bad = (e) => reject(e);
        let ret;
        try { ret = c.decodeAudioData(ab, done, bad); } catch (e) { bad(e); }
        if (ret && typeof ret.then === 'function') ret.then(done, bad);
      });
    })
    .then((b) => { if (b) bufs.set(name, b); return b || null; })
    .catch(() => { failed.add(name); return null; })
    .finally(() => loads.delete(name));
  loads.set(name, p);
  return p;
}

function preloadSfx() {
  if (pref.muted || !unlocked) return;
  Object.values(FILES).forEach((list) => list.forEach((n) => loadFile(n)));
}

/* 터치 전에는 원본만 조용히 받아 둔다(용량 작은 효과음만) */
function prefetchSfx() {
  if (pref.muted) return;
  Object.values(FILES).forEach((list) => list.forEach((n) => fetchRaw(n)));
}
if (typeof window !== 'undefined') {
  if (document.readyState === 'complete') setTimeout(prefetchSfx, 1200);
  else window.addEventListener('load', () => setTimeout(prefetchSfx, 1200), { once: true });
}

function pick(list) {
  const ready = list.filter((n) => bufs.has(n));
  if (!ready.length) {
    list.forEach((n) => loadFile(n));
    return null;
  }
  return ready[Math.floor(Math.random() * ready.length)];
}

function play(list, { gain = 1, rate = 1, when = 0 } = {}) {
  const c = ctx();
  if (!c) return null;
  const name = pick(Array.isArray(list) ? list : [list]);
  if (!name) return null;
  const src = c.createBufferSource();
  src.buffer = bufs.get(name);
  src.playbackRate.value = rate;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(g);
  g.connect(sfxBus);
  src.start(c.currentTime + when);
  return src;
}

/* ---------------- BGM ---------------- */
function stopBgm(fade = 0.6) {
  const cur = bgm;
  bgm = { scene: null, src: null, gain: null, url: null };
  if (!cur.src || !ac) return;
  try {
    const t = ac.currentTime;
    cur.gain.gain.cancelScheduledValues(t);
    cur.gain.gain.setValueAtTime(Math.max(0.0001, cur.gain.gain.value), t);
    cur.gain.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    cur.src.stop(t + fade + 0.05);
  } catch { /* 이미 정지 */ }
}

function startBgm(next) {
  if (!next) { stopBgm(); return; }
  const c = ctx();
  if (!c) return;
  if (bgm.scene === next && bgm.src) return;
  const url = SCENES[next];
  if (!url) return;
  const prev = bgm;
  bgm = { scene: next, src: null, gain: null, url };
  if (prev.src) {
    try {
      const t = c.currentTime;
      prev.gain.gain.cancelScheduledValues(t);
      prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), t);
      prev.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      prev.src.stop(t + 0.95);
    } catch { /* noop */ }
  }
  loadFile(url).then((buf) => {
    if (!buf || bgm.scene !== next || pref.muted) return;
    const cc = ac;
    if (!cc) return;
    const src = cc.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = cc.createGain();
    g.gain.value = 0.0001;
    src.connect(g);
    g.connect(bgmBus);
    src.start();
    const t = cc.currentTime;
    g.gain.exponentialRampToValueAtTime(1, t + 1.4);
    bgm.src = src;
    bgm.gain = g;
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopBgm(0.4);
  else if (scene && !pref.muted && ac) {
    ac.resume().then(() => startBgm(scene)).catch(() => {});
  }
});

/* ---------------- 공개 API ---------------- */
export const sound = {
  get muted() { return pref.muted; },

  setMuted(next) {
    pref = { muted: next === true };
    try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* 저장 불가 */ }
    if (pref.muted) {
      stopBgm(0.25);
      setTimeout(() => { try { ac?.suspend() } catch { /* noop */ } }, 320);
    } else if (unlocked) {
      const c = makeCtx();
      if (c) { c.resume().catch(() => {}); preloadSfx(); startBgm(scene); }
    } else {
      /* 첫 터치를 음소거 상태에서 이미 썼다면, 다시 켰을 때 다음 터치로 잠금을 푼다 */
      const once = () => sound.unlock();
      ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, once, { once: true }));
    }
    return pref.muted;
  },

  toggle() { return this.setMuted(!pref.muted); },

  /** 첫 사용자 조작에서 오디오 컨텍스트를 깨우고 소리를 미리 받아 둔다 (iOS Safari) */
  unlock() {
    if (pref.muted) return;
    const c = makeCtx();
    if (!c) return;
    unlocked = true;
    if (c.state === 'suspended') c.resume().catch(() => {});
    preloadSfx();
    if (scene) startBgm(scene);
  },

  /** 화면(게임)에 맞는 BGM 을 고른다. null 이면 정지. */
  setScene(slug) {
    if (!slug) { scene = null; stopBgm(); return; }
    scene = GAMESHOW.has(slug) ? 'gameshow' : 'studio';
    if (!pref.muted && ac && ac.state === 'running') startBgm(scene);
  },

  /* ---------------- 효과음 ---------------- */
  click() { play(FILES.click, { gain: 0.5, rate: 0.98 + Math.random() * 0.06 }); },

  /** 칩을 베팅 구역에 올릴 때 */
  chip() { play(FILES.chip, { gain: 0.95, rate: 0.94 + Math.random() * 0.12 }); },

  /** 베팅 취소/초기화 */
  chipBack() { play(FILES.chipBack, { gain: 0.85, rate: 0.96 + Math.random() * 0.06 }); },

  /** 카드 딜 · 플립 */
  card() { play(FILES.card, { gain: 0.9, rate: 0.97 + Math.random() * 0.07 }); },

  /** 휠 · 릴 틱(페그가 플래퍼를 치는 소리) */
  tick() {
    const now = performance.now();
    if (now - lastTick < 34) return;
    lastTick = now;
    play(FILES.tick, { gain: 0.5, rate: 0.9 + Math.random() * 0.22 });
  },

  /** 주사위 흔들기(쉐이커) */
  diceShake() {
    const now = performance.now();
    if (now - lastShake < 700) return;
    lastShake = now;
    play(FILES.diceShake, { gain: 0.85, rate: 0.97 + Math.random() * 0.06 });
  },

  /** 주사위가 테이블에 떨어짐 */
  dice() { play(FILES.dice, { gain: 0.9, rate: 0.98 + Math.random() * 0.04 }); },

  /** 룰렛 볼 회전 — 정지 함수를 돌려준다 */
  roulette() {
    const c = ctx();
    if (!c) return () => {};
    const name = pick(FILES.roulette);
    if (!name) return () => {};
    const src = c.createBufferSource();
    src.buffer = bufs.get(name);
    src.loop = true;
    const g = c.createGain();
    g.gain.value = 0.0001;
    src.connect(g);
    g.connect(sfxBus);
    src.start();
    const t = c.currentTime;
    g.gain.exponentialRampToValueAtTime(0.8, t + 0.25);
    return (fade = 0.5) => {
      try {
        const n = c.currentTime;
        g.gain.cancelScheduledValues(n);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), n);
        g.gain.exponentialRampToValueAtTime(0.0001, n + fade);
        src.stop(n + fade + 0.05);
      } catch { /* noop */ }
    };
  },

  /** 베팅 마감 */
  lock() { play(FILES.lock, { gain: 0.7 }); },

  /** 승리 — net/bet 을 주면 큰 당첨에 동전 쏟아짐을 겹친다 */
  win(net = 0, bet = 0) {
    play(FILES.win, { gain: 1 });
    if (bet > 0 && net >= bet * 9) play(FILES.bigwin, { gain: 0.8, when: 0.35 });
  },

  /** 패배 · 꽝 */
  lose() { play(FILES.lose, { gain: 0.8, rate: 0.98 }); },

  /** 보너스 연출 — 관중 환호 */
  bonus() { play(FILES.bonus, { gain: 0.9 }); },

  /** 보너스 결과 확정 — 동전 떨어짐 */
  reveal() { play(FILES.reveal, { gain: 0.85 }); },
};

export default sound;
