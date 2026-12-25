// Settings shared by the page and the worker, plus the zoom's timing curve.
import { FORMULAS } from './math.js';
import { STYLES, fitBars } from './music.js';

export const SIZES = {
  '720p': { label: '720p', w: 1280, h: 720 },
  '1080p': { label: '1080p', w: 1920, h: 1080 },
  '1440p': { label: '1440p', w: 2560, h: 1440 },
  '4k': { label: '4K', w: 3840, h: 2160 },
  vertical: { label: 'Vertical 1080 × 1920', w: 1080, h: 1920 },
  square: { label: 'Square 1080 × 1080', w: 1080, h: 1080 },
};

export const DEFAULTS = {
  seed: 'salt-lantern-35',
  formula: 'mandelbrot', region: 'any', finale: 'mini', direction: 'in',
  seconds: 600, speed: 0.3, spin: 0.25,
  palette: 'abyss', density: 1, cycle: 1.5, relief: 0.5, pulse: 0.45,
  style: 'nightdrive', root: 9, scale: 'minor', bpm: STYLES.nightdrive.bpm,
  busy: 0.5, bright: 0.5, space: 0.5, follow: 0.7,
  layers: { pad: true, bass: true, arp: true, lead: true, drums: true },
  size: '1080p', fps: 30, detail: 2,
};

const A = ['velvet', 'amber', 'hollow', 'silver', 'quiet', 'feral', 'cobalt', 'paper', 'molten', 'distant', 'glass', 'rust', 'salt', 'lunar', 'woven', 'slow', 'bright', 'tidal'];
const B = ['comet', 'harbor', 'lantern', 'spiral', 'orchard', 'signal', 'canyon', 'mirror', 'engine', 'garden', 'thistle', 'delta', 'ember', 'monsoon', 'atlas', 'needle', 'choir', 'reef'];
const any = (l) => l[Math.floor(Math.random() * l.length)];
export const newSeed = () => `${any(A)}-${any(B)}-${Math.floor(Math.random() * 90 + 10)}`;

const EASE = 3; // seconds spent speeding up and slowing down

/**
 * Turns length and speed into whole bars and a depth curve. Length is rounded
 * to 4-bar phrases so the video, soundtrack and Strudel loop all line up.
 */
export function makeTimeline(cfg) {
  const bars = fitBars(cfg.seconds, cfg.bpm);
  const seconds = (bars * 240) / cfg.bpm;
  const ramp = Math.min(EASE, seconds / 4), cruise = seconds - ramp;
  // Depth follows the requested length, so nudging the tempo never moves the target.
  const wanted = Math.max(6, (cfg.seconds - Math.min(EASE, cfg.seconds / 4)) * cfg.speed), limit = FORMULAS[cfg.formula].maxOctaves;
  const travel = (t) => { // 0..1
    const s = Math.max(0, Math.min(seconds, t));
    if (s < ramp) return (s * s) / (2 * ramp) / cruise;
    if (s > seconds - ramp) return 1 - ((seconds - s) ** 2) / (2 * ramp) / cruise;
    return (s - ramp / 2) / cruise;
  };
  return { bars, seconds, octaves: Math.min(wanted, limit), capped: wanted > limit,
    progress: (t) => (cfg.direction === 'out' ? 1 - travel(t) : travel(t)) };
}

/** Everything the frame shader needs to know about time t. */
export function lookAt(t, cfg, timeline, octaves, pulses) {
  let lo = 0, hi = pulses.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (pulses[m] <= t + 1e-6) lo = m + 1; else hi = m; }
  const beat = lo ? Math.exp(-(t - pulses[lo - 1]) / 0.16) * cfg.pulse : 0;
  return {
    depth: timeline.progress(t) * octaves,
    angle: (cfg.spin * t * 2 * Math.PI) / 60,
    phase: (cfg.cycle * t) / 60 + beat * 0.02,
    density: cfg.density, relief: cfg.relief, pulse: beat,
    fade: Math.min(1, 0.45 + t, Math.max(0, (timeline.seconds - t) / 1.4)),
  };
}
