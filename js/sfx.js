// Sound effects made with Web Audio (no files). Browsers only allow sound
// after the first tap, so unlock() runs on the first click.
let ctx = null, master = null;
let muted = false;
try { muted = localStorage.getItem('tw-muted') === '1'; } catch { /* private mode */ }

export function unlock() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}
export function isMuted() { return muted; }
export function setMuted(m) { muted = m; try { localStorage.setItem('tw-muted', m ? '1' : '0'); } catch { /* ignore */ } }

function env(g, t0, vol, attack, dur) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
}
function tone({ f = 440, f2 = null, type = 'sine', t = 0, dur = 0.2, vol = 0.25, attack = 0.008, lp = null, vib = 0 }) {
  const t0 = ctx.currentTime + t;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  if (vib) {
    const l = ctx.createOscillator(); const lg = ctx.createGain();
    l.frequency.value = 6; lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency); l.start(t0); l.stop(t0 + dur + 0.05);
  }
  let node = o;
  if (lp) { const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; o.connect(fl); node = fl; }
  node.connect(g); g.connect(master);
  env(g, t0, vol, attack, dur);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
let noiseBuf = null;
function noise({ t = 0, dur = 0.3, vol = 0.25, f = 1000, f2 = null, q = 1, type = 'bandpass', attack = 0.01 }) {
  const t0 = ctx.currentTime + t;
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t0);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  const g = ctx.createGain();
  s.connect(fl); fl.connect(g); g.connect(master);
  env(g, t0, vol, attack, dur);
  s.start(t0); s.stop(t0 + dur + 0.05);
}
const notes = (list, step, opts) => list.forEach((f, i) => tone({ f, t: i * step, ...opts }));

const SOUNDS = {
  tap: () => tone({ f: 740, dur: 0.07, type: 'triangle', vol: 0.12 }),
  bonk: () => { tone({ f: 200, f2: 120, dur: 0.16, type: 'square', vol: 0.08, lp: 900 }); },
  pickup: () => tone({ f: 500, f2: 900, dur: 0.1, vol: 0.12, type: 'triangle' }),
  draw: () => { noise({ dur: 0.25, f: 700, f2: 3500, vol: 0.22, q: 0.8 }); tone({ f: 880, t: 0.12, dur: 0.12, vol: 0.06, type: 'triangle' }); },
  land: () => { tone({ f: 150, f2: 55, dur: 0.3, vol: 0.45 }); noise({ dur: 0.12, f: 400, vol: 0.12, type: 'lowpass' }); tone({ f: 523, t: 0.08, dur: 0.4, vol: 0.07, type: 'triangle' }); },
  cast: () => notes([523, 659, 784, 1047, 1319], 0.055, { dur: 0.28, type: 'triangle', vol: 0.12 }),
  enter: () => { tone({ f: 260, f2: 820, dur: 0.12, vol: 0.22 }); notes([523, 659, 784], 0.0, { t: 0.1, dur: 0.45, vol: 0.06, type: 'triangle' }); },
  attack: () => { tone({ f: 196, dur: 0.22, type: 'sawtooth', vol: 0.12, lp: 1400 }); tone({ f: 294, t: 0.18, dur: 0.42, type: 'sawtooth', vol: 0.13, lp: 1600 }); noise({ dur: 0.15, f: 120, type: 'lowpass', vol: 0.3 }); },
  block: () => { [523, 787, 1243, 1652].forEach((f) => tone({ f, dur: 0.45, vol: 0.06, type: 'square', lp: 4000 })); noise({ dur: 0.08, f: 5000, type: 'highpass', vol: 0.15 }); },
  hit: () => { noise({ dur: 0.35, f: 900, f2: 80, type: 'lowpass', vol: 0.5 }); tone({ f: 140, f2: 40, dur: 0.35, vol: 0.4 }); },
  zap: () => { noise({ dur: 0.3, f: 3000, f2: 300, q: 2, vol: 0.25 }); tone({ f: 1200, f2: 150, dur: 0.3, type: 'sawtooth', vol: 0.07, lp: 3000 }); },
  heal: () => notes([784, 988, 1175, 1568], 0.07, { dur: 0.4, vol: 0.09 }),
  die: () => { noise({ dur: 0.45, f: 2000, f2: 150, vol: 0.25 }); tone({ f: 500, f2: 90, dur: 0.45, type: 'triangle', vol: 0.12 }); },
  bounce: () => { tone({ f: 300, f2: 1400, dur: 0.28, vol: 0.14, type: 'triangle' }); noise({ dur: 0.25, f: 800, f2: 4000, vol: 0.1 }); },
  freeze: () => { notes([1568, 2093, 2637, 3136], 0.05, { dur: 0.5, vol: 0.05, vib: 20 }); noise({ dur: 0.5, f: 6000, type: 'highpass', vol: 0.06 }); },
  turnYou: () => { tone({ f: 1047, dur: 0.6, vol: 0.12 }); tone({ f: 1568, dur: 0.6, vol: 0.05 }); tone({ f: 1319, t: 0.16, dur: 0.8, vol: 0.12 }); tone({ f: 1976, t: 0.16, dur: 0.8, vol: 0.04 }); },
  turnCpu: () => { tone({ f: 392, dur: 0.7, vol: 0.13, type: 'triangle' }); tone({ f: 330, t: 0.2, dur: 0.8, vol: 0.12, type: 'triangle' }); },
  phase: () => tone({ f: 1320, dur: 0.08, vol: 0.06 }),
  night: () => notes([784, 659], 0.22, { dur: 0.5, vol: 0.07 }),
  win: () => { notes([523, 659, 784], 0.13, { dur: 0.3, vol: 0.13, type: 'triangle' }); tone({ f: 1047, t: 0.42, dur: 1.0, vol: 0.15, type: 'triangle' }); tone({ f: 1319, t: 0.42, dur: 1.0, vol: 0.07 }); },
  lose: () => notes([392, 370, 349, 294], 0.3, { dur: 0.42, vol: 0.12, type: 'sawtooth', lp: 900, vib: 6 }),
};

export function play(name) {
  if (muted || !ctx || !SOUNDS[name]) return;
  try { SOUNDS[name](); } catch { /* ignore audio errors */ }
}
