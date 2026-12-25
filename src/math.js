// Deep-zoom arithmetic. Coordinates are BigInt fixed point with P fractional
// bits; everything per-pixel is done as a small double/float offset from one
// high-precision reference orbit (perturbation).

export const FORMULAS = {
  mandelbrot: { label: 'Mandelbrot', degree: 2, analytic: true, maxOctaves: 220 },
  cubic: { label: 'Cubic Mandelbrot', degree: 3, analytic: true, maxOctaves: 140 },
  ship: { label: 'Burning Ship', degree: 2, analytic: false, maxOctaves: 160 },
  tricorn: { label: 'Tricorn', degree: 2, analytic: false, maxOctaves: 160 },
};

export const BAILOUT = 1e4; // on |z|^2
const MAX_P = 1000; // Number(v) * 2^-P must stay inside double range

export function toFixed(x, P) {
  if (x === 0) return 0n;
  const e = Math.floor(Math.log2(Math.abs(x)));
  const mant = BigInt(Math.round(x * 2 ** (52 - e)));
  const shift = P + e - 52;
  return shift >= 0 ? mant << BigInt(shift) : mant >> BigInt(-shift);
}
export const toNumber = (v, P) => Number(v) * 2 ** -P;
export const precisionFor = (octaves) => Math.min(MAX_P, Math.ceil(octaves * 2 + 128));

/** Next iterate in fixed point. `sh` is BigInt(P). */
function stepBig(type, x, y, cx, cy, sh) {
  if (type === 'cubic') {
    const xx = (x * x) >> sh, yy = (y * y) >> sh;
    return [((x * (xx - 3n * yy)) >> sh) + cx, ((y * (3n * xx - yy)) >> sh) + cy];
  }
  const nx = ((x * x - y * y) >> sh) + cx;
  let xy = (2n * x * y) >> sh;
  if (type === 'ship') { if (xy < 0n) xy = -xy; } else if (type === 'tricorn') xy = -xy;
  return [nx, xy + cy];
}

/** 2x2 Jacobian of the un-shifted map at z, as [a, b, c, d]. */
function localJacobian(type, x, y) {
  if (type === 'cubic') {
    const r = 3 * (x * x - y * y), i = 6 * x * y;
    return [r, -i, i, r];
  }
  const s = type === 'ship' ? (x * y < 0 ? -2 : 2) : type === 'tricorn' ? -2 : 2;
  return [2 * x, -2 * y, s * y, s * x];
}
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
];
const det = (m) => m[0] * m[3] - m[1] * m[2];

/** Orbit z_0=0, z_1=c, ... as doubles. Stops at `limit` entries or on escape. */
export function referenceOrbit(type, cx, cy, P, limit) {
  const sh = BigInt(P), k = 2 ** -P;
  const zx = new Float64Array(limit), zy = new Float64Array(limit);
  let x = 0n, y = 0n, len = 0;
  while (len < limit) {
    const a = Number(x) * k, b = Number(y) * k;
    zx[len] = a; zy[len] = b; len++;
    if (a * a + b * b > 1e6) break;
    [x, y] = stepBig(type, x, y, cx, cy, sh);
  }
  return { zx: zx.subarray(0, len), zy: zy.subarray(0, len), len };
}

/** Lowest period of a nucleus inside the disc of `radius` around the orbit's c. */
export function findPeriod(type, orbit, radius) {
  let J = [1, 0, 0, 1];
  for (let n = 1; n < orbit.len; n++) {
    const x = orbit.zx[n], y = orbit.zy[n];
    if (Math.hypot(x, y) < radius * Math.sqrt(Math.abs(det(J)))) return n;
    J = mul(localJacobian(type, x, y), J);
    J[0] += 1; J[3] += 1;
    if (!Number.isFinite(J[0])) return 0;
  }
  return 0;
}

/** Newton's method for the c near (cx, cy) whose critical orbit has period p. */
export function findNucleus(type, cx, cy, p, P) {
  const sh = BigInt(P), k = 2 ** -P;
  for (let iter = 0; iter < 48; iter++) {
    let x = 0n, y = 0n, J = [0, 0, 0, 0];
    for (let n = 0; n < p; n++) {
      J = mul(localJacobian(type, Number(x) * k, Number(y) * k), J);
      J[0] += 1; J[3] += 1;
      [x, y] = stepBig(type, x, y, cx, cy, sh);
      if (x > 64n << sh || x < -64n << sh || y > 64n << sh || y < -64n << sh) return null;
    }
    const zx = Number(x) * k, zy = Number(y) * k, D = det(J);
    if (!Number.isFinite(D) || D === 0) return null;
    const dx = (J[3] * zx - J[1] * zy) / D, dy = (J[0] * zy - J[2] * zx) / D;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    cx -= toFixed(dx, P); cy -= toFixed(dy, P);
    if (Math.hypot(dx, dy) < 2 ** -(P - 24)) return { cx, cy };
  }
  return null;
}

/** Approximate size of the mini-set around a nucleus (whole set = 1). */
export function nucleusSize(type, orbit, p) {
  let L = [1, 0, 0, 1];
  const B = [1, 0, 0, 1];
  for (let n = 1; n < p; n++) {
    L = mul(localJacobian(type, orbit.zx[n], orbit.zy[n]), L);
    const D = det(L);
    if (!D || !Number.isFinite(D)) return 0;
    B[0] += L[3] / D; B[1] -= L[1] / D; B[2] -= L[2] / D; B[3] += L[0] / D;
  }
  const d = FORMULAS[type].degree;
  const l = Math.sqrt(Math.abs(det(L))), b = Math.sqrt(Math.abs(det(B)));
  return 1 / (b * l ** (d / (d - 1)));
}

/** |c + d| - |c| without cancellation. */
const diffAbs = (c, d) => (c >= 0 ? (c + d >= 0 ? d : -2 * c - d) : c + d > 0 ? 2 * c + d : -d);

/**
 * Smooth escape time for one offset (dcx, dcy) from the reference, or -1 if the
 * point never escapes. The reference may be periodic (wraps) or finite (rebases).
 */
export function escapeTime(type, orbit, periodic, dcx, dcy, maxIter) {
  const { zx, zy, len } = orbit;
  const logDeg = Math.log(FORMULAS[type].degree), logB = Math.log(BAILOUT);
  let x = 0, y = 0, m = 0;
  let sx = 9, sy = 9, visits = 0, nextSave = 1; // Brent-style cycle check at m = 0
  for (let n = 1; n <= maxIter; n++) {
    const X = zx[m], Y = zy[m];
    let nx, ny;
    if (type === 'cubic') {
      const ax = X + x, ay = Y + y; // d * (Z^2 + Z*z + z^2), z = Z + d
      const qx = X * X - Y * Y + X * ax - Y * ay + ax * ax - ay * ay;
      const qy = 2 * X * Y + X * ay + Y * ax + 2 * ax * ay;
      nx = x * qx - y * qy; ny = x * qy + y * qx;
    } else {
      nx = (2 * X + x) * x - (2 * Y + y) * y;
      const q = X * y + x * Y + x * y;
      ny = type === 'ship' ? 2 * diffAbs(X * Y, q) : type === 'tricorn' ? -2 * q : 2 * q;
    }
    x = nx + dcx; y = ny + dcy;
    m++;
    if (m === len) {
      // Periodic: z_p = 0 = z_0. Finite: caller guarantees len >= 2, rebase below.
      if (periodic) m = 0; else { m = len - 1; }
    }
    const fx = zx[m] + x, fy = zy[m] + y, r = fx * fx + fy * fy;
    if (r > BAILOUT) return n + 1 - Math.log(Math.log(r) / logB) / logDeg;
    if (r < x * x + y * y || (!periodic && m === len - 1)) { x = fx; y = fy; m = 0; }
    if (m === 0) {
      if (Math.abs(x - sx) + Math.abs(y - sy) <= 1e-9 * (Math.abs(x) + Math.abs(y))) return -1;
      if (++visits === nextSave) { sx = x; sy = y; nextSave *= 2; }
    }
  }
  return -1;
}

/** Escape times on a w*h grid; halfHeight is the vertical radius of the view. */
export function probe(type, orbit, periodic, halfHeight, aspect, w, h, maxIter) {
  const out = new Float64Array(w * h);
  for (let j = 0; j < h; j++) {
    const dy = ((2 * (j + 0.5)) / h - 1) * halfHeight;
    for (let i = 0; i < w; i++) {
      const dx = ((2 * (i + 0.5)) / w - 1) * halfHeight * aspect;
      out[j * w + i] = escapeTime(type, orbit, periodic, dx, dy, maxIter);
    }
  }
  return out;
}

/**
 * Series skip for analytic formulas: dz_n = A d + B d^2 + C d^3 for every pixel,
 * where dc = d * radius and |d| <= 1. Returns the furthest n where the cubic
 * term is still negligible, with coefficients already multiplied by radius^k.
 */
export function seriesSkip(type, orbit, radius, limit) {
  const none = { n: 0, a: [0, 0], b: [0, 0], c: [0, 0] };
  if (!FORMULAS[type].analytic) return none;
  let ar = 0, ai = 0, br = 0, bi = 0, cr = 0, ci = 0, best = none;
  const end = Math.min(orbit.len - 1, limit);
  for (let n = 0; n < end; n++) {
    const X = orbit.zx[n], Y = orbit.zy[n];
    let nar, nai, nbr, nbi, ncr, nci;
    const aar = ar * ar - ai * ai, aai = 2 * ar * ai;
    const abr = ar * br - ai * bi, abi = ar * bi + ai * br;
    if (type === 'cubic') {
      const ur = 3 * (X * X - Y * Y), ui = 6 * X * Y, vr = 3 * X, vi = 3 * Y;
      nar = ur * ar - ui * ai + radius; nai = ur * ai + ui * ar;
      nbr = ur * br - ui * bi + vr * aar - vi * aai;
      nbi = ur * bi + ui * br + vr * aai + vi * aar;
      ncr = ur * cr - ui * ci + 2 * (vr * abr - vi * abi) + aar * ar - aai * ai;
      nci = ur * ci + ui * cr + 2 * (vr * abi + vi * abr) + aar * ai + aai * ar;
    } else {
      const ur = 2 * X, ui = 2 * Y;
      nar = ur * ar - ui * ai + radius; nai = ur * ai + ui * ar;
      nbr = ur * br - ui * bi + aar; nbi = ur * bi + ui * br + aai;
      ncr = ur * cr - ui * ci + 2 * abr; nci = ur * ci + ui * cr + 2 * abi;
    }
    ar = nar; ai = nai; br = nbr; bi = nbi; cr = ncr; ci = nci;
    const A = Math.hypot(ar, ai), B = Math.hypot(br, bi), C = Math.hypot(cr, ci);
    // Stop before the truncated tail matters or any pixel could want a rebase.
    if (!(C <= 1e-4 * A && B <= 0.03 * A)) break;
    const Zn = Math.hypot(orbit.zx[n + 1], orbit.zy[n + 1]);
    if (A > 0.25 * Zn) break;
    best = { n: n + 1, a: [ar, ai], b: [br, bi], c: [cr, ci] };
  }
  return best;
}
