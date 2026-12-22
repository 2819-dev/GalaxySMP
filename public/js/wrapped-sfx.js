// Small, soft sounds for Galaxy Wrapped (a tap, a swoosh, right and wrong answers). Made in the browser like the music; nothing is
// downloaded, and they stay quiet while the sound is off. The audio only starts after a tap.
export class Sfx {
  constructor({ muted = () => false } = {}) { this.ctx = null; this.out = null; this.isMuted = muted; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch { return; }
      this.out = this.ctx.createGain(); this.out.gain.value = 0.5; this.out.connect(this.ctx.destination);
      const n = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, n, n), d = buf.getChannelData(0);
      for (let k = 0; k < n; k++) d[k] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }
  get on() { return Boolean(this.ctx) && !this.isMuted() && this.ctx.state !== "closed"; }
  stop() { try { this.ctx?.close(); } catch { /* already closed */ } this.ctx = null; }
  tone(freq, dur, { vol = 0.2, to = null, at = 0, attack = 0.008 } = {}) {
    if (!this.on) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  }
  tick(k = 0) { this.tone(420 + k * 380, 0.05, { vol: 0.08 }); }
  // a drop of water: the slide changes
  drop(up = true) { this.tone(up ? 300 : 460, 0.16, { vol: 0.14, to: up ? 620 : 260 }); }
  right() { [659, 988].forEach((f, k) => this.tone(f, 0.5, { vol: 0.18, at: k * 0.1 })); }
  wrong() { this.tone(294, 0.3, { vol: 0.18, to: 247 }); this.tone(220, 0.4, { vol: 0.14, at: 0.12 }); }
  reveal() {
    [523, 659, 784, 988].forEach((f, k) => this.tone(f, 0.9, { vol: 0.13, at: k * 0.07 }));
    if (!this.on) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; f.type = "bandpass"; f.Q.value = 0.8; f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(5000, t + 0.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    s.connect(f); f.connect(g); g.connect(this.out); s.start(t); s.stop(t + 0.65);
  }
}
