// The in-memory video store and the ZIP wrapper must return exactly what went in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PagedFile } from '../src/encode.js';
import { zipBlob } from '../src/zip.js';
import { crc32 } from 'node:zlib';

test('paged file keeps a 100 MB stream intact, including the late header patch', async () => {
  const total = 100e6, want = new Uint8Array(total), file = new PagedFile();
  for (let i = 0; i < total; i++) want[i] = (i * 31 + (i >> 9)) & 255;
  for (let at = 0; at < total;) {
    const n = Math.min(total - at, 1 + ((at * 7919) % 17e6));
    file.write(want.subarray(at, at + n), at); at += n;
  }
  want.set([9, 8, 7, 6, 5, 4, 3, 2], 32); file.write(want.subarray(32, 40), 32);
  assert.ok(file.sealed > 1, 'old pages were handed to Blobs');
  const got = new Uint8Array(await file.blob().arrayBuffer());
  assert.equal(got.length, total);
  assert.equal(Buffer.compare(got, want), 0);
});

test('zip holds the file and its checksum', async () => {
  const body = new TextEncoder().encode('fractal '.repeat(5000));
  const zip = Buffer.from(await (await zipBlob('a.wav', new Blob([body]))).arrayBuffer());
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt32LE(14), crc32(body));
  assert.equal(Buffer.compare(zip.subarray(35, 35 + body.length), body), 0);
});
