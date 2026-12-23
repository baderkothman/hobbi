import { crc32 } from 'node:zlib';
import type { DetectedType } from './inspect.js';

/**
 * Lossless metadata removal (DECISIONS Q-23): the pixels and colour data are untouched; EXIF
 * (including GPS), XMP, IPTC, comments and anything trailing the image are removed. Only the
 * EXIF Orientation tag survives, re-written as a minimal EXIF block, so photos keep their
 * rotation. Colour profiles (ICC) are kept because dropping them changes how images look.
 */
export interface StripResult {
  /** False when the structure could not be walked: callers must reject the file (fail closed). */
  ok: boolean;
  bytes: Buffer;
  changed: boolean;
  orientation: number | null;
}

export function stripMetadata(type: DetectedType, bytes: Buffer): StripResult {
  switch (type) {
    case 'image/jpeg':
      return stripJpeg(bytes);
    case 'image/png':
      return stripPng(bytes);
    case 'image/webp':
      return stripWebp(bytes);
    default:
      return { ok: true, bytes, changed: false, orientation: null };
  }
}

// ---------------------------------------------------------------- EXIF orientation

/** Orientation (1–8) from a TIFF/EXIF block, or null. Never throws. */
export function readOrientation(tiff: Buffer): number | null {
  try {
    if (tiff.length < 8) return null;
    const order = tiff.toString('latin1', 0, 2);
    if (order !== 'II' && order !== 'MM') return null;
    const le = order === 'II';
    const u16 = (o: number) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
    const u32 = (o: number) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
    if (u16(2) !== 42) return null;
    const ifd = u32(4);
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (u16(entry) === 0x0112 && u16(entry + 2) === 3) {
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** A TIFF block holding only IFD0 with the Orientation tag (big-endian). */
export function orientationTiff(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // IFD0 offset
  tiff.writeUInt16BE(1, 8); // one entry
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14); // count
  tiff.writeUInt16BE(orientation, 18); // value (+2 bytes padding)
  tiff.writeUInt32BE(0, 22); // no next IFD
  return tiff;
}

const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');
const ICC_HEADER = Buffer.from('ICC_PROFILE\0', 'latin1');

// --------------------------------------------------------------------------- JPEG

/**
 * Keeps JFIF (APP0), ICC profiles (APP2 `ICC_PROFILE`), Adobe colour info (APP14) and every
 * non-APP marker; drops all other APPn (EXIF, XMP, MPF, IPTC, maker data) and comments; stops at
 * the end of the primary image, dropping appended data such as secondary pictures.
 */
function stripJpeg(src: Buffer): StripResult {
  const out: Buffer[] = [src.subarray(0, 2)];
  let orientation: number | null = null;
  let changed = false;
  let i = 2;
  while (i + 4 <= src.length) {
    if (src[i] !== 0xff) return unchanged(src);
    const marker = src[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const length = src.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > src.length) return unchanged(src);
    const segment = src.subarray(i, i + 2 + length);
    const payload = src.subarray(i + 4, i + 2 + length);

    if (marker === 0xda) {
      // Start of scan: copy the scans through the first end-of-image marker, then stop.
      const end = findEoi(src, i + 2 + length);
      if (end === -1) return unchanged(src);
      out.push(src.subarray(i, end + 2));
      if (end + 2 < src.length) changed = true;
      break;
    }

    const isApp = marker >= 0xe0 && marker <= 0xef;
    const keep =
      !isApp
        ? marker !== 0xfe // drop COM
        : marker === 0xe0 || marker === 0xee || (marker === 0xe2 && payload.subarray(0, ICC_HEADER.length).equals(ICC_HEADER));
    if (marker === 0xe1 && payload.subarray(0, 6).equals(EXIF_HEADER)) {
      orientation = orientation ?? readOrientation(payload.subarray(6));
    }
    if (keep) out.push(segment);
    else changed = true;
    i += 2 + length;
  }
  if (!changed) return { ok: true, bytes: src, changed: false, orientation };

  if (orientation !== null && orientation !== 1) {
    const exif = Buffer.concat([EXIF_HEADER, orientationTiff(orientation)]);
    const app1 = Buffer.alloc(4);
    app1.writeUInt16BE(0xffe1, 0);
    app1.writeUInt16BE(exif.length + 2, 2);
    // Right after SOI and APP0 (JFIF), where readers expect it.
    const insertAt = out.length > 1 && out[1]![1] === 0xe0 ? 2 : 1;
    out.splice(insertAt, 0, Buffer.concat([app1, exif]));
  }
  return { ok: true, bytes: Buffer.concat(out), changed: true, orientation };
}

/** Index of the end-of-image marker after `from` (entropy data byte-stuffs 0xFF, so FFD9 is unambiguous). */
function findEoi(src: Buffer, from: number): number {
  for (let i = from; i + 1 < src.length; i++) {
    if (src[i] === 0xff && src[i + 1] === 0xd9) return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------- PNG

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function stripPng(src: Buffer): StripResult {
  const out: Buffer[] = [src.subarray(0, 8)];
  let orientation: number | null = null;
  let changed = false;
  let i = 8;
  let ended = false;
  while (i + 12 <= src.length) {
    const length = src.readUInt32BE(i);
    const type = src.toString('latin1', i + 4, i + 8);
    const end = i + 12 + length;
    if (end > src.length) return unchanged(src);
    if (type === 'eXIf') orientation = orientation ?? readOrientation(src.subarray(i + 8, i + 8 + length));
    if (PNG_METADATA.has(type)) {
      changed = true;
    } else {
      if (type === 'IDAT' && orientation !== null && orientation !== 1 && !out.some((c) => c.toString('latin1', 4, 8) === 'eXIf')) {
        out.push(pngChunk('eXIf', orientationTiff(orientation))); // eXIf must precede IDAT
      }
      out.push(src.subarray(i, end));
    }
    i = end;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended) return unchanged(src);
  if (i < src.length) changed = true; // trailing data after IEND
  return changed ? { ok: true, bytes: Buffer.concat(out), changed: true, orientation } : { ok: true, bytes: src, changed: false, orientation };
}

// --------------------------------------------------------------------------- WebP

const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function riffChunk(fourcc: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(fourcc, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat(data.length % 2 ? [head, data, Buffer.alloc(1)] : [head, data]);
}

function stripWebp(src: Buffer): StripResult {
  if (src.length < 20 || src.toString('latin1', 12, 16) !== 'VP8X') {
    return { ok: true, bytes: src, changed: false, orientation: null }; // simple WebP cannot carry metadata
  }
  const chunks: Buffer[] = [];
  let orientation: number | null = null;
  let changed = false;
  let vp8xIndex = -1;
  let i = 12;
  const riffEnd = Math.min(src.length, 8 + src.readUInt32LE(4));
  while (i + 8 <= riffEnd) {
    const fourcc = src.toString('latin1', i, i + 4);
    const size = src.readUInt32LE(i + 4);
    const padded = size + (size % 2);
    if (i + 8 + size > src.length) return unchanged(src);
    const data = src.subarray(i + 8, i + 8 + size);
    if (fourcc === 'EXIF') {
      const tiff = data.subarray(0, 6).equals(EXIF_HEADER) ? data.subarray(6) : data;
      orientation = orientation ?? readOrientation(tiff);
      changed = true;
    } else if (fourcc === 'XMP ') {
      changed = true;
    } else {
      if (fourcc === 'VP8X') vp8xIndex = chunks.length;
      chunks.push(src.subarray(i, i + 8 + padded));
    }
    i += 8 + padded;
  }
  if (riffEnd < src.length) changed = true;
  if (!changed || vp8xIndex === -1) return { ok: true, bytes: src, changed: false, orientation };

  const vp8x = Buffer.from(chunks[vp8xIndex]!);
  const keepExif = orientation !== null && orientation !== 1;
  vp8x[8] = (vp8x[8]! & ~(VP8X_EXIF | VP8X_XMP)) | (keepExif ? VP8X_EXIF : 0);
  chunks[vp8xIndex] = vp8x;
  if (keepExif) chunks.push(riffChunk('EXIF', orientationTiff(orientation!))); // EXIF goes after image data
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'latin1');
  return { ok: true, bytes: Buffer.concat([header, body]), changed: true, orientation };
}

/** The structure could not be walked; the caller rejects the upload rather than keep its metadata. */
function unchanged(bytes: Buffer): StripResult {
  return { ok: false, bytes, changed: false, orientation: null };
}
