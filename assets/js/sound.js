/* EVO CASINO · 사운드 (Web Audio API 합성 · 외부 파일 없음)
   - 모든 소리는 오실레이터/노이즈로 즉석 합성한다.
   - 사용자가 한 번 조작하기 전에는 AudioContext 를 만들지 않는다(브라우저 정책).
   - 음소거 상태는 localStorage 에 저장되어 새로고침·페이지 이동 후에도 유지된다. */

const KEY = 'evo.casino.sound.v1';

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
let lastAt = 0;

function ctx() {
  if (pref.muted) return null;
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.5;
      master.connect(ac.destination);
    } catch { return null; }
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

function tone({ freq = 440, type = 'sine', dur = 0.16, gain = 0.09, at = 0, slide = null, curve = 'exp' } = {}) {
  const c = ctx();
  if (!c) return;
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.25));
  if (curve === 'exp') g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  else g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.03);
}

function noise({ dur = 0.18, gain = 0.05, hp = 900, lp = 6200, at = 0, sweep = null } = {}) {
  const c = ctx();
  if (!c) return;
  const t0 = c.currentTime + at;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(hp, t0);
  if (sweep) bp.frequency.exponentialRampToValueAtTime(Math.max(80, sweep), t0 + dur);
  bp.Q.value = 0.9;
  const hpF = c.createBiquadFilter();
  hpF.type = 'highpass';
  hpF.frequency.value = Math.min(hp, lp);
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(bp); bp.connect(hpF); hpF.connect(g); g.connect(master);
  src.start(t0);
}

/* 같은 소리가 프레임마다 겹치지 않도록 최소 간격을 둔다 */
const throttle = (ms) => {
  const now = performance.now();
  if (now - lastAt < ms) return false;
  lastAt = now;
  return true;
};

export const sound = {
  get muted() { return pref.muted; },

  setMuted(next) {
    pref = { muted: next === true };
    try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* 저장 불가 */ }
    if (pref.muted) { try { ac?.suspend(); } catch { /* noop */ } }
    else { try { ac?.resume(); } catch { /* noop */ } }
    return pref.muted;
  },

  toggle() { return this.setMuted(!pref.muted); },

  /** 첫 사용자 조작에서 오디오 컨텍스트를 깨운다 */
  unlock() { if (!pref.muted) ctx(); },

  click() { tone({ freq: 520, type: 'triangle', dur: 0.05, gain: 0.05 }); },

  /** 칩을 베팅 구역에 올릴 때 */
  chip() {
    noise({ dur: 0.07, gain: 0.05, hp: 2600, lp: 9000 });
    tone({ freq: 1180, type: 'triangle', dur: 0.06, gain: 0.045 });
    tone({ freq: 1640, type: 'sine', dur: 0.05, gain: 0.03, at: 0.03 });
  },

  /** 베팅 취소/초기화 */
  chipBack() { tone({ freq: 420, type: 'triangle', dur: 0.08, gain: 0.045, slide: 280 }); },

  /** 카드 딜 · 플립 */
  card() {
    noise({ dur: 0.16, gain: 0.045, hp: 1600, lp: 7000, sweep: 900 });
    tone({ freq: 240, type: 'sine', dur: 0.08, gain: 0.025 });
  },

  /** 휠 · 릴 틱 */
  tick() {
    if (!throttle(45)) return;
    noise({ dur: 0.035, gain: 0.028, hp: 3200, lp: 9000 });
  },

  /** 베팅 마감 */
  lock() {
    tone({ freq: 660, type: 'square', dur: 0.09, gain: 0.035 });
    tone({ freq: 520, type: 'square', dur: 0.12, gain: 0.035, at: 0.1 });
  },

  /** 승리 */
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      tone({ freq: f, type: 'triangle', dur: 0.3, gain: 0.06, at: i * 0.075 });
    });
    noise({ dur: 0.4, gain: 0.02, hp: 5200, lp: 12000, at: 0.05 });
  },

  /** 패배 · 꽝 */
  lose() {
    tone({ freq: 220, type: 'sine', dur: 0.3, gain: 0.05, slide: 120 });
    tone({ freq: 150, type: 'triangle', dur: 0.22, gain: 0.035, at: 0.04 });
  },

  /** 보너스 연출 */
  bonus() {
    [784, 988, 1175, 1568].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 0.34, gain: 0.05, at: i * 0.08 }));
    noise({ dur: 0.7, gain: 0.02, hp: 6000, lp: 14000 });
  },

  /** 보너스 결과 확정 */
  reveal() {
    tone({ freq: 392, type: 'sawtooth', dur: 0.1, gain: 0.03, slide: 784 });
    tone({ freq: 1046, type: 'sine', dur: 0.5, gain: 0.05, at: 0.1 });
  },
};

export default sound;
