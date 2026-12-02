// Image input and output for the livery build: PNG decoding and encoding, on
// plain RGBA byte arrays ({ width, height, data }).
import { Buffer } from 'node:buffer';
import { inflateSync, deflateSync } from 'node:zlib';

export function createImage(width, height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let c = -1;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, payload) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(payload.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), payload])));
  return Buffer.concat([head, payload, crc]);
}

/** PNG of an image, RGB unless `alpha`, rows filtered with the Paeth predictor */
export function encodePng(image, { alpha = false } = {}) {
  const { width, height, data } = image;
  const channels = alpha ? 4 : 3;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  const row = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) row[x * channels + c] = data[(y * width + x) * 4 + c];
    }
    const o = y * (stride + 1);
    raw[o] = 4;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      raw[o + 1 + i] = (row[i] - paeth(a, b, c)) & 0xff;
    }
    prev.set(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** 8-bit non-interlaced PNG (grey, RGB, RGBA, grey+alpha or palette) */
export function decodePng(buffer) {
  let p = 8;
  let width, height, colorType, bitDepth, interlace;
  const idat = [];
  let palette = null;
  while (p < buffer.length) {
    const length = buffer.readUInt32BE(p);
    const type = buffer.toString('latin1', p + 4, p + 8);
    const body = buffer.subarray(p + 8, p + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'PLTE') palette = body;
    else if (type === 'IDAT') idat.push(body);
    p += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (bitDepth !== 8 || !channels || interlace) throw new Error('unsupported PNG layout');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? rows[dst + i - channels] : 0;
      const b = y ? rows[dst - stride + i] : 0;
      const c = y && i >= channels ? rows[dst - stride + i - channels] : 0;
      const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter];
      rows[dst + i] = (raw[src + i] + pred) & 0xff;
    }
  }
  const image = createImage(width, height);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    if (palette) {
      image.data.set([palette[rows[s] * 3], palette[rows[s] * 3 + 1], palette[rows[s] * 3 + 2], 255], i * 4);
      continue;
    }
    const grey = channels < 3;
    image.data[i * 4] = rows[s];
    image.data[i * 4 + 1] = grey ? rows[s] : rows[s + 1];
    image.data[i * 4 + 2] = grey ? rows[s] : rows[s + 2];
    image.data[i * 4 + 3] = channels === 4 ? rows[s + 3] : channels === 2 ? rows[s + 1] : 255;
  }
  return image;
}

/** Bilinear sample with clamped edges, into `out` (RGBA floats 0–255) */
export function sampleBilinear(image, u, v, out) {
  const { width, height, data } = image;
  const x = Math.min(width - 1, Math.max(0, u - 0.5));
  const y = Math.min(height - 1, Math.max(0, v - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  for (let c = 0; c < 4; c++) {
    const a = data[(y0 * width + x0) * 4 + c] * (1 - fx) + data[(y0 * width + x1) * 4 + c] * fx;
    const b = data[(y1 * width + x0) * 4 + c] * (1 - fx) + data[(y1 * width + x1) * 4 + c] * fx;
    out[c] = a * (1 - fy) + b * fy;
  }
  return out;
}
