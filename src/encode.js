// MP4 writing with WebCodecs. Output is streamed to the browser's private disk
// storage when possible, so long 4K renders do not need gigabytes of memory.
import { Muxer, StreamTarget } from '../vendor/mp4-muxer.mjs';
import { SAMPLE_RATE } from './synth.js';

const VIDEO = [
  ['avc1.640034', 'avc'], ['avc1.640033', 'avc'], ['avc1.64002a', 'avc'], ['avc1.4d0033', 'avc'], ['avc1.42003e', 'avc'],
  ['vp09.00.51.08', 'vp9'], ['av01.0.12M.08', 'av1'],
];
const AUDIO = [['mp4a.40.2', 'aac'], ['opus', 'opus']];
const PREFIX = 'fractal-gen-';

async function pick(Encoder, list, base) {
  for (const [codec, id] of list) {
    try {
      const { supported } = await Encoder.isConfigSupported({ ...base, codec });
      if (supported) return { id, config: { ...base, codec } };
    } catch { /* unknown codec string in this browser */ }
  }
  return null;
}

async function openDisk() {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const name of root.keys()) { // leftovers from earlier days
      const made = name.startsWith(PREFIX) && Number(name.slice(PREFIX.length).split('-')[0]);
      if (made && Date.now() - made > 864e5) await root.removeEntry(name).catch(() => {});
    }
    const file = await root.getFileHandle(`${PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`, { create: true });
    return { file, handle: await file.createSyncAccessHandle() };
  } catch { return null; }
}

/** Fallback when there is no private disk: pages that become Blobs once full. */
export class PagedFile {
  constructor() { this.pages = []; this.size = 0; }
  write(data, at) {
    const P = 1 << 23;
    for (let done = 0; done < data.byteLength;) {
      const n = Math.floor((at + done) / P), off = (at + done) % P, len = Math.min(P - off, data.byteLength - done);
      while (this.pages.length <= n) this.pages.push(new Uint8Array(P));
      this.pages[n].set(data.subarray(done, done + len), off);
      done += len;
    }
    this.size = Math.max(this.size, at + data.byteLength);
    // The first page holds the header, which is patched at the very end.
    const settled = Math.floor(this.size / P) - 6;
    for (let i = this.sealed ?? 1; i < settled; i++) { this.pages[i] = new Blob([this.pages[i]]); this.sealed = i + 1; }
  }
  blob() { return new Blob(this.pages).slice(0, this.size, 'video/mp4'); }
}

export class Mp4Writer {
  static async open({ width, height, fps, pcm }) {
    if (typeof VideoEncoder === 'undefined') {
      throw new Error('This browser cannot encode video. Use a current Chrome, Edge, Safari or Firefox.');
    }
    const w = new Mp4Writer();
    const bitrate = Math.round(Math.min(90e6, width * height * fps * (fps > 40 ? 0.12 : 0.17)));
    const video = await pick(VideoEncoder, VIDEO, { width, height, bitrate, framerate: fps });
    if (!video) throw new Error(`This browser cannot encode ${width} × ${height} video. Try a smaller size.`);
    const audio = typeof AudioEncoder === 'undefined' ? null
      : await pick(AudioEncoder, AUDIO, { sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 192000 });
    w.fps = fps; w.error = null; w.pcm = pcm; w.audioAt = 0;
    w.codecs = { video: video.id, audio: audio?.id ?? null };
    w.disk = await openDisk();
    w.memory = w.disk ? null : new PagedFile();
    w.muxer = new Muxer({
      target: new StreamTarget({ chunked: true, onData: (data, position) => {
        if (w.memory) w.memory.write(data, position);
        else if (w.disk.handle.write(data, { at: position }) !== data.byteLength) throw new Error('Out of disk space for the video.');
      } }),
      fastStart: false,
      video: { codec: video.id, width, height, frameRate: fps },
      ...(audio ? { audio: { codec: audio.id, sampleRate: SAMPLE_RATE, numberOfChannels: 2 } } : {}),
    });
    const guard = (fn) => (...args) => { try { fn(...args); } catch (e) { w.error ??= e; } };
    const error = (e) => { w.error ??= e; };
    w.video = new VideoEncoder({ output: guard((c, m) => w.muxer.addVideoChunk(c, m)), error });
    w.video.configure(video.config);
    if (audio) {
      w.audio = new AudioEncoder({ output: guard((c, m) => w.muxer.addAudioChunk(c, m)), error });
      w.audio.configure(audio.config);
    }
    return w;
  }

  check() { if (this.error) throw this.error; }

  /** Feed the soundtrack up to `seconds`, keeping both tracks interleaved. */
  feedAudio(seconds) {
    if (!this.audio) return;
    const total = this.pcm.length / 2, until = Math.min(total, Math.ceil(seconds * SAMPLE_RATE));
    while (this.audioAt < until) {
      const n = Math.min(SAMPLE_RATE / 10, total - this.audioAt);
      const data = new AudioData({ format: 's16', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 2,
        timestamp: Math.round((this.audioAt / SAMPLE_RATE) * 1e6), data: this.pcm.subarray(this.audioAt * 2, (this.audioAt + n) * 2) });
      this.audio.encode(data); data.close();
      this.audioAt += n;
    }
  }

  async addFrame(canvas, i) {
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i / this.fps) * 1e6), duration: Math.round(1e6 / this.fps) });
    this.video.encode(frame, { keyFrame: i % (this.fps * 2) === 0 });
    frame.close();
    this.feedAudio((i + 1) / this.fps + 0.5);
    while (this.video.encodeQueueSize > 6 && !this.error) await new Promise((r) => setTimeout(r, 2));
    this.check();
  }

  async finish() {
    this.feedAudio(Infinity);
    await this.video.flush(); await this.audio?.flush();
    this.check();
    this.muxer.finalize();
    this.check();
    this.video.close(); this.audio?.close();
    if (!this.disk) return this.memory.blob();
    this.disk.handle.flush(); this.disk.handle.close();
    const file = await this.disk.file.getFile();
    return file.slice(0, file.size, 'video/mp4');
  }
}
