// Single-file, uncompressed ZIP. Used where a host refuses .wav downloads.
export async function zipBlob(name, blob) {
  const table = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let crc = 0xffffffff;
  for (let at = 0; at < blob.size; at += 1 << 22) {
    for (const b of new Uint8Array(await blob.slice(at, at + (1 << 22)).arrayBuffer())) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const file = new TextEncoder().encode(name), size = blob.size;
  const common = (v, at) => {
    v.setUint16(at, 20, true); v.setUint16(at + 2, 0x800, true); v.setUint32(at + 6, 0x00210000, true);
    v.setUint32(at + 10, crc, true); v.setUint32(at + 14, size, true); v.setUint32(at + 18, size, true); v.setUint16(at + 22, file.length, true);
  };
  const head = new DataView(new ArrayBuffer(30)); head.setUint32(0, 0x04034b50, true); common(head, 4);
  const dir = new DataView(new ArrayBuffer(46)); dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); common(dir, 6);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
  end.setUint32(12, 46 + file.length, true); end.setUint32(16, 30 + file.length + size, true);
  return new Blob([head, file, blob, dir, file, end], { type: 'application/zip' });
}
