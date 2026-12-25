// Background engine: one instance drives the live preview, one renders jobs.
import { SIZES, makeTimeline, lookAt } from './config.js';
import { fixedToString, scout, surveyDepths } from './scout.js';
import { compose, pulseTimes, scoreEvents } from './music.js';
import { renderScore, wavBlob } from './synth.js';
import { strudelLink, toStrudel } from './strudel.js';
import { resolvePalette } from './palettes.js';
import { Renderer } from './renderer.js';
import { Mp4Writer } from './encode.js';

const MIN_DETAIL = 0.6, MAX_DETAIL = 4;
const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

/** Find the target and write the score. Pure function of the settings. */
function prepare(cfg) {
  const timeline = makeTimeline(cfg);
  const { w, h } = SIZES[cfg.size], aspect = w / h;
  const target = scout({ type: cfg.formula, region: cfg.region, octaves: timeline.octaves, finale: cfg.finale, seed: cfg.seed });
  const levels = surveyDepths(cfg.formula, target.orbit, target.octaves, aspect);
  // Music leans on how intricate the picture is at that moment.
  const rough = levels.map((l) => Math.log(1 + (l.hi - l.lo) / Math.max(1, l.mid)));
  const lo = Math.min(...rough), hi = Math.max(...rough);
  const depthOf = (bar) => {
    const d = timeline.progress((bar * 240) / cfg.bpm) * target.octaves;
    return (rough[Math.round(d)] - lo) / (hi - lo || 1);
  };
  const score = compose(cfg, timeline.bars, { orbit: target.orbit, depthOf });
  const code = toStrudel(score, `Fractal zoom "${cfg.seed}"`);
  const info = {
    seconds: timeline.seconds, bars: timeline.bars, octaves: target.octaves, capped: timeline.capped,
    period: target.period, magnification: target.octaves * Math.log10(2),
    x: fixedToString(target.cx, target.P, target.octaves), y: fixedToString(target.cy, target.P, target.octaves),
    sections: score.sections.map(({ name, bars, energy }) => ({ name, bars, energy })),
    code, link: strudelLink(code),
  };
  return { cfg, timeline, target, levels, score, pulses: pulseTimes(scoreEvents(score)), aspect, info };
}

let renderer = null, scene = null, detail = 1;

function stageFor(sc, w, h) {
  if (!renderer) renderer = new Renderer(new OffscreenCanvas(w, h));
  renderer.canvas.width = w; renderer.canvas.height = h;
  renderer.setScene(sc.target, sc.levels, sc.aspect);
  renderer.setPalette(resolvePalette(sc.cfg.palette, sc.cfg.seed));
}

const platesFor = (sc, depth) => {
  const k = Math.floor(depth), top = Math.ceil(sc.target.octaves);
  const list = [k, k + 1];
  if (sc.cfg.spin) list.unshift(k - 1);
  return list.filter((i) => i >= 0 && i <= top);
};

// ---- Live preview -------------------------------------------------------

const PREVIEW_PIXELS = 640 * 360;
const VISUAL_KEYS = ['palette', 'density', 'cycle', 'relief', 'pulse', 'spin'];
let sceneKey = '';

function preview(cfg) {
  const { size, fps, budget, ...rest } = cfg;
  const shape = SIZES[size].w / SIZES[size].h;
  for (const k of VISUAL_KEYS) delete rest[k];
  const key = JSON.stringify([rest, shape]);
  if (key !== sceneKey) {
    scene = prepare(cfg);
    const h = Math.round(Math.sqrt(PREVIEW_PIXELS / shape) / 2) * 2;
    stageFor(scene, Math.round((h * shape) / 2) * 2, h);
    sceneKey = key; detail = 1;
  } else {
    scene.cfg = cfg;
    renderer.setPalette(resolvePalette(cfg.palette, cfg.seed));
  }
  return scene.info;
}

async function previewFrame(t) {
  const { canvas } = renderer, look = lookAt(t, scene.cfg, scene.timeline, scene.target.octaves, scene.pulses);
  const need = platesFor(scene, look.depth);
  for (const k of need) {
    if (renderer.plates.has(k)) continue;
    const ms = await renderer.renderPlate(k, Math.round(canvas.width * detail), Math.round(canvas.height * detail));
    // Slow GPU: coarser plates keep the preview moving.
    if (ms > 350 && detail > 0.35) detail *= 0.75; else if (ms < 60 && detail < 1.5) detail *= 1.15;
  }
  // Keep a window of plates so scrubbing back and forth stays quick.
  const mid = Math.floor(look.depth);
  if (renderer.plates.size > 48) renderer.dropPlates((k) => Math.abs(k - mid) < 20);
  renderer.drawFrame({ ...look, taps: 2 });
  return createImageBitmap(canvas);
}

// ---- Full render --------------------------------------------------------

async function render(cfg, id) {
  const began = performance.now();
  const say = (stage, done, extra = {}) => postMessage({ type: 'progress', id, stage, done, elapsed: (performance.now() - began) / 1000, ...extra });
  say('Finding a place to dive', 0);
  const sc = prepare(cfg), { timeline, target } = sc;
  say('Composing the soundtrack', 0.005, { info: sc.info });
  const pcm = renderScore(sc.score);
  const wav = wavBlob(pcm);

  const { w, h } = SIZES[cfg.size];
  stageFor(sc, w, h);
  const { gl } = renderer;
  // Largest plate the GPU can hold: texture side limit and about 1.2 GB for four plates.
  const maxDetail = Math.min(MAX_DETAIL, renderer.maxTexture / Math.max(w, h), Math.sqrt(75e6 / (w * h)));

  const frames = Math.round(timeline.seconds * cfg.fps), depths = [];
  for (let i = 0; i < frames; i++) depths.push(timeline.progress(i / cfg.fps) * target.octaves);
  const wanted = new Set(depths.flatMap((d) => platesFor(sc, d)));
  let workLeft = 0;
  for (const k of wanted) workLeft += renderer.plateWork(k, w, h);
  const totalWork = workLeft;

  // Time a few small plates to learn how fast this GPU is.
  say('Timing your graphics card', 0.01);
  const top = Math.ceil(target.octaves), sample = [0.2, 0.55, 0.9].map((f) => Math.round(f * top));
  let units = 0, unitMs = 0;
  for (const k of sample) {
    const f = Math.min(1, 480 / Math.max(w, h));
    const sw = Math.round(w * f), sh = Math.round(h * f);
    unitMs += await renderer.renderPlate(k, sw, sh, breathe);
    units += renderer.plateWork(k, sw, sh);
  }
  renderer.dropPlates(() => false);

  const writer = await Mp4Writer.open({ width: w, height: h, fps: cfg.fps, pcm });
  const budgetMs = cfg.budget * 60000;
  let frameMs = (w * h) / 4e4, lastShot = 0, used = [], platesLeft = wanted.size;

  for (let i = 0; i < frames; i++) {
    const need = platesFor(sc, depths[i]);
    renderer.dropPlates((k) => need.includes(k));
    for (const k of need) {
      if (renderer.plates.has(k)) continue;
      // Spend whatever time is left on sharpness, never on running late.
      const spare = budgetMs * 0.97 - (performance.now() - began) - (frames - i) * frameMs;
      const speed = units / unitMs;
      const s = Math.max(MIN_DETAIL, Math.min(maxDetail, Math.sqrt(Math.max(0, spare * speed) / workLeft)));
      const pw = Math.min(renderer.maxTexture, Math.round(w * s)), ph = Math.min(renderer.maxTexture, Math.round(h * s));
      const ms = await renderer.renderPlate(k, pw, ph, breathe);
      const base = renderer.plateWork(k, w, h);
      // Recent plates count most: shader speed differs between shallow and deep.
      units = units * 0.7 + (base * pw * ph) / (w * h); unitMs = unitMs * 0.7 + ms;
      workLeft = Math.max(1, workLeft - base); platesLeft--; used.push(s);
    }
    const t0 = performance.now();
    const look = lookAt(i / cfg.fps, cfg, timeline, target.octaves, sc.pulses);
    const sharp = used[used.length - 1];
    renderer.drawFrame({ ...look, taps: Math.max(2, Math.min(5, Math.round(sharp) + 1)) });
    await writer.addFrame(renderer.canvas, i);
    if (gl.isContextLost()) throw new Error('The graphics driver reset. Try a lower resolution.');
    frameMs += (performance.now() - t0 - frameMs) * (i < 10 ? 0.3 : 0.05);

    const now = performance.now();
    if (now - lastShot > 400) {
      lastShot = now;
      const scale = Math.min(1, 720 / Math.max(w, h));
      const shot = await createImageBitmap(renderer.canvas, { resizeWidth: Math.round(w * scale), resizeHeight: Math.round(h * scale), resizeQuality: 'medium' });
      const plateEta = platesLeft ? (workLeft * sharp * sharp) / (units / unitMs) : 0;
      const eta = (plateEta + (frames - i) * frameMs) / 1000, elapsed = (now - began) / 1000;
      postMessage({ type: 'progress', id, stage: 'Rendering', done: Math.max(0.01, elapsed / (elapsed + eta)), elapsed, eta,
        frame: i + 1, frames, detail: sharp, at: i / cfg.fps, shot }, [shot]);
      await breathe();
    }
  }
  say('Finishing the file', 0.995);
  const video = await writer.finish();
  renderer.clear();
  postMessage({ type: 'done', id, video, wav, info: sc.info, codecs: writer.codecs,
    detail: used.reduce((a, b) => a + b, 0) / used.length, elapsed: (performance.now() - began) / 1000, work: totalWork });
}

// ---- Messages: handled strictly one at a time ----------------------------

let chain = Promise.resolve();
const handlers = {
  async preview({ cfg, id }) { postMessage({ type: 'scene', id, info: preview(cfg) }); },
  async frame({ t }) {
    if (!scene) return;
    const shot = await previewFrame(t);
    postMessage({ type: 'frame', t, shot }, [shot]);
  },
  async sound({ id }) { if (scene) postMessage({ type: 'sound', id, wav: wavBlob(renderScore(scene.score)) }); },
  async render({ cfg, id }) { await render(cfg, id); },
};
onmessage = ({ data }) => {
  chain = chain.then(() => handlers[data.cmd](data)).catch((e) => {
    sceneKey = '';
    postMessage({ type: 'error', id: data.id, cmd: data.cmd, message: e?.message ?? String(e) });
  });
};
