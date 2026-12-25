// Composer. Produces one score that both the built-in synth and the Strudel
// exporter play. Pitches and rhythms are read from the zoom target's own orbit.
import { makeRng } from './rng.js';

export const SCALES = {
  minor: { label: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { label: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  harmonic: { label: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  pentatonic: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
};
export const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// k/s/h: 16-step drum grids (x = hit). Progressions are scale degrees.
export const STYLES = {
  drift: { label: 'Ambient drift', bpm: 74, scale: 'lydian',
    progs: [[0, 4, 1, 5], [0, 5, 3, 4], [0, 2, 5, 1]],
    pad: { sound: 'supersaw', lpf: 900, gain: 0.55, attack: 1.2, release: 1.6 },
    bass: { sound: 'sine', gain: 0.75, rhythm: 'x...............', lpf: 500, hold: 14, sustain: 0.9 },
    arp: { sound: 'triangle', gain: 0.5, grid: 2, delaytime: 3 },
    lead: { fm: 1.6, fmh: 3, gain: 0.42 },
    kick: '................', snare: '................', hat: '......x.......x.', hatGain: 0.12 },
  techno: { label: 'Deep techno', bpm: 124, scale: 'phrygian',
    progs: [[0, 0, 5, 0], [0, 0, 1, 0], [0, 3, 0, 6]],
    pad: { sound: 'sawtooth', lpf: 700, gain: 0.32, attack: 0.3, release: 0.6 },
    bass: { sound: 'sawtooth', gain: 0.62, rhythm: '..x.x.x...x.x.xx', alt: 'x..x..x.x..x..x.', lpf: 420, lpenv: 2, hold: 1, sustain: 0.4 },
    arp: { sound: 'square', gain: 0.27, grid: 1, delaytime: 3 },
    lead: { fm: 3, fmh: 1.5, gain: 0.26 },
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', hatGain: 0.32 },
  nightdrive: { label: 'Night drive', bpm: 100, scale: 'minor',
    progs: [[0, 5, 2, 6], [0, 3, 5, 4], [5, 6, 0, 0]],
    pad: { sound: 'supersaw', lpf: 1300, gain: 0.5, attack: 0.12, release: 0.5 },
    bass: { sound: 'sawtooth', gain: 0.6, rhythm: 'x.x.x.x.x.x.x.x.', alt: 'x..x..x.x..x..x.', lpf: 520, lpenv: 1.5, hold: 1, sustain: 0.5 },
    arp: { sound: 'square', gain: 0.25, grid: 1, delaytime: 3 },
    lead: { sound: 'sawtooth', gain: 0.27 },
    kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', hatGain: 0.26 },
  dub: { label: 'Dub chamber', bpm: 116, scale: 'dorian',
    progs: [[0, 0, 3, 3], [0, 0, 6, 3], [0, 4, 0, 3]],
    pad: { sound: 'sawtooth', lpf: 1100, gain: 0.5, stab: '...x......x.....', attack: 0.01, release: 0.12, delay: 0.55 },
    bass: { sound: 'sine', gain: 0.95, rhythm: 'x.....x...x..x..', alt: 'x..x......x.x...', lpf: 400, hold: 2, sustain: 0.8 },
    arp: { sound: 'triangle', gain: 0.34, grid: 2, delaytime: 3 },
    lead: { fm: 2, fmh: 2, gain: 0.3 },
    kick: 'x...x...x...x...', snare: '................', hat: '..x...x...x..xx.', hatGain: 0.26 },
  broken: { label: 'Broken orbit', bpm: 136, scale: 'dorian',
    progs: [[0, 5, 3, 4], [0, 2, 6, 3], [0, 6, 5, 6]],
    pad: { sound: 'supersaw', lpf: 1000, gain: 0.42, attack: 0.4, release: 0.8 },
    bass: { sound: 'triangle', gain: 0.9, rhythm: 'x..x..x...x..x..', alt: 'x.....x.x...x...', lpf: 700, hold: 2, sustain: 0.7 },
    arp: { sound: 'triangle', gain: 0.42, grid: 1, delaytime: 3 },
    lead: { fm: 1.2, fmh: 4, gain: 0.3 },
    kick: 'x.....x...x.....', snare: '....x..x.x..x...', hat: 'x.x.x.x.x.x.x.x.', hatGain: 0.24 },
  cathedral: { label: 'Cathedral', bpm: 66, scale: 'harmonic',
    progs: [[0, 5, 3, 4], [0, 3, 0, 4], [0, 6, 5, 4]],
    pad: { sound: 'sawtooth', lpf: 1000, gain: 0.46, attack: 0.7, release: 1.4 },
    bass: { sound: 'triangle', gain: 0.8, rhythm: 'x.......x.......', lpf: 420, hold: 7, sustain: 0.9 },
    arp: { sound: 'sine', gain: 0.5, grid: 2, delaytime: 4 },
    lead: { fm: 1, fmh: 2, gain: 0.42 },
    kick: 'x...............', snare: '................', hat: '................', hatGain: 0.1 },
};

const SHAPES = {
  1: ['main'], 2: ['build', 'peak'], 3: ['intro', 'main', 'peak'], 4: ['intro', 'main', 'break', 'peak'],
  5: ['intro', 'build', 'main', 'break', 'peak'], 6: ['intro', 'build', 'main', 'break', 'peak', 'outro'],
};
const ENERGY = { intro: 0.28, build: 0.55, main: 0.78, break: 0.34, peak: 1, outro: 0.4 };
const GROWTH = { intro: 1, build: 1, main: 2, break: 1, peak: 2, outro: 0.35 };

/** Split `bars` (a multiple of 4) into named sections, each a multiple of 4. */
function plan(bars, bpm) {
  const phrases = bars / 4, phraseTime = 960 / bpm;
  let names = SHAPES[Math.min(6, phrases)];
  if (phrases > 12) {
    // Long pieces are told as movements of about two minutes, each ending in a break.
    const movements = Math.max(2, Math.round((phrases * phraseTime) / 130));
    names = ['intro'];
    for (let m = 1; m < movements; m++) names.push('build', m % 2 ? 'main' : 'peak', 'break');
    names.push('build', 'peak', 'outro');
  }
  const size = names.map(() => 1);
  for (let left = phrases - names.length; left > 0; left--) {
    let at = 0;
    names.forEach((n, i) => { if (size[i] / GROWTH[n] < size[at] / GROWTH[names[at]]) at = i; });
    size[at]++;
  }
  const out = [];
  let bar = 0, movement = 0;
  names.forEach((name, i) => {
    if (name === 'build' && i > 1) movement++;
    // Rewrite the parts at least every 35 seconds or so.
    const parts = Math.ceil(size[i] / Math.max(2, Math.round(35 / phraseTime)));
    for (let p = 0; p < parts; p++) {
      const len = Math.floor((size[i] + p) / parts) * 4;
      out.push({ name, bar, bars: len, energy: Math.min(1, ENERGY[name] * (1 + 0.06 * p)), movement, part: p, parts });
      bar += len;
    }
  });
  return out;
}

const hits = (grid, len = 1) => [...grid].flatMap((c, step) => (c === 'x' ? [{ step, len }] : []));
const round = (v, d = 3) => Number(v.toFixed(d));

/** Bars that make `seconds` come out as whole 4-bar phrases. */
export function fitBars(seconds, bpm) {
  return Math.max(4, Math.round((seconds * bpm) / 60 / 16) * 4);
}

/**
 * cfg: { style, root, scale, bpm, busy, bright, space, follow, layers, seed }
 * trace: { orbit: {zx, zy, len}, depthOf(bar) -> complexity 0..1 }
 */
export function compose(cfg, bars, trace) {
  const style = STYLES[cfg.style] ?? STYLES.drift;
  const rng = makeRng(`${cfg.seed}/music/${cfg.style}`);
  const steps = SCALES[cfg.scale].steps;
  const root = 48 + (((cfg.root % 12) + 12) % 12) - (cfg.root > 7 ? 12 : 0); // around C3
  const degree = (d, octave = 0) =>
    root + 12 * (octave + Math.floor(d / steps.length)) + steps[((d % steps.length) + steps.length) % steps.length];
  // Five-note scales need wider chord spacing to avoid clusters.
  const third = steps.length < 7 ? [0, 2, 3] : [0, 2, 4];
  // Each movement gets its own chords, arp voice and bass line.
  const first = rng.int(style.progs.length);
  const progFor = (m) => style.progs[(first + m) % style.progs.length];
  const swap = { triangle: 'square', square: 'triangle', sine: 'triangle' };
  const { orbit } = trace;

  // The orbit as a melody source: angle picks the note, radius the accent.
  let at = 1 + rng.int(Math.max(1, orbit.len - 1));
  const orbitNote = (range) => {
    at = 1 + (at % Math.max(1, orbit.len - 1));
    const x = orbit.zx[at] ?? 0, y = orbit.zy[at] ?? 0;
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const radius = Math.min(1, Math.hypot(x, y) / 2);
    const own = Math.floor(turn * range) % range;
    return { pick: rng.chance(cfg.follow) ? own : rng.int(range), force: cfg.follow * radius + (1 - cfg.follow) * rng.next() };
  };

  const beat = 60 / cfg.bpm;
  const cut = 2 ** ((cfg.bright - 0.5) * 3);
  const room = round(0.1 + cfg.space * 0.7, 2), roomsize = round(1.5 + cfg.space * 6, 1);

  const sections = plan(bars, cfg.bpm).map((sec) => {
    const e = Math.min(1, sec.energy * (0.85 + 0.3 * trace.depthOf(sec.bar + sec.bars / 2)));
    const busy = Math.min(1, e * (0.45 + cfg.busy));
    const layers = [];
    const prog = progFor(sec.movement), odd = sec.movement % 2 === 1;
    // Melodic parts take eight bars to repeat wherever the section has room.
    const long = sec.bars >= 8 ? [...prog, ...prog] : prog;
    const add = (id, orbitNo, sound, barsList, fx) => {
      if (barsList.some((b) => b.length)) layers.push({ id, orbit: orbitNo, sound, bars: barsList, fx });
    };
    const rise = sec.name === 'build' || sec.name === 'intro';
    // The opening filter keeps rising across a section that was split in parts.
    const at01 = (p) => 0.45 + 0.55 * (p / sec.parts);
    const sweep = (f) => (rise ? { from: Math.round(f * at01(sec.part)), to: Math.round(f * at01(sec.part + 1)) } : Math.round(f * (0.6 + 0.5 * e)));
    const echo = (sixteenths, amount) => ({ delay: round(amount * (0.35 + cfg.space), 2),
      delaytime: round((beat / 4) * sixteenths, 3), delayfeedback: 0.45 });

    if (cfg.layers.pad) {
      const p = style.pad;
      add('pad', 1, p.sound, prog.map((d) => {
        const notes = third.map((t) => degree(d + t)).concat(e > 0.7 ? degree(d + 6) : []);
        return p.stab ? hits(p.stab, 1).map((h) => ({ ...h, notes })) : [{ step: 0, len: 16, notes }];
      }), { gain: round(p.gain * (0.75 + 0.25 * e)), attack: p.attack, decay: 0.2, sustain: 0.8, release: p.release,
        lpf: sweep(p.lpf * cut), room, roomsize, ...(p.delay ? echo(3, p.delay) : {}) });
    }
    if (cfg.layers.bass && sec.name !== 'intro' && !(sec.name === 'break' && !style.kick.includes('x'))) {
      const b = style.bass;
      add('bass', 2, b.sound, prog.map((d, i) => hits(sec.name === 'break' ? 'x.......x.......' : odd ? b.alt ?? b.rhythm : b.rhythm).map((h) => {
        const jump = b.hold < 3 && orbitNote(8).force > 0.93 - busy * 0.18;
        const low = degree(i === 3 && h.step >= 12 && busy > 0.6 ? d + 4 : d, -1);
        return { step: h.step, len: Math.min(sec.name === 'break' ? 7 : b.hold, 16 - h.step), notes: [(low > 45 ? low - 12 : low) + (jump ? 12 : 0)] };
      })), { gain: round(b.gain), attack: 0.005, decay: 0.12, sustain: b.sustain, release: 0.08,
        lpf: sweep(b.lpf * Math.sqrt(cut)), ...(b.lpenv ? { lpenv: b.lpenv, lpdecay: 0.12 } : {}) });
    }
    if (cfg.layers.arp && (sec.name !== 'intro' || cfg.busy > 0.4)) {
      const a = style.arp, count = 16 / a.grid;
      const voice = odd ? swap[a.sound] : a.sound, trim = voice === a.sound ? 1 : voice === 'square' ? 0.6 : 1.5;
      add('arp', 3, voice, long.map((d) => {
        const list = [];
        for (let i = 0; i < count; i++) {
          const { pick, force } = orbitNote(third.length * 2);
          // Louder orbit points sound first; quieter ones appear as energy rises.
          if (force + busy * 0.85 + (i % 4 === 0 ? 0.2 : 0) < 0.8) continue;
          list.push({ step: i * a.grid, len: a.grid, notes: [degree(d + third[pick % third.length], 1 + Math.floor(pick / third.length))] });
        }
        return list;
      }), { gain: round(a.gain * trim * (0.7 + 0.3 * e)), accents: a.grid === 1 ? [1, 0.6, 0.8, 0.6] : null,
        attack: 0.004, decay: 0.14, sustain: 0.15, release: 0.12, lpf: sweep(2600 * cut),
        pan: { slow: 5 }, room, roomsize, ...echo(a.delaytime, 0.45) });
    }
    // Let a section settle before the lead joins, so long stretches keep growing.
    if (cfg.layers.lead && (sec.name === 'break' || (['main', 'peak'].includes(sec.name) && (sec.part > 0 || sec.parts === 1)))) {
      const l = style.lead;
      add('lead', 4, l.sound ?? 'sine', long.map((d, bar) => {
        const list = [];
        for (let step = bar % 2 ? 2 : 0; step < 16;) {
          const { pick, force } = orbitNote(7);
          const len = force > 0.6 ? 4 : force > 0.35 ? 2 : 6;
          const play = force + busy * 0.6 > 0.72;
          // Strong beats lean on chord tones so free orbit notes still resolve.
          const deg = step % 8 === 0 ? d + third[pick % 3] : d + pick - 1;
          if (play) list.push({ step, len: Math.min(len, 16 - step), notes: [degree(deg, 1)] });
          step += len;
        }
        return list;
      }), { gain: l.gain, attack: 0.01, decay: 0.3, sustain: 0.35, release: 0.4,
        ...(l.fm ? { fm: l.fm, fmh: l.fmh } : {}), lpf: Math.round(Math.min(9000, 3400 * cut)),
        pan: 0.6, room: round(Math.min(0.95, room + 0.12), 2), roomsize, ...echo(6, 0.5) });
    }
    if (cfg.layers.drums) {
      const beats = e > 0.5;
      const fill = (grid, bar) => (bar === 3 && busy > 0.6 && grid.includes('x') ? `${grid.slice(0, 14)}xx` : grid);
      const four = [0, 1, 2, 3];
      if (beats) add('kick', 5, 'bd', four.map(() => hits(style.kick)), { gain: 0.95 });
      if (beats && sec.name !== 'build') add('snare', 6, 'sd', four.map((b) => hits(fill(style.snare, b))), { gain: 0.5, room: round(room * 0.4, 2), roomsize });
      if (sec.name !== 'intro') {
        const hat = busy > 0.85 && style.hatGain > 0.2 ? 'xxxxxxxxxxxxxxxx' : style.hat;
        add('hat', 6, 'hh', four.map(() => hits(hat)), { gain: style.hatGain, accents: [0.7, 0.4, 1, 0.4], pan: 0.45, room: round(room * 0.4, 2), roomsize });
      }
    }
    return { ...sec, energy: e, layers };
  });

  return { bpm: cfg.bpm, bars, seconds: (bars * 240) / cfg.bpm, style: style.label,
    root: ROOTS[cfg.root], scale: SCALES[cfg.scale].label, sections };
}

/** Flatten the score to timed events in seconds. */
export function scoreEvents(score) {
  const bar = 240 / score.bpm, out = [];
  for (const sec of score.sections) {
    for (const layer of sec.layers) {
      for (let b = 0; b < sec.bars; b++) {
        for (const ev of layer.bars[b % layer.bars.length]) {
          const pos = b + ev.step / 16;
          const { fx } = layer;
          const lpf = typeof fx.lpf === 'object' ? fx.lpf.from + (fx.lpf.to - fx.lpf.from) * (pos / sec.bars) : fx.lpf;
          const pan = typeof fx.pan === 'object' ? 0.5 + 0.3 * Math.sin((2 * Math.PI * pos) / fx.pan.slow) : fx.pan ?? 0.5;
          const gain = fx.gain * (fx.accents ? fx.accents[ev.step % 4] : 1);
          out.push({ time: (sec.bar + pos) * bar, dur: (ev.len / 16) * bar, id: layer.id, sound: layer.sound,
            notes: ev.notes ?? null, gain, lpf, pan, fx });
        }
      }
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Times the picture should pulse on: kicks, or bass notes when there are none. */
export function pulseTimes(events) {
  const kicks = events.filter((e) => e.id === 'kick');
  return (kicks.length ? kicks : events.filter((e) => e.id === 'bass')).map((e) => e.time);
}
