// Checks the fast perturbation path against plain high-precision iteration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BAILOUT, FORMULAS, escapeTime, seriesSkip, toFixed } from '../src/math.js';
import { scout, START_HALF_HEIGHT } from '../src/scout.js';

function exactEscape(type, cx, cy, P, max) {
  const sh = BigInt(P), k = 2 ** -P;
  let x = 0n, y = 0n;
  for (let n = 1; n <= max; n++) {
    const xx = (x * x) >> sh, yy = (y * y) >> sh, xy = (x * y) >> sh;
    if (type === 'cubic') [x, y] = [((x * (xx - 3n * yy)) >> sh) + cx, ((y * (3n * xx - yy)) >> sh) + cy];
    else {
      const t = type === 'ship' && xy < 0n ? -xy : type === 'tricorn' ? -xy : xy;
      [x, y] = [xx - yy + cx, 2n * t + cy];
    }
    if ((Number(x) * k) ** 2 + (Number(y) * k) ** 2 > BAILOUT) return n;
  }
  return -1;
}

for (const type of Object.keys(FORMULAS)) {
  for (const octaves of [28, 90]) {
    test(`${type} at 2^-${octaves}: perturbation matches exact iteration`, () => {
      const t = scout({ type, region: 'any', octaves, finale: 'mini', seed: 'check' });
      assert.ok(Math.abs(t.octaves - octaves) < octaves * 0.2, `depth ${t.octaves}`);
      let same = 0, total = 0;
      for (const depth of [0.3, 0.7, 1]) {
        const r = START_HALF_HEIGHT * 2 ** (-t.octaves * depth);
        for (let i = 0; i < 40; i++) {
          const dx = Math.cos(i * 2.4) * r * Math.sqrt(i / 40), dy = Math.sin(i * 2.4) * r * Math.sqrt(i / 40);
          const fast = escapeTime(type, t.orbit, true, dx, dy, 4000);
          const exact = (f) => exactEscape(type, t.cx + toFixed(dx * f, t.P), t.cy + toFixed(dy * f, t.P), t.P, 4000);
          const slow = exact(1);
          // Skip chaotic points: ones whose exact answer changes under a 1e-13 nudge.
          if (exact(1 + 1e-13) !== slow || exact(1 - 1e-13) !== slow) continue;
          total++;
          // Smooth value lies within one iteration of the integer count.
          if (fast < 0 ? slow < 0 : slow > 0 && Math.abs(fast - slow) <= 1.01) same++;
        }
      }
      assert.ok(total > 90, `only ${total} stable points`);
      assert.ok(total - same <= 1, `${same}/${total} agree`);
    });
  }
}

test('scouting is repeatable, and other seeds go elsewhere', () => {
  const go = (seed) => scout({ type: 'mandelbrot', region: 'any', octaves: 30, finale: 'mini', seed }).cx;
  assert.equal(go('a'), go('a'));
  assert.notEqual(go('a'), go('b'));
});

test('series skip saves iterations deep down', () => {
  const t = scout({ type: 'mandelbrot', region: 'any', octaves: 60, finale: 'mini', seed: 'skip' });
  assert.ok(seriesSkip('mandelbrot', t.orbit, 2 ** -50, 1e6).n > 50);
});
