import { makeRng } from './rng.js';

// Cyclic gradients. `inside` paints points that never escape.
export const PALETTES = {
  abyss: { label: 'Abyss', stops: ['#020b1c', '#063b5c', '#0fa3a3', '#c8fff0', '#f5a65b', '#7a1f3d'], inside: '#01040a' },
  ember: { label: 'Ember', stops: ['#120309', '#6d0f1c', '#e5431f', '#ffc857', '#fff6d6', '#5a2a4a'], inside: '#070103' },
  orchid: { label: 'Orchid', stops: ['#180a2b', '#5b1a7a', '#e04f9e', '#ffd9e8', '#4fb0c6', '#14304f'], inside: '#07030f' },
  verdigris: { label: 'Verdigris', stops: ['#0c1512', '#1f5c4d', '#74c69d', '#f3f3d0', '#c97b3b', '#4a1f14'], inside: '#040806' },
  porcelain: { label: 'Porcelain', stops: ['#f7f4ea', '#9fc0de', '#2456a6', '#0b1f4d', '#5d86c4', '#e6e9ee'], inside: '#0a1836' },
  acid: { label: 'Acid', stops: ['#0a0014', '#3d00c7', '#00d9ff', '#e5ff3d', '#ff2e7e', '#450046'], inside: '#050008' },
  mono: { label: 'Silver print', stops: ['#050505', '#4a4a4c', '#f2f2ef', '#8a8a8c', '#1a1a1c'], inside: '#000000' },
  aurora: { label: 'Aurora', stops: ['#04101f', '#0d4f4f', '#4cf0a0', '#e9ffd2', '#7a5cff', '#1d1147'], inside: '#02060d' },
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** Resolve a palette id ('random' uses the seed) to colour stops in 0..1 sRGB. */
export function resolvePalette(id, seed) {
  if (id !== 'random') {
    const p = PALETTES[id] ?? PALETTES.abyss;
    return { stops: p.stops.map(hex), inside: hex(p.inside) };
  }
  const rng = makeRng(`${seed}/palette`);
  const base = rng.next(), turn = rng.pick([0.08, 0.33, 0.42, 0.5, 0.58]);
  const light = [0.06, 0.3, 0.58, 0.93, 0.55, 0.2];
  const stops = light.map((l, i) =>
    hsl((base + (i > 2 ? turn : 0) + rng.range(-0.05, 0.05) + 1) % 1, rng.range(0.55, 0.95), l));
  return { stops, inside: hsl(base, 0.6, 0.02) };
}

/** Smooth cyclic float lookup row for the GPU. */
export function paletteRow({ stops }, size = 1024) {
  const row = new Float32Array(size * 4), n = stops.length;
  for (let i = 0; i < size; i++) {
    const t = (i / size) * n, k = Math.floor(t), f = t - k;
    for (let c = 0; c < 3; c++) {
      const p0 = stops[(k + n - 1) % n][c], p1 = stops[k][c], p2 = stops[(k + 1) % n][c], p3 = stops[(k + 2) % n][c];
      const m1 = (p2 - p0) / 2, m2 = (p3 - p1) / 2, f2 = f * f, f3 = f2 * f;
      const v = (2 * f3 - 3 * f2 + 1) * p1 + (f3 - 2 * f2 + f) * m1 + (3 * f2 - 2 * f3) * p2 + (f3 - f2) * m2;
      row[i * 4 + c] = Math.max(0, Math.min(1, v));
    }
    row[i * 4 + 3] = 1;
  }
  return row;
}
