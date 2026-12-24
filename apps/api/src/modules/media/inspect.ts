/**
 * Server-side inspection of uploaded bytes (BR-MED-2). Pure functions over buffers plus a ranged
 * reader, so nothing here trusts the client's declared type or downloads whole videos.
 */

export type DetectedType = 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | 'video/quicktime' | 'application/pdf';

export interface Dimensions {
  width: number;
  height: number;
}

/** Bytes to read from the start of an object for sniffing and image headers. */
export const HEAD_BYTES = 512 * 1024;

const ascii = (buf: Buffer, start: number, end: number) => buf.toString('latin1', start, end);

/** Identifies the format from magic bytes; `null` for anything not accepted. */
export function sniffContentType(head: Buffer): DetectedType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  if (head.length >= 5 && ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp') {
    return ascii(head, 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}

/** Width and height from the image header; `null` when the header is missing or malformed. */
export function imageDimensions(head: Buffer, type: DetectedType): Dimensions | null {
  try {
    if (type === 'image/png') {
      if (head.length < 24 || ascii(head, 12, 16) !== 'IHDR') return null;
      return valid({ width: head.readUInt32BE(16), height: head.readUInt32BE(20) });
    }
    if (type === 'image/jpeg') return jpegDimensions(head);
    if (type === 'image/webp') return webpDimensions(head);
  } catch {
    return null;
  }
  return null;
}

function valid(d: Dimensions): Dimensions | null {
  return d.width > 0 && d.height > 0 ? d : null;
}

/** Walks JPEG segments to the first start-of-frame marker. */
function jpegDimensions(buf: Buffer): Dimensions | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // markers without a length
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) return valid({ height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) });
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

function webpDimensions(buf: Buffer): Dimensions | null {
  const chunk = ascii(buf, 12, 16);
  if (chunk === 'VP8 ' && buf.length >= 30) {
    return valid({ width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff });
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const [b0, b1, b2, b3] = [buf[21]!, buf[22]!, buf[23]!, buf[24]!];
    return valid({
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
    });
  }
  if (chunk === 'VP8X' && buf.length >= 30) {
    return valid({ width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) });
  }
  return null;
}

/** Reads bytes `[start, end]` (inclusive) of the object. */
export type RangeReader = (start: number, end: number) => Promise<Buffer>;

const MAX_TOP_LEVEL_BOXES = 64;
const MAX_MOOV_BYTES = 8 * 1024 * 1024;

/**
 * Duration of an MP4/QuickTime file from `moov/mvhd`, found by walking the top-level boxes with
 * ranged reads (the `moov` box may sit after a large `mdat`). `null` if it cannot be found.
 */
export async function mp4DurationMs(read: RangeReader, size: number): Promise<number | null> {
  let pos = 0;
  for (let n = 0; n < MAX_TOP_LEVEL_BOXES && pos + 8 <= size; n++) {
    const header = await read(pos, Math.min(pos + 15, size - 1));
    if (header.length < 8) return null;
    let boxSize = header.readUInt32BE(0);
    const type = ascii(header, 4, 8);
    let headerSize = 8;
    if (boxSize === 1) {
      if (header.length < 16) return null;
      boxSize = Number(header.readBigUInt64BE(8));
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = size - pos;
    }
    if (boxSize < headerSize || pos + boxSize > size) return null;
    if (type === 'moov') {
      if (boxSize > MAX_MOOV_BYTES) return null;
      const moov = await read(pos + headerSize, pos + boxSize - 1);
      return mvhdDuration(moov);
    }
    pos += boxSize;
  }
  return null;
}

function mvhdDuration(moov: Buffer): number | null {
  let i = 0;
  while (i + 8 <= moov.length) {
    const size = moov.readUInt32BE(i);
    const type = ascii(moov, i + 4, i + 8);
    if (size < 8 || i + size > moov.length) return null;
    if (type === 'mvhd') {
      const version = moov[i + 8];
      const body = i + 12;
      let timescale: number;
      let duration: number;
      if (version === 1) {
        timescale = moov.readUInt32BE(body + 16);
        duration = Number(moov.readBigUInt64BE(body + 20));
      } else {
        timescale = moov.readUInt32BE(body + 8);
        duration = moov.readUInt32BE(body + 12);
      }
      return timescale > 0 ? Math.round((duration * 1000) / timescale) : null;
    }
    i += size;
  }
  return null;
}

/** XMP packets in MP4 live in a `uuid` box with this user type. */
const XMP_UUID = Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex');
/** Boxes that may carry location or other personal metadata (QuickTime `©xyz`, `meta` keys, XMP). */
const METADATA_BOXES = new Set(['udta', 'meta']);
/** Containers walked for metadata: the movie, each track and its media box. */
const CONTAINERS = new Set(['moov', 'trak', 'mdia']);

/**
 * Removes metadata from an MP4/QuickTime file **in place** (M9, Q-23 extended to video): every
 * `udta` and `meta` box at the top level or under `moov`, `trak` and `mdia`, and top-level XMP
 * `uuid` boxes, become `free` boxes of the same size with a zeroed payload. Sizes never change,
 * so the chunk offsets in `stco`/`co64` stay valid, even when `moov` comes before `mdat`.
 * `ok: false` when the structure cannot be walked (the upload is then rejected: fail closed).
 */
export function neutralizeMp4Metadata(file: Buffer): { ok: boolean; changed: boolean } {
  let changed = false;
  let sawMoov = false;
  const walk = (start: number, end: number, depth: number): boolean => {
    let pos = start;
    let boxes = 0;
    while (pos < end) {
      if (++boxes > 10_000 || pos + 8 > end) return false;
      let size = file.readUInt32BE(pos);
      const type = ascii(file, pos + 4, pos + 8);
      let header = 8;
      if (size === 1) {
        if (pos + 16 > end) return false;
        const large = file.readBigUInt64BE(pos + 8);
        if (large > BigInt(Number.MAX_SAFE_INTEGER)) return false;
        size = Number(large);
        header = 16;
      } else if (size === 0) {
        if (depth > 0) return false;
        size = end - pos;
      }
      if (size < header || pos + size > end) return false;
      const isXmp = depth === 0 && type === 'uuid' && size >= header + 16 && file.subarray(pos + header, pos + header + 16).equals(XMP_UUID);
      if (METADATA_BOXES.has(type) || isXmp) {
        // Keep the size field (and a 64-bit size, if used), rename to `free`, zero everything else.
        file.write('free', pos + 4, 'ascii');
        file.fill(0, pos + header, pos + size);
        changed = true;
      } else if (CONTAINERS.has(type)) {
        if (type === 'moov') sawMoov = true;
        if (!walk(pos + header, pos + size, depth + 1)) return false;
      }
      pos += size;
    }
    return pos === end;
  };
  const ok = walk(0, file.length, 0) && sawMoov;
  return { ok, changed: ok && changed };
}
