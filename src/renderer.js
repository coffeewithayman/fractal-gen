// WebGL2 renderer. Each octave of depth is computed once as a "plate" of escape
// values; video frames are cheap recolourings that slide between plates.
import { FORMULAS, BAILOUT, seriesSkip } from './math.js';
import { START_HALF_HEIGHT } from './scout.js';
import { paletteRow } from './palettes.js';

const REF_WIDTH = 2048;
const KNOTS = 48;

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

// Offsets are w * 2^e with w near 1, so 32-bit floats survive any depth we allow.
const plateShader = (type) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uRef;
uniform int uLen, uMax, uDcExp, uSkip, uSkipExp;
uniform vec2 uSize, uSpan, uA, uB, uC;
uniform float uKn[${KNOTS}], uKg[${KNOTS}];
uniform int uKnots;
out highp uint o;
vec2 cmul(vec2 a, vec2 b){ return vec2(a.x*b.x - a.y*b.y, a.x*b.y + a.y*b.x); }
vec2 ref(int m){ return texelFetch(uRef, ivec2(m & ${REF_WIDTH - 1}, m >> ${Math.log2(REF_WIDTH)}), 0).xy; }
float p2(int e){ return e < -126 ? 0.0 : exp2(float(e)); }
float tone(float n){
  int a = 0, b = uKnots - 1;
  if (n <= uKn[0]) return uKg[0] - (uKn[0]-n) * (uKg[1]-uKg[0]) / (uKn[1]-uKn[0]);
  if (n >= uKn[b]) return uKg[b] + (n-uKn[b]) * (uKg[b]-uKg[b-1]) / (uKn[b]-uKn[b-1]);
  while (b - a > 1) { int c = (a+b)/2; if (uKn[c] <= n) a = c; else b = c; }
  return mix(uKg[a], uKg[b], (n-uKn[a]) / (uKn[b]-uKn[a]));
}
void main(){
  vec2 d = (gl_FragCoord.xy / uSize * 2.0 - 1.0) * uSpan;
  int e = uDcExp, m = 0, n = 0;
  vec2 w = vec2(0.0);
  if (uSkip > 0) {
    vec2 dd = cmul(d, d);
    w = cmul(uA, d) + cmul(uB, dd) + cmul(uC, cmul(dd, d));
    e = uSkipExp; m = uSkip; n = uSkip;
  }
  float S = p2(e), T = p2(uDcExp - e);
  vec2 Z = ref(m), saved = vec2(9.0);
  int visits = 0, nextSave = 1;
  float res = -1.0;
  for (; n < uMax; ) {
    vec2 dz = w * S;
    ${type === 'cubic' ? 'w = cmul(w, 3.0*(cmul(Z,Z) + cmul(Z,dz)) + cmul(dz,dz));'
      : type === 'mandelbrot' ? 'w = cmul(w, 2.0*Z + dz);'
      : `float q = Z.x*w.y + w.x*Z.y + dz.x*w.y;
    w.x = (2.0*Z.x + dz.x)*w.x - (2.0*Z.y + dz.y)*w.y;
    ${type === 'tricorn' ? 'w.y = -2.0*q;' : `float c = Z.x*Z.y * p2(min(-e, 100));
    w.y = 2.0 * (c >= 0.0 ? (c+q >= 0.0 ? q : -2.0*c - q) : (c+q > 0.0 ? 2.0*c + q : -q));`}`}
    w += d * T;
    n++; m++;
    if (m == uLen) { m = 0; Z = vec2(0.0); } else Z = ref(m);
    float big = max(abs(w.x), abs(w.y));
    if (big > 1e5 || (big < 1e-5 && big > 0.0)) {
      int k = int(floor(log2(big)));
      w *= exp2(float(-k)); e += k; S = p2(e); T = p2(uDcExp - e);
    }
    vec2 z = Z + w * S;
    float r = dot(z, z);
    if (r > ${BAILOUT.toFixed(1)}) {
      res = float(n) + 1.0 - log(log(r) / ${Math.log(BAILOUT).toFixed(8)}) / ${Math.log(FORMULAS[type].degree).toFixed(8)};
      break;
    }
    if (m > 0 && max(abs(z.x), abs(z.y)) < max(abs(w.x), abs(w.y)) * S) {
      w = z * exp2(float(-e)); m = 0; Z = vec2(0.0);
    }
    if (m == 0) {
      vec2 v = w * S;
      if (abs(v.x-saved.x) + abs(v.y-saved.y) <= 2e-6 * (abs(v.x)+abs(v.y))) break;
      if (++visits == nextSave) { saved = v; nextSave *= 2; }
    }
  }
  o = floatBitsToUint(res < 0.0 ? -1e9 : tone(res));
}`;

const FRAME = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D; precision highp sampler2D;
uniform usampler2D uP0, uP1, uP2;   // plates k-1, k, k+1
uniform bvec3 uHas;
uniform sampler2D uPalette;
uniform vec2 uRes, uRot;
uniform float uFlip, uScale, uDensity, uPhase, uRelief, uPulse, uFade, uAspect;
uniform int uTaps;
uniform vec3 uInside;
out vec4 o;
float grab(int lv, vec2 q){
  vec2 u = q / vec2(uAspect, 1.0) * 0.5 + 0.5;
  if (lv == 0) { ivec2 s = textureSize(uP0,0); return uintBitsToFloat(texelFetch(uP0, clamp(ivec2(u*vec2(s)), ivec2(0), s-1), 0).r); }
  if (lv == 1) { ivec2 s = textureSize(uP1,0); return uintBitsToFloat(texelFetch(uP1, clamp(ivec2(u*vec2(s)), ivec2(0), s-1), 0).r); }
  ivec2 s = textureSize(uP2,0); return uintBitsToFloat(texelFetch(uP2, clamp(ivec2(u*vec2(s)), ivec2(0), s-1), 0).r);
}
void main(){
  vec2 p = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  p.y *= uFlip;
  float px = 2.0 / uRes.y * uScale;
  mat2 R = mat2(uRot.x, uRot.y, -uRot.y, uRot.x);
  vec2 q = R * p * uScale;
  vec2 a = abs(q) / vec2(uAspect, 1.0) + px;
  float edge = max(a.x, a.y);
  int lv = 1; float mag = 1.0;
  if (uHas.z && edge < 0.5) { lv = 2; mag = 2.0; }
  else if ((edge > 1.0 || !uHas.y) && uHas.x) { lv = 0; mag = 0.5; }
  // Where a plate is coarser than the screen, spread the taps over its texels: soft beats blocky.
  float texel = 2.0 / float(lv == 0 ? textureSize(uP0,0).y : lv == 1 ? textureSize(uP1,0).y : textureSize(uP2,0).y) / mag;
  float foot = max(px, texel);
  vec3 sum = vec3(0.0); vec2 grad = vec2(0.0); float mean = 0.0, seen = 0.0;
  float N = float(uTaps);
  float vals[36]; int c = 0;
  for (int j = 0; j < uTaps; j++) for (int i = 0; i < uTaps; i++) {
    vec2 off = (vec2(i, j) + 0.5) / N - 0.5;
    float g = grab(lv, (q + R * off * foot) * mag);
    vals[c++] = g;
    if (g > -1e8) {
      vec3 s = texture(uPalette, vec2(g * uDensity + uPhase, 0.5)).rgb;
      sum += s * s; mean += g; seen += 1.0;
    } else sum += uInside * uInside;
  }
  vec3 col = sum / float(c);
  if (uRelief > 0.0 && seen > 0.0) {
    mean /= seen; c = 0;
    for (int j = 0; j < uTaps; j++) for (int i = 0; i < uTaps; i++) {
      float g = vals[c++];
      if (g > -1e8) grad += (g - mean) * ((vec2(i, j) + 0.5) / N - 0.5);
    }
    // Screen-space slope, compressed so chaotic areas do not turn to noise.
    vec2 sl = grad / seen * 12.0 * (px / foot) * uRes.y / 60.0 * uDensity;
    sl /= 1.0 + length(sl);
    float light = dot(vec3(-sl, 0.75), normalize(vec3(-0.6, 0.7, 0.75))) / 0.75 / 0.63;
    col *= mix(1.0, clamp(light, 0.25, 1.9), uRelief * seen / float(uTaps*uTaps));
  }
  col *= 1.0 + uPulse * 0.55;
  col = col / (1.0 + max(max(col.r, max(col.g, col.b)) - 1.0, 0.0));
  float v = 1.0 - 0.22 * dot(p, p) / (1.0 + uAspect * uAspect);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  o = vec4(sqrt(max(col, 0.0)) * v * uFade + grain / 255.0, 1.0); // dither hides 8-bit steps
}`;

/** Monotone map from escape time to colour position, even at every depth. */
export function toneKnots(levels) {
  const pts = levels.map((l) => ({ n: l.mid, s: Math.max(l.hi - l.lo, l.mid * 0.02, 1.5) }));
  pts.push({ n: levels[0].lo, s: 4 }, { n: levels[levels.length - 1].top * 1.2, s: pts[pts.length - 1].s * 2 });
  pts.sort((a, b) => a.n - b.n);
  const lo = Math.log(Math.max(1, pts[0].n)), hi = Math.log(pts[pts.length - 1].n + 2);
  const n = [], g = [];
  let acc = 0, prev = 0;
  for (let i = 0; i < KNOTS; i++) {
    const v = Math.exp(lo + ((hi - lo) * i) / (KNOTS - 1));
    // Smoothed log-spread around this escape time.
    let sum = 0, wt = 0;
    for (const p of pts) {
      const w = Math.exp(-(((Math.log(p.n) - Math.log(v)) / 0.35) ** 2)) + 1e-9;
      sum += w * Math.log(p.s); wt += w;
    }
    const slope = 1 / Math.exp(sum / wt);
    if (i) acc += ((slope + prev) / 2) * (v - n[i - 1]);
    n.push(v); g.push(acc); prev = slope;
  }
  return { n, g };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false,
      preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL2, which the renderer needs.');
    this.gl = gl;
    this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.fbo = gl.createFramebuffer();
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.frameProg = this.program(FRAME);
    this.plateProgs = {};
    this.plates = new Map();
    this.tileCost = 4e7; // work units per draw, tuned to ~60 ms
  }

  program(frag) {
    const gl = this.gl, prog = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.isContextLost() ? 'The graphics driver reset. Try a lower resolution.' : `Shader link: ${gl.getProgramInfoLog(prog)}`);
    }
    const loc = {};
    return { prog, at: (name) => (loc[name] ??= gl.getUniformLocation(prog, name)) };
  }

  texture(unit) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  setScene(target, levels, aspect) {
    const gl = this.gl;
    this.clear();
    Object.assign(this, { target, levels, aspect });
    const { orbit } = target;
    if (this.refTex) gl.deleteTexture(this.refTex);
    this.refTex = this.texture(0);
    const h = Math.ceil(orbit.len / REF_WIDTH), data = new Float32Array(REF_WIDTH * h * 2);
    for (let i = 0; i < orbit.len; i++) { data[i * 2] = orbit.zx[i]; data[i * 2 + 1] = orbit.zy[i]; }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, REF_WIDTH, h, 0, gl.RG, gl.FLOAT, data);
    this.knots = toneKnots(levels);
    this.plateProgs[target.type] ??= this.program(plateShader(target.type));
  }

  setPalette(palette) {
    const gl = this.gl;
    if (this.palTex) gl.deleteTexture(this.palTex);
    this.palTex = this.texture(1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1024, 1, 0, gl.RGBA, gl.FLOAT, paletteRow(palette));
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    this.inside = palette.inside;
  }

  /** Estimated work of plate k at one sample per pixel of a w*h frame. */
  plateWork(k, w, h) { return w * h * (this.levels[k].work - this.skipFor(k).n * 0.95 + 20); }

  skipFor(k) {
    const { type, orbit } = this.target;
    this.skips ??= new Map();
    if (!this.skips.has(k)) {
      const radius = START_HALF_HEIGHT * 2 ** -k * Math.hypot(this.aspect, 1);
      // Never skip past the quickest escapes.
      this.skips.set(k, seriesSkip(type, orbit, radius, Math.floor(this.levels[k].lo * 0.7)));
    }
    return this.skips.get(k);
  }

  /** Compute plate k. `pause` is awaited between tiles so the GPU stays usable. */
  async renderPlate(k, width, height, pause = async () => {}) {
    const gl = this.gl, { type, orbit } = this.target, lvl = this.levels[k];
    const started = performance.now();
    const tex = this.texture(2);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, width, height);
    const { prog, at } = this.plateProgs[type];
    const skip = this.skipFor(k);
    const radius = START_HALF_HEIGHT * 2 ** -k;
    const norm = Math.hypot(this.aspect, 1); // series is expressed for |d| <= 1
    const dcExp = Math.floor(Math.log2(radius));
    const m = radius / 2 ** dcExp;
    const bind = () => {
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.refTex);
      gl.uniform1i(at('uRef'), 0);
      gl.uniform1i(at('uLen'), orbit.len); gl.uniform1i(at('uMax'), lvl.maxIter);
      gl.uniform1i(at('uDcExp'), dcExp);
      gl.uniform2f(at('uSize'), width, height); gl.uniform2f(at('uSpan'), this.aspect * m, m);
      gl.uniform1fv(at('uKn'), this.knots.n); gl.uniform1fv(at('uKg'), this.knots.g);
      gl.uniform1i(at('uKnots'), KNOTS);
      gl.uniform1i(at('uSkip'), skip.n);
      if (skip.n) {
        // d in the shader is (offset / 2^dcExp); rescale the unit-disc series to it.
        const s = 1 / (norm * m), ex = Math.floor(Math.log2(Math.hypot(...skip.a)));
        const put = (name, v, f) => gl.uniform2f(at(name), v[0] * 2 ** -ex * f, v[1] * 2 ** -ex * f);
        gl.uniform1i(at('uSkipExp'), ex);
        put('uA', skip.a, s); put('uB', skip.b, s * s); put('uC', skip.c, s * s * s);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, width, height);
      gl.enable(gl.SCISSOR_TEST);
    };
    const probePixel = new Uint32Array(1);
    const perPixel = Math.max(50, lvl.work - skip.n * 0.95);
    let y = 0, tileH = 0;
    while (y < height) {
      // Tiles are short strips split in x when one row of blocks is already heavy.
      const area = Math.max(1024, this.tileCost / perPixel);
      tileH = Math.max(16, Math.min(height, Math.floor(area / width)));
      const tileW = Math.max(64, Math.min(width, Math.ceil(area / tileH)));
      const h = Math.min(tileH, height - y);
      for (let x = 0; x < width; x += tileW) {
        const t = performance.now();
        bind();
        gl.scissor(x, y, Math.min(tileW, width - x), h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(x, y, 1, 1, gl.RED_INTEGER, gl.UNSIGNED_INT, probePixel); // wait for the GPU
        const ms = performance.now() - t;
        this.tileCost = Math.min(2e10, Math.max(1e6, this.tileCost * Math.min(2, Math.max(0.4, 60 / Math.max(ms, 1)))));
        if (gl.isContextLost()) throw new Error('The graphics driver reset. Try a lower resolution.');
        await pause();
      }
      y += h;
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.plates.set(k, { tex, width, height });
    return performance.now() - started;
  }

  dropPlates(keep) {
    for (const [k, p] of this.plates) if (!keep(k)) { this.gl.deleteTexture(p.tex); this.plates.delete(k); }
  }

  clear() { this.dropPlates(() => false); this.skips = null; }

  /** Draw one frame at `depth` octaves from the plates that are resident. */
  drawFrame({ depth, angle = 0, phase = 0, density = 1, relief = 0, pulse = 0, fade = 1, taps = 2 }) {
    const gl = this.gl, { canvas } = this, { prog, at } = this.frameProg;
    const k = Math.max(0, Math.floor(depth));
    gl.useProgram(prog);
    const near = [k - 1, k, k + 1].map((i) => this.plates.get(i));
    const any = near.find(Boolean);
    if (!any) return false;
    near.forEach((p, i) => {
      gl.activeTexture(gl.TEXTURE2 + i); gl.bindTexture(gl.TEXTURE_2D, (p ?? any).tex);
      gl.uniform1i(at(`uP${i}`), 2 + i);
    });
    gl.uniform3i(at('uHas'), ...near.map((p) => (p ? 1 : 0)));
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.palTex);
    gl.uniform1i(at('uPalette'), 1);
    gl.uniform2f(at('uRes'), canvas.width, canvas.height);
    gl.uniform2f(at('uRot'), Math.cos(angle), Math.sin(angle));
    gl.uniform1f(at('uFlip'), this.target.type === 'ship' ? -1 : 1); // ships sail upright
    gl.uniform1f(at('uScale'), 2 ** (k - depth));
    gl.uniform1f(at('uAspect'), this.aspect);
    gl.uniform1f(at('uDensity'), density); gl.uniform1f(at('uPhase'), phase - Math.floor(phase));
    gl.uniform1f(at('uRelief'), relief); gl.uniform1f(at('uPulse'), pulse); gl.uniform1f(at('uFade'), fade);
    gl.uniform1i(at('uTaps'), taps);
    gl.uniform3f(at('uInside'), ...this.inside);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
