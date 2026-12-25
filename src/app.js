// The page: settings, live preview, render queue and exports.
import { DEFAULTS, SIZES, makeTimeline, newSeed } from './config.js';
import { FORMULAS } from './math.js';
import { REGIONS } from './scout.js';
import { PALETTES, resolvePalette } from './palettes.js';
import { ROOTS, SCALES, STYLES } from './music.js';
import { zipBlob } from './zip.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const mmss = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const pct = (v) => `${Math.round(v * 100)}%`;
const labels = (o) => Object.entries(o).map(([k, v]) => [k, v.label]);

// ---- Settings ------------------------------------------------------------

const LENGTHS = [15, 30, 60, 120, 180, 240, 300, 420, 600, 900, 1200];
const FIELDS = [
  ['Zoom', [
    { key: 'formula', name: 'Fractal', type: 'select', options: labels(FORMULAS) },
    { key: 'region', name: 'Where to dive', type: 'select', when: (c) => c.formula === 'mandelbrot',
      options: [['any', 'Let the seed decide'], ...labels(REGIONS.mandelbrot), ['open', 'Anywhere on the edge']] },
    { key: 'seconds', name: 'Length of video and music', type: 'steps', steps: LENGTHS, show: (v, c) => mmss(makeTimeline(c).seconds) },
    { key: 'speed', name: 'Speed', type: 'range', min: 0.1, max: 2, step: 0.05, show: (v) => `doubles every ${(1 / v).toFixed(1)} s` },
    { key: 'direction', name: 'Direction', type: 'seg', options: [['in', 'Dive in'], ['out', 'Pull out']] },
    { key: 'finale', name: 'Destination', type: 'seg', options: [['mini', 'Hidden mini-set'], ['endless', 'Never arrives']] },
    { key: 'spin', name: 'Spin', type: 'range', min: -2, max: 2, step: 0.05, show: (v) => (v ? `${v > 0 ? '+' : ''}${v.toFixed(2)} turns/min` : 'None') },
  ]],
  ['Colour', [
    { key: 'palette', name: 'Palette', type: 'swatch', options: [...labels(PALETTES), ['random', 'From seed']] },
    { key: 'density', name: 'Colour bands', type: 'range', min: 0.25, max: 3, step: 0.05, show: (v) => `${v.toFixed(2)}×` },
    { key: 'cycle', name: 'Colour drift', type: 'range', min: -8, max: 8, step: 0.25, show: (v) => (v ? `${v} cycles/min` : 'Still') },
    { key: 'relief', name: 'Relief', type: 'range', min: 0, max: 1, step: 0.05, show: pct },
    { key: 'pulse', name: 'Flash on the beat', type: 'range', min: 0, max: 1, step: 0.05, show: pct },
  ]],
  ['Music', [
    { key: 'style', name: 'Style', type: 'select', options: labels(STYLES) },
    { key: 'root', name: 'Key', type: 'select', half: true, number: true, options: ROOTS.map((r, i) => [i, r]) },
    { key: 'scale', name: 'Scale', type: 'select', half: true, options: labels(SCALES) },
    { key: 'bpm', name: 'Tempo', type: 'range', min: 50, max: 170, step: 1, show: (v) => `${v} BPM` },
    { key: 'busy', name: 'Busyness', type: 'range', min: 0, max: 1, step: 0.05, show: pct },
    { key: 'bright', name: 'Brightness', type: 'range', min: 0, max: 1, step: 0.05, show: pct },
    { key: 'space', name: 'Echo and room', type: 'range', min: 0, max: 1, step: 0.05, show: pct },
    { key: 'follow', name: 'Follow the fractal', type: 'range', min: 0, max: 1, step: 0.05, show: pct,
      note: 'How much of the melody is read from the orbit at the centre of the zoom.' },
    { key: 'layers', name: 'Layers', type: 'layers', options: [['pad', 'Pads'], ['bass', 'Bass'], ['arp', 'Arp'], ['lead', 'Lead'], ['drums', 'Drums']] },
  ]],
  ['Output', [
    { key: 'size', name: 'Size', type: 'select', options: labels(SIZES) },
    { key: 'fps', name: 'Frames per second', type: 'seg', number: true, options: [[24, '24'], [30, '30'], [60, '60']] },
    { key: 'detail', name: 'Detail', type: 'seg', number: true, options: [[1, 'Draft'], [2, 'Standard'], [3, 'Fine']],
      note: 'Finer detail is smoother in motion and takes longer to render.' },
    { key: 'takes', name: 'Videos to make', type: 'range', min: 1, max: 6, step: 1, show: (v) => (v === 1 ? 'Just this one' : `${v}, each with a new seed`) },
  ]],
];

/** Accept stored or pasted settings only where they are valid. */
function clean(raw) {
  const cfg = { takes: 1, ...structuredClone(DEFAULTS) };
  if (!raw || typeof raw !== 'object') return cfg;
  if (typeof raw.seed === 'string' && raw.seed.trim()) cfg.seed = raw.seed.slice(0, 60);
  for (const [, fields] of FIELDS) {
    for (const f of fields) {
      const v = raw[f.key];
      if (f.type === 'range' && Number.isFinite(v)) cfg[f.key] = Math.min(f.max, Math.max(f.min, v));
      else if (f.type === 'steps' && f.steps.includes(v)) cfg[f.key] = v;
      else if (f.type === 'layers' && v) for (const [k] of f.options) cfg.layers[k] = Boolean(v[k]);
      else if (f.options?.some(([k]) => k === v)) cfg[f.key] = v;
    }
  }
  return cfg;
}
const STORE = 'fractal-gen/settings-2', OLD_STORE = 'fractal-gen/settings';
const load = () => {
  try {
    const now = localStorage.getItem(STORE);
    if (now) return JSON.parse(now);
    // First version: keep the look and sound, take the new 10-minute length and pace.
    const { seconds, speed, budget, ...rest } = JSON.parse(localStorage.getItem(OLD_STORE)) ?? {};
    return rest;
  } catch { return null; }
};
let cfg = clean(load());
const history = [];

const refreshers = [];
function buildField(f) {
  const out = el('output');
  const id = `f-${f.key}`;
  const box = el('div', { className: 'f' });
  const set = (v) => update({ [f.key]: v });
  if (f.type === 'select') {
    const s = el('select', { id }, ...f.options.map(([v, t]) => el('option', { value: v, textContent: t })));
    s.onchange = () => set(f.number ? Number(s.value) : s.value);
    box.append(el('label', { htmlFor: id, textContent: f.name }), s);
    refreshers.push(() => { s.value = cfg[f.key]; });
  } else if (f.type === 'range' || f.type === 'steps') {
    const steps = f.type === 'steps';
    const r = el('input', { type: 'range', id, className: 's', min: steps ? 0 : f.min, max: steps ? f.steps.length - 1 : f.max, step: steps ? 1 : f.step });
    r.oninput = () => set(steps ? f.steps[r.value] : Number(r.value));
    box.append(el('label', { htmlFor: id }, f.name, out), r);
    refreshers.push(() => {
      r.value = steps ? f.steps.indexOf(cfg[f.key]) : cfg[f.key];
      out.textContent = f.show(cfg[f.key], cfg);
      r.setAttribute('aria-valuetext', out.textContent);
    });
  } else {
    const many = f.type === 'layers';
    const wrap = el('div', { className: { seg: 'seg', swatch: 'sw', layers: 'tog' }[f.type] });
    wrap.setAttribute('role', many ? 'group' : 'radiogroup'); wrap.setAttribute('aria-label', f.name);
    for (const [v, t] of f.options) {
      const i = el('input', { type: many ? 'checkbox' : 'radio', name: id, id: `${id}-${v}`, value: v });
      const l = el('label', {}, i);
      if (f.type === 'swatch') {
        const strip = el('i');
        l.append(strip);
        refreshers.push(() => {
          const { stops } = resolvePalette(v, cfg.seed), c = [...stops, stops[0]].map((s) => `rgb(${s.map((x) => Math.round(x * 255))})`);
          strip.style.background = `linear-gradient(90deg,${c})`;
        });
      }
      l.append(t);
      i.onchange = () => set(many ? { ...cfg.layers, [v]: i.checked } : f.number ? Number(v) : v);
      refreshers.push(() => { i.checked = many ? cfg.layers[v] : cfg[f.key] === v; });
      wrap.append(l);
    }
    box.append(el('div', { className: 'name', textContent: f.name }), wrap);
  }
  if (f.note) box.append(el('small', { textContent: f.note }));
  if (f.when) refreshers.push(() => { box.hidden = !f.when(cfg); });
  return box;
}
for (const [title, fields] of FIELDS) {
  const set = el('fieldset', {}, el('legend', { textContent: title }));
  const halves = el('div', { className: 'two' });
  for (const f of fields) {
    if (f.half) { if (!halves.isConnected && !halves.parentNode) set.append(halves); halves.append(buildField(f)); } else set.append(buildField(f));
  }
  $('groups').append(set);
}

function update(patch, { remember = false } = {}) {
  if (remember) { history.push(structuredClone(cfg)); if (history.length > 50) history.shift(); }
  const next = { ...cfg, ...patch };
  // A new style brings its own tempo and scale unless they were set together.
  if (patch.style && patch.style !== cfg.style && patch.bpm === undefined) {
    next.bpm = STYLES[patch.style].bpm; next.scale = STYLES[patch.style].scale;
  }
  cfg = clean(next);
  try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch { /* private mode */ }
  paintSettings();
  queuePreview();
}

function paintSettings() {
  for (const r of refreshers) r();
  if (document.activeElement !== $('seed')) $('seed').value = cfg.seed;
  $('undo').disabled = !history.length;
  const t = makeTimeline(cfg), many = cfg.takes > 1;
  $('generate').textContent = many ? `Generate ${cfg.takes} videos` : 'Generate';
  $('plan').textContent = `${many ? 'Each: ' : ''}${mmss(t.seconds)} of video and music at ${SIZES[cfg.size].label}. Rendering time depends on your graphics card; an estimate appears once it starts.${t.capped ? ' The zoom will run slower than set, because this fractal has reached its depth limit.' : ''}`;
}

const roll = (lo, hi, step) => Math.round((lo + Math.random() * (hi - lo)) / step) * step;
const from = (o) => { const k = Object.keys(o); return k[Math.floor(Math.random() * k.length)]; };
$('surprise').onclick = () => {
  const style = from(STYLES);
  update({
    seed: newSeed(), formula: Math.random() < 0.6 ? 'mandelbrot' : from(FORMULAS), region: 'any',
    speed: roll(0.2, 0.35, 0.05), spin: roll(-0.8, 0.8, 0.05),
    palette: Math.random() < 0.35 ? 'random' : from(PALETTES), density: roll(0.6, 1.8, 0.05),
    cycle: roll(-4, 4, 0.25), relief: roll(0.2, 0.9, 0.05), pulse: roll(0.2, 0.8, 0.05),
    style, bpm: Math.round(STYLES[style].bpm * (0.94 + Math.random() * 0.12)), scale: Math.random() < 0.6 ? STYLES[style].scale : from(SCALES),
    root: Math.floor(Math.random() * 12), busy: roll(0.25, 0.8, 0.05), bright: roll(0.3, 0.75, 0.05), space: roll(0.25, 0.85, 0.05),
  }, { remember: true });
};
$('reseed').onclick = () => update({ seed: newSeed() }, { remember: true });
$('undo').onclick = () => { if (history.length) { const old = history.pop(); cfg = old; update({}); } };
$('seed').oninput = () => { if ($('seed').value.trim()) update({ seed: $('seed').value.trim() }); };
$('seed').onblur = paintSettings;

// ---- Live preview ----------------------------------------------------------

const view = $('view'), ctx = view.getContext('2d');
const audio = new Audio();
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let scene = null, playing = !still, time = 90, lastTick = 0, waiting = false, dirty = true;
let previewId = 0, previewTimer = 0, soundOn = false, soundId = -1, active = null;
let previewer = startPreviewer();

function startPreviewer() {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }) => {
    if (data.type === 'scene' && data.id === previewId) {
      scene = data.info; dirty = true;
      time = Math.min(time, scene.seconds - 0.1);
      say(''); paintScene();
      if (soundOn && soundId !== data.id) loadSound();
    } else if (data.type === 'frame') {
      waiting = false;
      if (!watching()) paintShot(data.shot); else data.shot.close();
    } else if (data.type === 'sound' && data.id === previewId) {
      URL.revokeObjectURL(audio.src); audio.src = URL.createObjectURL(data.wav);
      soundId = data.id;
      if (soundOn) { audio.currentTime = time; if (playing) startAudio(); say(''); }
    } else if (data.type === 'error' && (data.id === undefined || data.id === previewId)) {
      waiting = false; scene = data.cmd === 'preview' ? null : scene; say(data.message);
    }
  };
  w.onerror = (e) => { waiting = false; say(`The preview could not start: ${e.message ?? 'worker failed to load'}`); };
  return w;
}
const say = (text) => { $('status').textContent = text; };
const watching = () => active && !playing;

function queuePreview() {
  clearTimeout(previewTimer);
  const id = ++previewId;
  previewTimer = setTimeout(() => {
    if (!active) say('Finding a place to dive…');
    if (!sameMusic()) { audio.pause(); }
    previewer.postMessage({ cmd: 'preview', cfg, id });
  }, 250);
}
// Colour tweaks do not touch the soundtrack, so it can keep playing.
let musicKey = '';
function sameMusic() {
  const { palette, density, cycle, relief, pulse, spin, fps, detail, takes, size, ...rest } = cfg;
  const key = JSON.stringify([rest, SIZES[size].w / SIZES[size].h]), same = key === musicKey;
  musicKey = key;
  if (same && soundId >= 0) soundId = previewId;
  return same;
}

function paintShot(shot) {
  if (view.width !== shot.width || view.height !== shot.height) { view.width = shot.width; view.height = shot.height; }
  ctx.drawImage(shot, 0, 0); shot.close();
}
function paintScene() {
  $('facts').textContent = `Magnified 10${sup(scene.magnification)} times over ${scene.bars} bars`;
  const groups = []; // neighbouring parts of one section share a block
  for (const s of scene.sections) {
    const last = groups[groups.length - 1];
    if (last?.name === s.name) { last.bars += s.bars; last.energy = Math.max(last.energy, s.energy); } else groups.push({ ...s });
  }
  $('sections').replaceChildren(...groups.map((s) => {
    const d = el('div', { textContent: s.bars / scene.bars > 0.045 ? s.name : '' });
    d.style.flex = `${s.bars} 1 0`; d.style.height = `${28 + s.energy * 72}%`;
    return d;
  }));
  $('code').textContent = scene.code; $('opencode').href = scene.link;
}
const sup = (n) => String(Math.max(0, Math.round(n))).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
const startAudio = () => audio.play().catch(() => { soundOn = false; paintTransport(); });

function paintTransport() {
  $('play').textContent = playing ? 'Pause' : 'Play';
  $('play').setAttribute('aria-label', playing ? 'Pause preview' : 'Play preview');
  $('sound').textContent = soundOn ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', soundOn);
}
function setPlaying(on) {
  playing = on; dirty = true;
  if (on && soundOn && soundId === previewId) { audio.currentTime = time; startAudio(); } else audio.pause();
  paintTransport();
}
$('play').onclick = () => setPlaying(!playing);
function loadSound() { say('Rendering the soundtrack…'); previewer.postMessage({ cmd: 'sound', id: previewId }); }
$('sound').onclick = () => {
  soundOn = !soundOn;
  if (!soundOn) audio.pause();
  else if (soundId === previewId) { audio.currentTime = time; if (playing) startAudio(); } else if (scene) loadSound();
  paintTransport();
};
$('scrub').oninput = () => {
  if (!scene) return;
  time = ($('scrub').value / 1000) * scene.seconds; dirty = true;
  if (soundOn) audio.currentTime = time;
};
audio.onended = () => { time = 0; if (playing && soundOn) { audio.currentTime = 0; startAudio(); } };

function tick(now) {
  const dt = Math.min(0.1, (now - lastTick) / 1000); lastTick = now;
  if (scene) {
    if (playing) {
      time = soundOn && !audio.paused ? audio.currentTime : time + dt;
      if (time >= scene.seconds) time = 0;
    }
    if (!watching() && !waiting && (playing || dirty)) { waiting = true; dirty = false; previewer.postMessage({ cmd: 'frame', t: time }); }
    $('scrub').value = (time / scene.seconds) * 1000;
    $('scrub').setAttribute('aria-valuetext', mmss(time));
    $('clock').textContent = `${mmss(time)} / ${mmss(scene.seconds)}`;
  }
  requestAnimationFrame(tick);
}

async function copy(text, button) {
  const was = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = 'Copy failed'; }
  setTimeout(() => { button.textContent = was; }, 1500);
}
$('copycode').onclick = () => scene && copy(scene.code, $('copycode'));

// ---- Saving files ------------------------------------------------------------

let hosted = null; // set when the page runs inside claude.ai, which has its own save dialog
window.claude?.use?.('downloads')?.then((d) => { hosted = d; }).catch(() => {});

async function save(name, blob, note) {
  note.textContent = '';
  if (window.claude?.use) {
    if (!hosted) { note.textContent = 'Saving files is not available in this view.'; return; }
    // The host only accepts some file types.
    const ext = name.split('.').pop();
    if (ext === 'js') name = name.replace(/\.js$/, '.txt');
    if (ext === 'wav') { note.textContent = 'Packing the WAV…'; blob = await zipBlob(name, blob); name = name.replace(/\.wav$/, '.zip'); note.textContent = ''; }
    try { await hosted.save({ filename: name, data: blob }); } catch (e) { if (e.code !== 'declined') note.textContent = `Could not save the file (${e.code ?? e.message}).`; }
    return;
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// ---- Render queue ----------------------------------------------------------------

const jobs = [];
let nextJob = 1, wake = null;

$('panel').onsubmit = (e) => {
  e.preventDefault();
  for (let i = 0; i < cfg.takes; i++) addJob({ ...structuredClone(cfg), takes: 1, seed: i ? newSeed() : cfg.seed });
};

function addJob(settings) {
  const job = { id: nextJob++, cfg: settings, state: 'waiting' };
  job.bar = el('i'); job.line = el('p', { textContent: 'Waiting for its turn.' });
  job.cancel = el('button', { type: 'button', textContent: 'Remove', onclick: () => stopJob(job) });
  job.node = el('article', { className: 'job wait' }, el('div', {},
    el('h3', { textContent: settings.seed }), job.line,
    el('div', { className: 'bar' }, job.bar), el('div', { className: 'row' }, job.cancel)));
  jobs.push(job); $('jobs').prepend(job.node); $('empty').hidden = true;
  runNext();
}

function runNext() {
  if (active) return;
  const job = jobs.find((j) => j.state === 'waiting');
  if (!job) { wake?.release?.().catch(() => {}); wake = null; say(''); dirty = true; return; }
  active = job; job.state = 'running'; job.cancel.textContent = 'Cancel';
  setPlaying(false); // leave the graphics card to the render
  navigator.wakeLock?.request('screen').then((w) => { wake = w; if (!active) w.release(); }).catch(() => {});
  job.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  job.worker.onmessage = ({ data }) => onJob(job, data);
  job.worker.onerror = (e) => failJob(job, e.message ?? 'The render stopped unexpectedly.');
  job.worker.postMessage({ cmd: 'render', cfg: job.cfg, id: job.id });
}

function onJob(job, m) {
  if (m.type === 'progress') {
    job.bar.style.width = `${(m.done * 100).toFixed(1)}%`;
    const left = m.eta === undefined ? '' : m.eta > 90 ? `, about ${Math.round(m.eta / 60)} min left` : `, about ${Math.max(1, Math.round(m.eta))} s left`;
    job.line.textContent = m.frames ? `Frame ${m.frame} of ${m.frames}${left}` : `${m.stage}…`;
    if (watching()) {
      say(m.frames ? `Rendering ${job.cfg.seed}: ${Math.floor(m.done * 100)}%` : `${m.stage}…`);
      if (m.shot) paintShot(m.shot);
    } else m.shot?.close();
    document.title = `${Math.floor(m.done * 100)}% · Fractal zoom generator`;
  } else if (m.type === 'done') {
    job.state = 'done'; finishJob(job, m); endJob(job);
  } else if (m.type === 'error') failJob(job, m.message);
}
function endJob(job) {
  job.worker?.terminate(); job.worker = null;
  if (active === job) active = null;
  document.title = 'Fractal zoom generator';
  runNext();
}
function failJob(job, message) {
  job.state = 'failed'; job.line.textContent = message; job.line.className = 'err'; job.bar.parentNode.remove();
  job.cancel.textContent = 'Remove'; job.cancel.onclick = () => job.node.remove();
  endJob(job);
}
function stopJob(job) {
  job.state = 'gone'; job.node.remove();
  if (active === job) endJob(job);
}

function finishJob(job, m) {
  const name = `fractal-${job.cfg.seed.replace(/[^\w-]+/g, '-')}`, note = el('p', { className: 'err' });
  const { info } = m, size = SIZES[job.cfg.size];
  const video = el('video', { src: URL.createObjectURL(m.video), controls: true, playsInline: true, loop: true, preload: 'auto' });
  const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
  const facts = `${mmss(info.seconds)}, ${size.w} × ${size.h} at ${job.cfg.fps} fps, ${(m.video.size / 1e6).toFixed(0)} MB. Rendered in ${mmss(m.elapsed)}.`;
  const copyBtn = btn('Copy Strudel code', () => copy(info.code, copyBtn));
  const recipe = btn('Copy settings', () => copy(JSON.stringify({ ...job.cfg, centre: [info.x, info.y] }, null, 2), recipe));
  job.node.className = 'job';
  job.node.replaceChildren(video, el('div', {},
    el('h3', { textContent: job.cfg.seed }), el('p', { textContent: facts }),
    el('p', { textContent: `${STYLES[job.cfg.style].label}, ${ROOTS[job.cfg.root]} ${SCALES[job.cfg.scale].label.toLowerCase()}, ${job.cfg.bpm} BPM. ${FORMULAS[job.cfg.formula].label}, magnified 10${sup(info.magnification)} times.` }),
    ...(m.codecs.audio ? [] : [el('p', { className: 'err', textContent: 'This browser cannot encode audio, so the video is silent. Save the WAV and add it in an editor.' })]),
    el('div', { className: 'row' },
      btn('Save video', () => save(`${name}.mp4`, m.video, note), 'main'),
      btn('Save audio (WAV)', () => save(`${name}.wav`, m.wav, note))),
    el('div', { className: 'row' },
      el('a', { className: 'link', href: info.link, target: '_blank', rel: 'noopener', textContent: 'Open in Strudel' }), copyBtn,
      btn('Save Strudel file', () => save(`${name}.strudel.js`, new Blob([info.code], { type: 'text/javascript' }), note))),
    el('div', { className: 'row' },
      btn('Use these settings', () => { update({ ...job.cfg }, { remember: true }); scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' }); }), recipe), note));
}

addEventListener('beforeunload', (e) => { if (jobs.some((j) => ['running', 'waiting', 'done'].includes(j.state))) e.preventDefault(); });

paintSettings(); paintTransport(); queuePreview();
requestAnimationFrame(tick);
