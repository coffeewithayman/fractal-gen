// Offline synth for the soundtrack. Voices follow Strudel's defaults (linear
// ADSR, oscillators at 0.3, 12 dB low-pass) so the export sounds related.
import { scoreEvents } from './music.js';

export const SAMPLE_RATE = 48000;
const SR = SAMPLE_RATE, BLOCK = 2048, TAU = Math.PI * 2;
const TAIL = 0; // the video ends with the score; endings are faded instead

function drumKit() {
  let seed = 12345;
  const noise = () => { seed = (Math.imul(seed, 1103515245) + 12345) | 0; return seed / 2147483648; };
  const make = (sec, fn) => { const b = new Float32Array(Math.floor(sec * SR)); for (let i = 0; i < b.length; i++) b[i] = fn(i / SR); return b; };
  let ph = 0;
  const bd = make(0.42, (t) => {
    ph += (TAU * (48 + 190 * Math.exp(-t * 42))) / SR;
    return Math.tanh(1.7 * Math.sin(ph) * Math.exp(-t * 8.5)) * 0.9 + noise() * 0.25 * Math.exp(-t * 320);
  });
  let hp = 0, prev = 0;
  const sd = make(0.26, (t) => {
    const n = noise(); hp = 0.72 * (hp + n - prev); prev = n;
    return (Math.sin(TAU * 186 * t) * Math.exp(-t * 26) * 0.55 + hp * Math.exp(-t * 17) * 0.75) * Math.min(1, t * 2000);
  });
  let h1 = 0, p1 = 0, h2 = 0, p2 = 0;
  const hh = make(0.075, (t) => {
    const n = noise(); h1 = 0.35 * (h1 + n - p1); p1 = n; h2 = 0.35 * (h2 + h1 - p2); p2 = h1;
    return h2 * 3.2 * Math.exp(-t * 62) * Math.min(1, t * 4000);
  });
  return { bd, sd, hh };
}

const blep = (t, dt) => {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
};

class Voice {
  constructor(ev, midi, start) {
    const f = 440 * 2 ** ((midi - 69) / 12), { fx } = ev;
    this.start = start; this.pos = 0; this.kind = ev.sound; this.fx = fx;
    const wide = ev.sound === 'supersaw';
    this.spread = wide ? [-0.11, -0.05, 0, 0.055, 0.115] : [0];
    this.dt = this.spread.map((s) => (f * 2 ** (s / 12)) / SR);
    this.ph = this.spread.map((_, i) => (wide ? (i * 0.377 + midi * 0.13) % 1 : 0));
    this.width = this.spread.map((_, i) => (wide ? 0.5 + (i - 2) * 0.17 : 0.5));
    this.level = 0.3 * ev.gain / Math.sqrt(this.spread.length);
    this.mod = 0;
    this.a = Math.max(0.001, fx.attack) * SR; this.d = Math.max(0.001, fx.decay) * SR;
    this.s = fx.sustain; this.r = Math.max(0.01, fx.release) * SR;
    this.hold = ev.dur * SR; this.end = Math.ceil(this.hold + this.r);
    this.offLevel = this.envelope(this.hold - 1);
    this.lpf = Math.min(ev.lpf ?? 18000, 18000); this.z = [0, 0, 0, 0];
    const p = ev.pan * Math.PI / 2;
    this.pl = Math.cos(p) * Math.SQRT2; this.pr = Math.sin(p) * Math.SQRT2;
  }
  envelope(i) {
    if (i < this.a) return i / this.a;
    if (i < this.a + this.d) return 1 - ((1 - this.s) * (i - this.a)) / this.d;
    return this.s;
  }
  /** Add this voice into L/R for the block starting at sample `t0`. Returns false when done. */
  render(L, R, t0, n) {
    const { fx, kind, z, ph, dt, width } = this;
    let i = Math.max(0, this.start - t0);
    let b0 = 0, b1 = 0, a1 = 0, a2 = 0;
    for (let c = 0; i < n; i++, c++) {
      const p = this.pos;
      if (p >= this.end) return false;
      if (c % 32 === 0) {
        const sweep = fx.lpenv ? 2 ** (fx.lpenv * Math.exp((-p / SR / fx.lpdecay) * 3)) : 1;
        const w = (TAU * Math.min(19000, Math.max(30, this.lpf * sweep))) / SR;
        const cs = Math.cos(w), al = Math.sin(w) / (2 * 0.9), a0 = 1 + al;
        b1 = (1 - cs) / a0; b0 = b1 / 2; a1 = (-2 * cs) / a0; a2 = (1 - al) / a0;
      }
      let l = 0, r = 0;
      for (let k = 0; k < ph.length; k++) {
        const t = ph[k], step = dt[k];
        let v;
        if (kind === 'sine') {
          if (fx.fm) { this.mod += step * fx.fmh; if (this.mod >= 1) this.mod -= 1; }
          v = Math.sin(TAU * t);
          ph[k] = t + step * (fx.fm ? 1 + fx.fm * fx.fmh * Math.sin(TAU * this.mod) : 1);
          ph[k] -= Math.floor(ph[k]);
        } else {
          if (kind === 'triangle') v = 1 - 4 * Math.abs(t - 0.5);
          else if (kind === 'square') { v = (t < 0.5 ? 1 : -1) + blep(t, step) - blep((t + 0.5) % 1, step); }
          else v = 2 * t - 1 - blep(t, step);
          ph[k] = t + step; if (ph[k] >= 1) ph[k] -= 1;
        }
        l += v * (1 - width[k]); r += v * width[k];
      }
      l *= 2; r *= 2;
      const yl = b0 * l + z[0]; z[0] = b1 * l - a1 * yl + z[1]; z[1] = b0 * l - a2 * yl;
      const yr = b0 * r + z[2]; z[2] = b1 * r - a1 * yr + z[3]; z[3] = b0 * r - a2 * yr;
      const env = p < this.hold ? this.envelope(p) : this.offLevel * (1 - (p - this.hold) / this.r);
      const g = env * this.level;
      L[i] += yl * g * this.pl; R[i] += yr * g * this.pr;
      this.pos++;
    }
    return this.pos < this.end;
  }
}

class Hit {
  constructor(ev, buf, start) {
    this.start = start; this.buf = buf; this.pos = 0;
    const p = ev.pan * Math.PI / 2;
    this.gl = ev.gain * Math.cos(p) * Math.SQRT2; this.gr = ev.gain * Math.sin(p) * Math.SQRT2;
  }
  render(L, R, t0, n) {
    const { buf } = this;
    for (let i = Math.max(0, this.start - t0); i < n && this.pos < buf.length; i++, this.pos++) {
      const v = buf[this.pos]; L[i] += v * this.gl; R[i] += v * this.gr;
    }
    return this.pos < buf.length;
  }
}

class Echo {
  constructor(seconds, feedback) {
    this.n = Math.max(1, Math.round(seconds * SR)); this.fb = feedback;
    this.l = new Float32Array(this.n); this.r = new Float32Array(this.n); this.i = 0;
  }
}

/** Eight-line feedback delay network with damping. */
class Reverb {
  constructor(size) {
    const base = [1117, 1361, 1553, 1789, 2039, 2311, 2621, 2903];
    const scale = 0.7 + size * 0.09;
    this.lines = base.map((b) => new Float32Array(Math.round(b * scale)));
    this.idx = new Int32Array(8); this.lp = new Float32Array(8); this.out = new Float32Array(8);
    const rt = 0.5 + size * 0.75; // seconds to -60 dB
    this.g = this.lines.map((l) => 10 ** ((-3 * l.length) / SR / rt));
  }
  run(inL, inR, L, R, n) {
    const { lines, idx, lp, out, g } = this;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const v = lines[k][idx[k]];
        lp[k] += 0.62 * (v - lp[k]);
        out[k] = lp[k] * g[k]; sum += out[k];
      }
      sum *= 0.25;
      for (let k = 0; k < 8; k++) {
        lines[k][idx[k]] = (k & 1 ? inR[i] : inL[i]) + out[k] - sum;
        if (++idx[k] === lines[k].length) idx[k] = 0;
      }
      L[i] += (out[0] - out[2] + out[4] - out[6]) * 0.3;
      R[i] += (out[1] - out[3] + out[5] - out[7]) * 0.3;
    }
  }
}

function renderEvents(events, seconds, gain, sink) {
  const kit = drumKit();
  const total = Math.round((seconds + TAIL) * SR);
  const buses = new Map();
  let reverb = null, next = 0;
  const outL = new Float32Array(BLOCK), outR = new Float32Array(BLOCK);
  const sendL = new Float32Array(BLOCK), sendR = new Float32Array(BLOCK);
  const L = new Float32Array(BLOCK), R = new Float32Array(BLOCK);
  for (let t0 = 0; t0 < total; t0 += BLOCK) {
    const n = Math.min(BLOCK, total - t0);
    while (next < events.length && events[next].time * SR < t0 + n) {
      const ev = events[next++], start = Math.max(t0, Math.round(ev.time * SR));
      if (!buses.has(ev.id)) buses.set(ev.id, { voices: [], fx: ev.fx, echo: null });
      const bus = buses.get(ev.id);
      bus.fx = ev.fx;
      if (ev.fx.delay && !bus.echo) bus.echo = new Echo(ev.fx.delaytime, ev.fx.delayfeedback);
      if (ev.fx.room && !reverb) reverb = new Reverb(ev.fx.roomsize);
      if (ev.notes) for (const m of ev.notes) bus.voices.push(new Voice(ev, m, start));
      else bus.voices.push(new Hit(ev, kit[ev.sound], start));
    }
    outL.fill(0); outR.fill(0); sendL.fill(0); sendR.fill(0);
    for (const bus of buses.values()) {
      L.fill(0); R.fill(0);
      bus.voices = bus.voices.filter((v) => v.render(L, R, t0, n));
      const { echo, fx } = bus, wet = fx.delay ?? 0, room = fx.room ?? 0;
      for (let i = 0; i < n; i++) {
        let l = L[i], r = R[i];
        if (echo) {
          const el = echo.l[echo.i], er = echo.r[echo.i];
          echo.l[echo.i] = l * wet + er * echo.fb; echo.r[echo.i] = r * wet + el * echo.fb;
          if (++echo.i === echo.n) echo.i = 0;
          l += el; r += er;
        }
        outL[i] += l; outR[i] += r; sendL[i] += l * room; sendR[i] += r * room;
      }
    }
    reverb?.run(sendL, sendR, outL, outR, n);
    sink(outL, outR, n, t0, total, gain);
  }
}

/** Render a score to interleaved 16-bit stereo. */
export function renderScore(score, onProgress = () => {}) {
  const events = scoreEvents(score);
  // Set the level from a few bars of the loudest section.
  const loud = score.sections.reduce((a, b) => (b.energy > a.energy ? b : a));
  const bar = 240 / score.bpm, from = loud.bar * bar, span = Math.min(4, loud.bars) * bar;
  let peak = 1e-6;
  renderEvents(events.filter((e) => e.time >= from - 1e-6 && e.time < from + span - 1e-6).map((e) => ({ ...e, time: e.time - from })),
    span, 1, (l, r, n) => { for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); });

  const total = Math.round((score.seconds + TAIL) * SR), pcm = new Int16Array(total * 2);
  const fadeIn = 0.02 * SR, fadeOut = Math.min(3, score.seconds * 0.12) * SR;
  let last = 0;
  renderEvents(events, score.seconds, 1.15 / peak, (l, r, n, t0, all, gain) => {
    for (let i = 0; i < n; i++) {
      const t = t0 + i, fade = Math.min(1, t / fadeIn, (all - t) / fadeOut);
      pcm[t * 2] = Math.tanh(l[i] * gain) * fade * 32000;
      pcm[t * 2 + 1] = Math.tanh(r[i] * gain) * fade * 32000;
    }
    if (t0 - last > SR * 5) { last = t0; onProgress(t0 / all); }
  });
  return pcm;
}

export function wavBlob(pcm) {
  const h = new DataView(new ArrayBuffer(44));
  const text = (at, s) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); text(8, 'WAVEfmt ');
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true);
  h.setUint32(24, SR, true); h.setUint32(28, SR * 4, true); h.setUint16(32, 4, true); h.setUint16(34, 16, true);
  text(36, 'data'); h.setUint32(40, pcm.byteLength, true);
  return new Blob([h, pcm], { type: 'audio/wav' });
}
