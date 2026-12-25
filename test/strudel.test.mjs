// Runs the exported code through the real Strudel engine and checks that it
// plays the same notes, at the same times and settings, as our own synth.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '@strudel/core';
import * as mini from '@strudel/mini';
import { transpiler } from '@strudel/transpiler';
import { compose, fitBars, scoreEvents, STYLES, SCALES } from '../src/music.js';
import { toStrudel, strudelLink } from '../src/strudel.js';

const orbit = { len: 400, zx: [], zy: [] };
for (let i = 0; i < 400; i++) { orbit.zx.push(Math.sin(i * i) * 1.3); orbit.zy.push(Math.cos(i * 7.1)); }

await core.evalScope(core, mini, { setcpm: () => {} });
mini.miniAllStrings();

function config(style, i, extra = {}) {
  return { style, root: (i * 5) % 12, scale: Object.keys(SCALES)[i % 7], bpm: STYLES[style].bpm, busy: 0.6, bright: 0.5,
    space: 0.5, follow: 0.7, layers: { pad: true, bass: true, arp: true, lead: true, drums: true }, seed: `t${i}`, ...extra };
}

Object.keys(STYLES).forEach((style, i) => {
  for (const seconds of [15, 60, 240, 600]) {
    test(`${style}, ${seconds}s: Strudel plays our score`, async () => {
      const cfg = config(style, i + seconds);
      const bars = fitBars(seconds, cfg.bpm);
      const score = compose(cfg, bars, { orbit, depthOf: (b) => b / bars });
      assert.equal(score.sections.reduce((n, s) => n + s.bars, 0), bars);
      const { pattern } = await core.evaluate(toStrudel(score), transpiler);

      const pitch = (v) => (typeof v.note === 'number' ? v.note : core.noteToMidi(v.note));
      const key = (t, id, note) => `${Math.round(t * 960)} ${id} ${note}`;
      const theirs = new Map();
      for (const h of pattern.queryArc(0, bars)) {
        if (!h.hasOnset()) continue;
        const v = h.value, id = v.orbit;
        theirs.set(key(h.whole.begin.valueOf(), `${id}/${v.s}`, v.note === undefined ? '-' : pitch(v)),
          { len: h.whole.duration.valueOf(), v });
      }
      const bar = 240 / score.bpm, orbitOf = { pad: 1, bass: 2, arp: 3, lead: 4, kick: 5, snare: 6, hat: 6 };
      let count = 0;
      for (const e of scoreEvents(score)) {
        for (const n of e.notes ?? ['-']) {
          const k = key(e.time / bar, `${orbitOf[e.id]}/${e.sound}`, n), got = theirs.get(k);
          assert.ok(got, `missing in Strudel: ${k}`);
          count++;
          assert.ok(Math.abs(got.v.gain - e.gain) < 2e-3, `gain ${k}`);
          if (e.notes) assert.ok(Math.abs(got.len - e.dur / bar) < 1e-6, `length ${k}`);
          if (e.lpf) assert.ok(Math.abs(got.v.cutoff - e.lpf) < 0.02 * e.lpf + 1, `lpf ${k}: ${got.v.cutoff} vs ${e.lpf}`);
          if (e.fx.pan !== undefined) assert.ok(Math.abs(got.v.pan - e.pan) < 0.01, `pan ${k}`);
        }
      }
      assert.equal(count, theirs.size, 'no extra notes in Strudel');
      assert.ok(count > 10);
    });
  }
});

test('the share link decodes back to the code', () => {
  const code = '// Séance ♪\nnote("c3")';
  const hash = decodeURIComponent(strudelLink(code).split('#')[1]);
  assert.equal(Buffer.from(hash, 'base64').toString('utf8'), code);
});

test('every layer switched off still gives valid code', async () => {
  const cfg = config('drift', 1, { layers: {} });
  const score = compose(cfg, 8, { orbit, depthOf: () => 0.5 });
  const { pattern } = await core.evaluate(toStrudel(score), transpiler);
  assert.equal(pattern.queryArc(0, 8).length, 0);
});
