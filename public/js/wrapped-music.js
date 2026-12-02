// The Galaxy Wrapped soundtrack: an upbeat dance track made right in the browser with the Web Audio API
// (nothing is downloaded). 126 BPM, C - G - Am - F, a four-on-the-floor kick with a pumping pad and bass,
// claps, off-beat hats, a catchy lead and risers into every drop. It plays a 28-bar loop:
//   bars 0-1 intro, 2-3 build, 4-11 drop, 12-15 breakdown, 16-17 build, 18-25 big drop, 26-27 wind-down.
// Music.attach(ctx) + scheduleUntil(seconds) also work with an OfflineAudioContext, which is how it's tested.

const BPM = 126;
const BARS = 28;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// One chord per bar: C, G, Am, F
const PAD = [[60, 64, 67], [59, 62, 67], [60, 64, 69], [60, 65, 69]];
const ARP = [[72, 76, 79, 84], [71, 74, 79, 83], [72, 76, 81, 84], [72, 77, 81, 84]];
const ROOT = [36, 43, 45, 41];
const ARP_STEPS = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 2, 1];
// The hook, one bar per chord: [step, note, length in steps]
const HOOK = [
  [[0, 76, 2], [3, 79, 1], [4, 81, 2], [7, 79, 1], [8, 76, 2], [11, 72, 1], [12, 74, 4]],
  [[0, 74, 2], [3, 79, 1], [4, 83, 2], [7, 81, 1], [8, 79, 2], [11, 74, 1], [12, 71, 4]],
  [[0, 72, 2], [3, 76, 1], [4, 81, 2], [7, 79, 1], [8, 76, 2], [11, 72, 1], [12, 69, 4]],
  [[0, 77, 2], [3, 81, 1], [4, 84, 2], [7, 81, 1], [8, 77, 2], [11, 76, 1], [12, 72, 4]],
];

// What plays in which bar
export function section(bar) {
  if (bar < 2) return { pad: 1.4, arp: 1.1, hat: 0.7 };
  if (bar < 4) return { pad: 1, arp: 0.7, kick: 1, hat: 1, bass: 1, riser: bar === 2, roll: bar === 3 };
  if (bar < 12) return { pad: 0.8, arp: 0.4, kick: 1, clap: 1, hat: 1, open: 1, bass: 1, hook: 1, crash: bar === 4 };
  if (bar < 16) return { pad: 1.4, arp: 1, hook: 0.5, soft: true, hat: bar >= 14 ? 0.6 : 0.25 };
  if (bar < 18) return { pad: 1, arp: 0.8, kick: 1, hat: 1, bass: 1, riser: bar === 16, roll: bar === 17 };
  if (bar < 26) return { pad: 0.8, arp: 0.45, kick: 1, clap: 1, hat: 1, open: 1, bass: 1, hook: 1, big: true, crash: bar === 18 };
  return { pad: 0.8, arp: 0.5, kick: 1, hat: 1, bass: bar === 26 ? 1 : 0.6 };
}

export class Music {
  constructor({ muted = () => false } = {}) {
    this.ctx = null; this.timer = null; this.step = 0; this.onBeat = null; this.onDrop = null; this.isMuted = muted; this.live = false;
  }

  // builds the sound graph on any audio context
  attach(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.14;
    const limiter = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * 1.6) / Math.tanh(1.6);
    limiter.curve = curve; limiter.oversample = "2x";
    this.master.connect(comp).connect(limiter).connect(ctx.destination);
    this.drums = ctx.createGain(); this.drums.connect(this.master);
    this.pump = ctx.createGain(); this.pump.connect(this.master);          // pads, bass and lead duck on every kick
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = (60 / BPM) * 0.75;                         // a dotted eighth
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const wet = ctx.createGain(); wet.gain.value = 0.26;
    this.delay.connect(fb).connect(this.delay);
    this.delay.connect(wet).connect(this.master);
    // noise for hats, claps and risers
    this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 2), ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.step = 0;
    this.next = ctx.currentTime + 0.1;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.attach(new AC());
    this.live = true;
    this.setMuted(this.isMuted());
    this.timer = setInterval(() => this.scheduleUntil(this.ctx.currentTime + 0.3), 40);
  }
  setMuted(m) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(m ? 0 : 0.8, t, m ? 0.08 : 0.5);
  }
  stop() {
    if (!this.ctx) return;
    clearInterval(this.timer);
    const ctx = this.ctx;
    this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    setTimeout(() => ctx.close(), 1500);
    this.ctx = null;
  }

  // ----- instruments -----
  tone(freq, at, len, { type = "sawtooth", vol = 0.1, cutoff = 2800, echo = false, detune = 0, bus = this.pump, attack = 0.008 } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    f.type = "lowpass"; f.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(attack, len / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(f).connect(g).connect(bus);
    if (echo) g.connect(this.delay);
    o.start(at); o.stop(at + len + 0.05);
  }
  pad(notes, at, len, vol) {
    const ctx = this.ctx;
    for (const n of notes) for (const det of [-7, 7]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = "sawtooth"; o.frequency.value = hz(n); o.detune.value = det;
      f.type = "lowpass"; f.frequency.setValueAtTime(700, at); f.frequency.linearRampToValueAtTime(2200, at + len * 0.6); f.frequency.linearRampToValueAtTime(900, at + len);
      g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.05 * vol, at + 0.12); g.gain.linearRampToValueAtTime(0.0001, at + len + 0.2);
      o.connect(f).connect(g).connect(this.pump);
      o.start(at); o.stop(at + len + 0.3);
    }
  }
  bass(note, at, len) {
    const ctx = this.ctx, freq = hz(note);
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.value = freq;
    o2.type = "triangle"; o2.frequency.value = freq * 2;                      // so small phone speakers can hear it too
    f.type = "lowpass"; f.Q.value = 3;
    f.frequency.setValueAtTime(220, at); f.frequency.exponentialRampToValueAtTime(1500, at + 0.025); f.frequency.exponentialRampToValueAtTime(300, at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.3, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(f); o2.connect(f); f.connect(g).connect(this.pump);
    o.start(at); o2.start(at); o.stop(at + len + 0.05); o2.stop(at + len + 0.05);
  }
  kick(at, vol = 0.95) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(160, at); o.frequency.exponentialRampToValueAtTime(46, at + 0.12);
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.36);
    o.connect(g).connect(this.drums); o.start(at); o.stop(at + 0.4);
    this.burst(at, 0.012, { vol: 0.18, type: "highpass", freq: 2500 });      // the click
    // the pad, bass and lead duck for a moment: the "pumping" feel
    const p = this.pump.gain;
    p.cancelScheduledValues(at); p.setValueAtTime(0.3, at); p.linearRampToValueAtTime(1, at + 0.2);
  }
  // a short burst of filtered noise
  burst(at, len, { vol = 0.1, type = "highpass", freq = 7000, q = 0.7, bus = this.drums, offset = 0 } = {}) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f).connect(g).connect(bus); s.start(at, offset); s.stop(at + len + 0.02);
  }
  clap(at, vol = 0.7) {
    for (const d of [0, 0.011, 0.024]) this.burst(at + d, 0.05, { vol: vol * 0.7, type: "bandpass", freq: 1700, q: 0.9, offset: d * 3 });
    this.burst(at + 0.03, 0.2, { vol: vol * 0.55, type: "bandpass", freq: 1500, q: 0.7 });
  }
  hat(at, vol = 0.07, open = false) { this.burst(at, open ? 0.2 : 0.045, { vol, type: "highpass", freq: open ? 6500 : 8500 }); }
  snare(at, vol) {
    this.burst(at, 0.13, { vol, type: "bandpass", freq: 2200, q: 0.6 });
    this.tone(190, at, 0.1, { type: "triangle", vol: vol * 0.7, cutoff: 1200, bus: this.drums });
  }
  crash(at) { this.burst(at, 1.4, { vol: 0.22, type: "highpass", freq: 5200 }); this.kick(at, 1); this.tone(hz(36), at, 0.9, { type: "sine", vol: 0.5, cutoff: 300 }); }
  riser(at, len) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; s.loop = true;
    f.type = "bandpass"; f.Q.value = 1.4;
    f.frequency.setValueAtTime(400, at); f.frequency.exponentialRampToValueAtTime(9000, at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.32, at + len); g.gain.linearRampToValueAtTime(0.0001, at + len + 0.05);
    s.connect(f).connect(g).connect(this.master); s.start(at); s.stop(at + len + 0.1);
    // a rising whistle under the noise
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = "sawtooth"; o.frequency.setValueAtTime(220, at); o.frequency.exponentialRampToValueAtTime(1760, at + len);
    og.gain.setValueAtTime(0.0001, at); og.gain.exponentialRampToValueAtTime(0.05, at + len); og.gain.linearRampToValueAtTime(0.0001, at + len + 0.05);
    o.connect(og).connect(this.master); o.start(at); o.stop(at + len + 0.1);
  }

  // ----- the sequencer: one sixteenth note at a time -----
  scheduleUntil(until) {
    const ctx = this.ctx;
    if (!ctx) return;
    const sixteenth = 60 / BPM / 4, bar16 = sixteenth * 16;
    while (this.next < until) {
      const s = this.step, bar = Math.floor(s / 16) % BARS, inBar = s % 16, t = this.next;
      const sec = section(bar), ch = bar % 4;
      // the screen pulses with the beat (only while it can be heard)
      if (inBar % 4 === 0 && this.onBeat) {
        const strength = sec.kick ? (inBar === 0 ? 1 : 0.75) : 0.35;
        setTimeout(() => { if (this.ctx && !this.isMuted()) this.onBeat(strength); }, Math.max(0, (t - ctx.currentTime) * 1000));
      }
      if (inBar === 0) {
        if (sec.pad) this.pad(PAD[ch], t, bar16, sec.pad);
        if (sec.crash) {
          this.crash(t);
          if (this.onDrop) setTimeout(() => { if (this.ctx && !this.isMuted()) this.onDrop(); }, Math.max(0, (t - ctx.currentTime) * 1000));
        }
        if (sec.riser) this.riser(t, bar16 * 2);
      }
      if (sec.kick && inBar % 4 === 0 && !(sec.crash && inBar === 0)) this.kick(t);
      if (sec.clap && (inBar === 4 || inBar === 12)) this.clap(t);
      if (sec.roll && inBar >= 8) this.snare(t, 0.08 + (inBar - 8) * 0.03);
      if (sec.hat) {
        if (sec.open && inBar % 4 === 2) this.hat(t, 0.12 * sec.hat, true);
        else if (inBar % 2 === 1) this.hat(t, 0.08 * sec.hat);
        else if (inBar % 4 === 2 && !sec.open) this.hat(t, 0.1 * sec.hat);
      }
      if (sec.bass && inBar % 4 === 2) this.bass(ROOT[ch] + (inBar === 14 && bar % 2 ? 12 : 0), t, sixteenth * 3.2);
      // the arpeggio keeps everything moving
      if (sec.arp && !(sec.hook && inBar % 2)) this.tone(hz(ARP[ch][ARP_STEPS[inBar]]), t, sixteenth * 1.7, { type: "square", vol: 0.075 * sec.arp, cutoff: 3600, echo: true });
      // the hook
      if (sec.hook) for (const [st, note, len] of HOOK[ch]) if (st === inBar) {
        const v = sec.soft ? 0.1 : 0.15, l = sixteenth * len * 0.95;
        this.tone(hz(note), t, l, { type: sec.soft ? "triangle" : "sawtooth", vol: v, cutoff: 4200, detune: -9, echo: true, attack: 0.012 });
        this.tone(hz(note), t, l, { type: sec.soft ? "sine" : "square", vol: v * 0.7, cutoff: 3600, detune: 9, echo: true, attack: 0.012 });
        if (sec.big) this.tone(hz(note + 12), t, l, { type: "triangle", vol: v * 0.6, cutoff: 5000, echo: true });
      }
      this.next += sixteenth;
      this.step++;
    }
  }
}
