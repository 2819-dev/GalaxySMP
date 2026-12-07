// Little game sounds for Galaxy Wrapped (mining, XP pings, a creaky chest, a creeper...). They are made right in the browser
// like the music, nothing is downloaded, and they stay quiet while the music is muted. The audio is only started by a tap.
export class Sfx {
  constructor({ muted = () => false } = {}) {
    this.ctx = null; this.out = null; this.noiseBuf = null; this.isMuted = muted; this.level = 0;
  }
  // call this from a tap or key press (the browser only allows sound after one)
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try { this.ctx = new AC(); } catch { return false; }
      this.out = this.ctx.createGain(); this.out.gain.value = 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      this.out.connect(comp); comp.connect(this.ctx.destination);
      const n = Math.floor(this.ctx.sampleRate * 1.2), buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let k = 0; k < n; k++) d[k] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return true;
  }
  get on() { return Boolean(this.ctx) && !this.isMuted() && this.ctx.state !== "closed"; }
  stop() { try { this.ctx?.close(); } catch { /* already closed */ } this.ctx = null; }

  // one note: frequency (optionally gliding to another), length, wave, loudness, start delay
  tone(freq, dur, { type = "square", vol = 0.2, to = null, at = 0, attack = 0.005 } = {}) {
    if (!this.on) return;
    const c = this.ctx, t0 = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.out); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  // a burst of noise through a filter (stone crunching, an explosion...)
  noise(dur, { vol = 0.3, type = "lowpass", from = 1200, to = null, q = 1, at = 0 } = {}) {
    if (!this.on) return;
    const c = this.ctx, t0 = c.currentTime + at, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t0);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.out); src.start(t0, Math.random() * 0.4); src.stop(t0 + dur + 0.05);
  }

  click() { this.tone(720, 0.05, { vol: 0.09, to: 420 }); }
  // hitting a block: it gets a little higher every hit
  pick(stage = 0) {
    this.noise(0.09, { vol: 0.34, type: "bandpass", from: 700 + stage * 120, q: 0.9 });
    this.tone(150 + stage * 12, 0.08, { type: "triangle", vol: 0.3, to: 90 });
  }
  breakBlock() {
    this.noise(0.34, { vol: 0.5, type: "bandpass", from: 1600, to: 260, q: 0.7 });
    this.tone(110, 0.22, { type: "triangle", vol: 0.45, to: 50 });
    this.noise(0.18, { vol: 0.25, type: "highpass", from: 2400, at: 0.04 });
  }
  // the green orbs: every one you collect pings a little higher
  xp(n = 0) {
    const f = 760 * 2 ** (((n * 2) % 12) / 12);
    this.tone(f, 0.11, { type: "triangle", vol: 0.26 });
    this.tone(f * 1.5, 0.14, { type: "triangle", vol: 0.18, at: 0.05 });
  }
  levelUp() { [523, 659, 784, 1047, 1319].forEach((f, k) => this.tone(f, 0.22, { type: "triangle", vol: 0.26, at: k * 0.07 })); }
  // the little "ta-da" when an advancement pops up
  toast() { [659, 784, 988].forEach((f, k) => this.tone(f, 0.28, { type: "triangle", vol: 0.14, at: k * 0.09 })); }
  chest() {
    this.tone(170, 0.45, { type: "sawtooth", vol: 0.12, to: 95 });
    this.tone(95, 0.35, { type: "sawtooth", vol: 0.1, to: 230, at: 0.3 });
    this.noise(0.12, { vol: 0.2, from: 900, at: 0.62 });
    [880, 1175, 1568].forEach((f, k) => this.tone(f, 0.25, { type: "triangle", vol: 0.14, at: 0.7 + k * 0.08 }));
  }
  hiss() { this.noise(0.9, { vol: 0.32, type: "highpass", from: 2800, q: 0.5 }); }
  boom() {
    this.noise(0.9, { vol: 0.75, from: 900, to: 90, q: 0.6 });
    this.tone(70, 0.6, { type: "sine", vol: 0.7, to: 32 });
    this.noise(0.4, { vol: 0.3, type: "highpass", from: 1800, at: 0.05 });
  }
  wrong() { this.tone(150, 0.16, { type: "sawtooth", vol: 0.18 }); this.tone(112, 0.22, { type: "sawtooth", vol: 0.18, at: 0.17 }); }
  right() { [659, 880, 1319].forEach((f, k) => this.tone(f, 0.2, { type: "triangle", vol: 0.22, at: k * 0.07 })); }
  craft() {
    [0, 0.13, 0.26].forEach((at, k) => { this.tone(300 + k * 60, 0.06, { vol: 0.12, at }); this.noise(0.05, { vol: 0.18, type: "bandpass", from: 2400, at }); });
    [784, 988, 1175, 1568].forEach((f, k) => this.tone(f, 0.3, { type: "triangle", vol: 0.2, at: 0.45 + k * 0.07 }));
  }
  place() { this.noise(0.07, { vol: 0.25, type: "bandpass", from: 520, q: 1.2 }); this.tone(190, 0.06, { type: "triangle", vol: 0.2, to: 120 }); }
  pop() { this.tone(520, 0.07, { type: "triangle", vol: 0.2, to: 1040 }); }
  rewind() { this.tone(900, 0.9, { type: "sawtooth", vol: 0.07, to: 120 }); this.noise(0.9, { vol: 0.12, type: "bandpass", from: 3000, to: 400, q: 2 }); }
}
