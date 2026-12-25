// Finds a fresh zoom target: walks into the boundary at random, then snaps to
// the exact centre of a hidden mini-set so the whole dive has one reference orbit.
import {
  FORMULAS, findNucleus, findPeriod, nucleusSize, precisionFor, probe,
  referenceOrbit, toFixed, toNumber,
} from './math.js';
import { makeRng } from './rng.js';

export const START_HALF_HEIGHT = 1.5;
const FINALE_SCALE = 2.6; // final half-height in units of the mini-set's size
const MAX_PERIOD = 60000;

export const REGIONS = {
  mandelbrot: {
    seahorse: { label: 'Seahorse valley', x: -0.7463, y: 0.1102, r: 0.012 },
    elephant: { label: 'Elephant valley', x: 0.2925, y: 0.0149, r: 0.012 },
    spiral: { label: 'Triple spiral', x: -0.0888, y: 0.6545, r: 0.01 },
    scepter: { label: 'Scepter valley', x: -1.2555, y: 0.0305, r: 0.012 },
    needle: { label: 'Western needle', x: -1.7687, y: 0.0017, r: 0.008 },
    crown: { label: 'Northern crown', x: -0.1592, y: 1.0338, r: 0.012 },
  },
  cubic: {}, ship: {}, tricorn: {},
};
const OPEN = {
  mandelbrot: { x: -0.6, y: 0, r: 1.3 }, cubic: { x: 0, y: 0, r: 1.3 },
  ship: { x: -0.5, y: -0.6, r: 1.3 }, tricorn: { x: -0.2, y: 0, r: 1.6 },
};
const FALLBACK = { mandelbrot: [-1.7548776662466927, 0, 3] };

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

function walk(type, region, target, rng, patience) {
  const P = precisionFor(target);
  const reg = REGIONS[type][region] ?? OPEN[type];
  let cx = toFixed(reg.x, P), cy = toFixed(reg.y, P), r = reg.r;
  const found = [];
  const n = 36;
  for (let step = 0; step < 90; step++) {
    const oct = Math.log2(START_HALF_HEIGHT / r);
    if (oct > target * 0.85 + 4) break;
    const cap = Math.min(MAX_PERIOD, Math.round(600 + oct * 350));
    const orbit = referenceOrbit(type, cx, cy, P, cap);
    if (oct > target * 0.3) {
      const p = findPeriod(type, orbit, r);
      const nuc = p > 1 && findNucleus(type, cx, cy, p, P);
      if (nuc && Math.hypot(toNumber(nuc.cx - cx, P), toNumber(nuc.cy - cy, P)) < 6 * r) {
        const nOrbit = referenceOrbit(type, nuc.cx, nuc.cy, P, p);
        const size = nOrbit.len === p ? nucleusSize(type, nOrbit, p) : 0;
        if (size > 0 && size < 0.2) {
          found.push({ ...nuc, P, period: p, size, orbit: nOrbit,
            octaves: Math.log2(START_HALF_HEIGHT / (size * FINALE_SCALE)) });
        }
        if (found.length && found[found.length - 1].octaves > target * 1.25) break;
      }
    }
    const grid = probe(type, orbit, false, r, 1, n, n, cap);
    const esc = Array.from(grid).filter((v) => v >= 0).sort((a, b) => a - b);
    if (esc.length < 30) return found;
    // Leave neighbourhoods that would be very slow to render at full depth.
    if (quantile(esc, 0.5) > (300 + oct * 15) * patience) return found;
    const lo = quantile(esc, 0.72), hi = quantile(esc, 0.975);
    const picks = [];
    for (let i = 0; i < grid.length; i++) if (grid[i] >= lo && grid[i] <= hi) picks.push(i);
    if (!picks.length) return found;
    const at = rng.pick(picks);
    cx += toFixed(((2 * ((at % n) + rng.next())) / n - 1) * r, P);
    cy += toFixed(((2 * (Math.floor(at / n) + rng.next())) / n - 1) * r, P);
    r *= 2 ** -rng.range(1.6, 3.4);
  }
  return found;
}

/** Per-octave escape statistics that drive iteration limits, colour and music. */
export function surveyDepths(type, orbit, octaves, aspect) {
  const levels = [];
  let cap = 1500;
  for (let k = 0; k <= Math.ceil(octaves) + 1; k++) {
    const hh = START_HALF_HEIGHT * 2 ** -k;
    let grid, esc, tries = 0;
    for (;;) {
      grid = probe(type, orbit, true, hh, aspect, 32, 20, cap);
      esc = Array.from(grid).filter((v) => v >= 0).sort((a, b) => a - b);
      const top = esc.length ? quantile(esc, 0.985) : cap;
      if (top < cap * 0.4 || cap >= 150000 || tries++ > 5) break;
      cap = Math.round(cap * 1.8);
    }
    const q = (p) => (esc.length ? quantile(esc, p) : 1);
    const maxIter = Math.round(Math.min(200000, Math.max(400, q(0.985) * 2 + orbit.len * 0.5)));
    let work = 0;
    for (const v of grid) work += v < 0 ? maxIter : Math.min(v, maxIter);
    levels.push({ lo: q(0.12), mid: q(0.5), hi: q(0.88), top: q(0.985), maxIter,
      inside: 1 - esc.length / grid.length, work: work / grid.length });
  }
  return levels;
}

/** Share of the dive's early frames that would be plain interior. */
function blankness(type, orbit) {
  let inside = 0, worst = 0;
  const depths = [2, 4, 6, 8, 11, 14, 18];
  for (const k of depths) {
    const grid = probe(type, orbit, true, START_HALF_HEIGHT * 2 ** -k, 16 / 9, 16, 9, 1500 + k * 150);
    const share = grid.reduce((n, v) => n + (v < 0), 0) / grid.length;
    inside += share / depths.length; worst = Math.max(worst, share);
  }
  return inside + worst * 0.5;
}

/**
 * Pick a target. `octaves` is the wished-for depth; the result's own depth is
 * nudged so that the last frame lands on a mini-set when finale is 'mini'.
 */
export function scout({ type, region, octaves, finale, seed }) {
  const rng = makeRng(`${seed}/scout/${type}`);
  const target = Math.min(octaves, FORMULAS[type].maxOctaves);
  // The seed settles the region first, so easy regions do not win every time.
  if (region === 'any' && type === 'mandelbrot') region = rng.pick([...Object.keys(REGIONS.mandelbrot), 'open']);
  let best = null, cost = Infinity;
  for (let attempt = 0; attempt < 14; attempt++) {
    for (const f of walk(type, region, target, rng, 1 + attempt * 0.35)) {
      const miss = finale === 'mini'
        ? Math.abs(f.octaves - target) / target
        : Math.max(0, target * 1.1 - f.octaves) / target;
      // Long orbits are slow to render; prefer cheaper targets when equal.
      const c = miss + Math.max(0, f.period - 300 - target * 3) / 8000;
      if (c >= cost) continue;
      const total = c + blankness(type, f.orbit) * 0.2;
      if (total < cost) { cost = total; best = f; }
    }
    if (best && cost < 0.12 + attempt * (0.025 + target / 3000)) break;
  }
  if (!best) {
    if (!FALLBACK[type]) throw new Error('No target found for this seed. Try another one.');
    const P = precisionFor(target), [x, y, p] = FALLBACK[type];
    const nuc = findNucleus(type, toFixed(x, P), toFixed(y, P), p, P);
    const orbit = referenceOrbit(type, nuc.cx, nuc.cy, P, p);
    const size = nucleusSize(type, orbit, p);
    best = { ...nuc, P, period: p, size, orbit, octaves: Math.log2(START_HALF_HEIGHT / (size * FINALE_SCALE)) };
  }
  const depth = finale === 'mini' || best.octaves < target ? best.octaves : target;
  return { type, cx: best.cx, cy: best.cy, P: best.P, period: best.period, size: best.size,
    orbit: best.orbit, octaves: Math.min(depth, FORMULAS[type].maxOctaves) };
}

/** Decimal string of a fixed-point number, enough digits for the final depth. */
export function fixedToString(v, P, octaves) {
  const digits = Math.ceil(octaves * 0.30103) + 6;
  const neg = v < 0n;
  const scaled = ((neg ? -v : v) * 10n ** BigInt(digits)) >> BigInt(P);
  const s = scaled.toString().padStart(digits + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}
