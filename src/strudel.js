// Writes the score as readable Strudel code (https://strudel.cc).
const NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const noteName = (m) => `${NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
const num = (v) => String(Number(v.toFixed(3)));

/** One bar as mini-notation, on the coarsest grid that holds every event. */
function barToMini(events, name) {
  if (!events.length) return '~';
  const word = (ev) => (ev.notes ? (ev.notes.length > 1 ? `[${ev.notes.map(noteName).join(',')}]` : noteName(ev.notes[0])) : name);
  const unit = [16, 8, 4, 2, 1].find((u) => events.every((e) => e.step % u === 0 && e.len % u === 0)) ?? 1;
  const tokens = [];
  const push = (w, len) => tokens.push(len === 1 ? w : `${w}@${len}`);
  let pos = 0;
  for (const ev of events) {
    if (ev.step > pos) push('~', (ev.step - pos) / unit);
    push(word(ev), ev.len / unit);
    pos = ev.step + ev.len;
  }
  if (pos < 16) push('~', (16 - pos) / unit);
  if (tokens.length === 1) return word(events[0]);
  if (tokens.length > 2 && tokens.every((t) => t === tokens[0])) return `${tokens[0]}*${tokens.length}`;
  return tokens.join(' ');
}

function layerToCode(layer, sec) {
  const { fx } = layer;
  const drum = !layer.bars.some((b) => b.some((e) => e.notes));
  const minis = layer.bars.map((b) => barToMini(b, layer.sound));
  const same = minis.every((m) => m === minis[0]);
  const text = same ? minis[0]
    : `<\n      ${minis.map((m) => `[${m}]`).join('\n      ')}\n    >`;
  const q = same ? '"' : '`';
  const calls = [drum ? `s(${q}${text}${q}).bank("RolandTR909")` : `note(${q}${text}${q}).s("${layer.sound}")`];
  const env = ['attack', 'decay', 'sustain', 'release'].filter((k) => fx[k] !== undefined).map((k) => `.${k}(${num(fx[k])})`).join('');
  if (env) calls.push(env);
  if (fx.fm) calls.push(`.fm(${num(fx.fm)}).fmh(${num(fx.fmh)})`);
  if (fx.lpf) {
    const f = typeof fx.lpf === 'object' ? `saw.range(${fx.lpf.from}, ${fx.lpf.to}).slow(${sec.bars})` : fx.lpf;
    calls.push(`.lpf(${f})${fx.lpenv ? `.lpenv(${num(fx.lpenv)}).lpdecay(${num(fx.lpdecay)}).lpsustain(0)` : ''}`);
  }
  let mix = fx.accents ? `.gain("[${fx.accents.map((a) => num(a * fx.gain)).join(' ')}]*4")` : `.gain(${num(fx.gain)})`;
  if (fx.pan !== undefined) mix += typeof fx.pan === 'object' ? `.pan(sine.range(0.2, 0.8).slow(${fx.pan.slow}))` : `.pan(${num(fx.pan)})`;
  calls.push(mix);
  if (fx.delay) calls.push(`.delay(${num(fx.delay)}).delaytime(${num(fx.delaytime)}).delayfeedback(${num(fx.delayfeedback)})`);
  calls.push(`${fx.room ? `.room(${num(fx.room)}).roomsize(${num(fx.roomsize)})` : ''}.orbit(${layer.orbit})`);
  return `  // ${layer.id}\n  ${calls.join('\n    ')}`;
}

export function toStrudel(score, title = 'Fractal zoom') {
  const seen = {}, defs = [], order = [];
  for (const sec of score.sections) {
    const body = sec.layers.map((l) => layerToCode(l, sec)).join(',\n');
    const n = (seen[sec.name] = (seen[sec.name] ?? 0) + 1);
    const id = `${sec.name === 'break' ? 'drop' : sec.name}${n}`; // "break" is reserved in JS
    defs.push(`const ${id} = ${body ? `stack(\n${body}\n)` : 'silence'}`);
    order.push(`  [${sec.bars}, ${id}],`);
  }
  return `// ${title.replace(/\s+/g, ' ')}
// ${score.style}, ${score.root} ${score.scale.toLowerCase()}, ${score.bpm} BPM, ${score.bars} bars
// Paste into https://strudel.cc and press play. One cycle is one bar.

setcpm(${num(score.bpm)}/4)

${defs.join('\n\n')}

arrange(
${order.join('\n')}
)
`;
}

/** Link that opens the code in the Strudel editor. */
export function strudelLink(code) {
  let bin = '';
  for (const b of new TextEncoder().encode(code)) bin += String.fromCharCode(b);
  return `https://strudel.cc/#${encodeURIComponent(btoa(bin))}`;
}
