// Every sound is synthesised live, so there are no audio files and nothing to licence.
let ctx, master, sfx, music, noiseBuf, timer, stepN = 0, nextT = 0, vol = { master: 0.8, sfx: 0.9, music: 0.45 };
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ctx = new AC(); } catch { return; }
    master = ctx.createGain(); sfx = ctx.createGain(); music = ctx.createGain();
    const lim = ctx.createDynamicsCompressor(); sfx.connect(master); music.connect(master); master.connect(lim); lim.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    setVolumes(vol); nextT = ctx.currentTime + 0.1; timer = setInterval(seq, 40);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}
export function setVolumes(v) { vol = { ...vol, ...v }; if (!ctx) return; master.gain.value = vol.master; sfx.gain.value = vol.sfx; music.gain.value = vol.music * 0.5; }
function env(g, t, a, d, v) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(f0, f1, dur, v, type = 'square', at = 0, out = sfx) { const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); env(g, t, 0.003, dur, v); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05); }
function noise(dur, v, f0, f1, at = 0, type = 'lowpass', out = sfx) { const t = ctx.currentTime + at, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; s.loop = true; b.type = type; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur); env(g, t, 0.002, dur, v); s.connect(b); b.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); }
const FX = {
  shot(v) { noise(0.32, 0.9 * v, 5200, 220); noise(0.07, 0.6 * v, 9000, 3000, 0, 'highpass'); tone(170, 38, 0.24, 0.9 * v, 'triangle'); },
  pump(v) { noise(0.05, 0.4 * v, 2600, 1400, 0.3, 'bandpass'); tone(300, 180, 0.05, 0.12 * v, 'square', 0.3); noise(0.06, 0.5 * v, 3400, 1800, 0.46, 'bandpass'); tone(210, 330, 0.05, 0.14 * v, 'square', 0.46); },
  swing(v) { noise(0.14, 0.25 * v, 900, 2600, 0, 'bandpass'); },
  chop(v) { noise(0.09, 0.7 * v, 1900, 500); tone(260, 110, 0.1, 0.5 * v, 'triangle'); },
  clink(v) { noise(0.06, 0.45 * v, 5200, 1800, 0, 'bandpass'); tone(980, 620, 0.09, 0.22 * v, 'triangle'); tone(1470, 1200, 0.05, 0.1 * v); },
  break(v) { noise(0.3, 0.8 * v, 2600, 260); for (let i = 0; i < 4; i++) tone(300 - i * 45, 90, 0.08, 0.3 * v, 'triangle', i * 0.045); },
  build(v) { tone(140, 250, 0.06, 0.4 * v, 'triangle'); noise(0.06, 0.4 * v, 1500, 700); tone(420, 520, 0.05, 0.12 * v, 'square', 0.05); },
  tick(v) { tone(760, 900, 0.035, 0.14 * v); }, edit(v) { tone(520, 1040, 0.08, 0.18 * v); noise(0.08, 0.3 * v, 1800, 700); }, bad(v) { tone(170, 120, 0.1, 0.2 * v); },
  switch(v) { noise(0.04, 0.22 * v, 3000, 2000, 0, 'bandpass'); }, mark(v) { tone(1300, 1700, 0.05, 0.2 * v); }, hurt(v) { tone(240, 80, 0.16, 0.45 * v, 'sawtooth'); },
  elim(v) { [660, 880, 1320, 1760].forEach((f, i) => tone(f, f * 0.98, 0.12, 0.2 * v, 'square', i * 0.06)); noise(0.5, 0.4 * v, 6000, 400); },
  beep(v) { tone(440, 440, 0.12, 0.25 * v); }, go(v) { tone(880, 880, 0.35, 0.28 * v); }, ui(v) { tone(600, 720, 0.04, 0.12 * v); },
  shell(v) { noise(0.04, 0.4 * v, 2800, 1500, 0, 'bandpass'); tone(420, 620, 0.05, 0.16 * v); },
  throw(v) { noise(0.16, 0.3 * v, 700, 2200, 0, 'bandpass'); tone(300, 520, 0.12, 0.1 * v); }, fuse(v) { tone(1250, 1250, 0.03, 0.12 * v); },
  boom(v) { noise(0.6, 1 * v, 2600, 70); tone(130, 28, 0.5, 1 * v, 'triangle'); noise(0.12, 0.5 * v, 7000, 1500, 0, 'highpass'); },
  zap(v) { tone(140, 420, 0.12, 0.2 * v, 'sawtooth'); noise(0.1, 0.25 * v, 3000, 900, 0, 'bandpass'); },
  storm(v) { tone(90, 220, 0.9, 0.3 * v, 'sawtooth'); tone(330, 440, 0.25, 0.16 * v, 'square'); tone(330, 440, 0.25, 0.16 * v, 'square', 0.35); },
  win(v) { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 0.22 * v, 'square', i * 0.11)); }, lose(v) { [392, 349, 311, 262].forEach((f, i) => tone(f, f * 0.97, 0.24, 0.2 * v, 'square', i * 0.17)); },
  step(v) { noise(0.03, 0.09 * v, 700, 300); },
};
export function play(n, v = 1) { if (ctx && ctx.state === 'running' && v > 0.02) FX[n]?.(v); }
// Original chip tune: 4 bars, A minor, 132 bpm.
const N = n => 440 * 2 ** ((n - 69) / 12), S16 = 60 / 132 / 4;
const BASS = [45, 45, 57, 45, 41, 41, 53, 41, 48, 48, 60, 48, 43, 43, 55, 50];
const LEAD = [69, 0, 72, 76, 0, 74, 72, 0, 69, 0, 0, 67, 69, 0, 0, 0, 65, 0, 69, 72, 0, 74, 72, 0, 69, 0, 72, 0, 77, 0, 76, 0, 72, 0, 76, 79, 0, 76, 79, 0, 81, 0, 79, 0, 76, 0, 74, 0, 74, 0, 71, 74, 0, 79, 74, 0, 71, 0, 74, 0, 76, 0, 0, 0];
function seq() {
  if (ctx.state !== 'running') return;
  if (nextT < ctx.currentTime - 0.5) nextT = ctx.currentTime;
  while (nextT < ctx.currentTime + 0.15) {
    const i = stepN % 128, at = nextT - ctx.currentTime, l = LEAD[i % 64];
    if (vol.music > 0) {
      if (i % 2 === 0) tone(N(BASS[(i % 64) >> 2]), N(BASS[(i % 64) >> 2]), 0.13, 0.32, 'triangle', at, music);
      if (l) tone(N(l), N(l), 0.12, 0.1, 'square', at, music);
      if (i >= 64 && l && i % 4 === 0) tone(N(l - 12), N(l - 12), 0.2, 0.06, 'square', at, music);
      if (i % 8 === 0) tone(130, 40, 0.1, 0.5, 'triangle', at, music);
      if (i % 8 === 4) noise(0.09, 0.2, 5000, 1500, at, 'highpass', music);
      if (i % 2 === 0) noise(0.02, 0.07, 9000, 8000, at, 'highpass', music);
    }
    nextT += S16; stepN++;
  }
}
