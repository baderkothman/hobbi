/**
 * Minimal, structurally valid file headers for tests (unit specs and e2e uploads).
 */
import { crc32 } from 'node:zlib';

function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + body.length, 0);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, body]);
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xff00 | marker, 0);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

/**
 * Little-endian TIFF/EXIF with IFD0 { Orientation, GPSInfo → GPS IFD { GPSMapDatum: "SECRET-GPS-…" } }.
 * The GPS text makes leaks easy to detect in tests.
 */
export function exifTiff(options: { orientation?: number } = {}): Buffer {
  const secret = Buffer.from('SECRET-GPS-47.4979N-19.0402E\0', 'latin1');
  const entries = options.orientation ? 2 : 1;
  const ifd0 = 8;
  const gpsIfd = ifd0 + 2 + entries * 12 + 4;
  const secretAt = gpsIfd + 2 + 12 + 4;
  const tiff = Buffer.alloc(secretAt + secret.length);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(ifd0, 4);
  tiff.writeUInt16LE(entries, ifd0);
  let e = ifd0 + 2;
  if (options.orientation) {
    tiff.writeUInt16LE(0x0112, e);
    tiff.writeUInt16LE(3, e + 2);
    tiff.writeUInt32LE(1, e + 4);
    tiff.writeUInt16LE(options.orientation, e + 8);
    e += 12;
  }
  tiff.writeUInt16LE(0x8825, e); // GPSInfo pointer
  tiff.writeUInt16LE(4, e + 2);
  tiff.writeUInt32LE(1, e + 4);
  tiff.writeUInt32LE(gpsIfd, e + 8);
  tiff.writeUInt32LE(0, ifd0 + 2 + entries * 12);
  tiff.writeUInt16LE(1, gpsIfd);
  tiff.writeUInt16LE(0x0012, gpsIfd + 2); // GPSMapDatum, ASCII
  tiff.writeUInt16LE(2, gpsIfd + 4);
  tiff.writeUInt32LE(secret.length, gpsIfd + 6);
  tiff.writeUInt32LE(secretAt, gpsIfd + 10);
  secret.copy(tiff, secretAt);
  return tiff;
}

export const fixtures = {
  /** A complete minimal PNG: signature, IHDR, IDAT and IEND, with valid CRCs. */
  png(width: number, height: number): Buffer {
    const chunk = (type: string, data: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(type, 4, 'latin1');
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
      return Buffer.concat([head, data, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00])),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  },

  jpeg(width: number, height: number): Buffer {
    const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
    const sof0 = Buffer.alloc(19);
    sof0.writeUInt16BE(0xffc0, 0);
    sof0.writeUInt16BE(17, 2);
    sof0.writeUInt8(8, 4);
    sof0.writeUInt16BE(height, 5);
    sof0.writeUInt16BE(width, 7);
    sof0.writeUInt8(3, 9);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof0, Buffer.from([0xff, 0xd9])]);
  },

  webpVp8x(width: number, height: number): Buffer {
    const buf = Buffer.alloc(30);
    buf.write('RIFF', 0, 'latin1');
    buf.writeUInt32LE(22, 4);
    buf.write('WEBP', 8, 'latin1');
    buf.write('VP8X', 12, 'latin1');
    buf.writeUInt32LE(10, 16);
    buf.writeUIntLE(width - 1, 24, 3);
    buf.writeUIntLE(height - 1, 27, 3);
    return buf;
  },

  webpVp8(width: number, height: number): Buffer {
    const buf = Buffer.alloc(30);
    buf.write('RIFF', 0, 'latin1');
    buf.write('WEBP', 8, 'latin1');
    buf.write('VP8 ', 12, 'latin1');
    Buffer.from([0x9d, 0x01, 0x2a]).copy(buf, 23);
    buf.writeUInt16LE(width, 26);
    buf.writeUInt16LE(height, 28);
    return buf;
  },

  webpVp8l(width: number, height: number): Buffer {
    const buf = Buffer.alloc(25);
    buf.write('RIFF', 0, 'latin1');
    buf.write('WEBP', 8, 'latin1');
    buf.write('VP8L', 12, 'latin1');
    buf[20] = 0x2f;
    const w = width - 1;
    const h = height - 1;
    buf[21] = w & 0xff;
    buf[22] = ((w >> 8) & 0x3f) | ((h & 0x03) << 6);
    buf[23] = (h >> 2) & 0xff;
    buf[24] = (h >> 10) & 0x0f;
    return buf;
  },

  /** A JPEG carrying every kind of metadata the stripper must remove, plus an ICC profile it must keep. */
  jpegWithMetadata(width: number, height: number, orientation?: number): Buffer {
    const base = fixtures.jpeg(width, height);
    const app0 = base.subarray(2, 20);
    const sof = base.subarray(20, base.length - 2);
    const exif = jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exifTiff({ orientation })]));
    const xmp = jpegSegment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>SECRET-XMP</x:xmpmeta>', 'latin1'));
    const icc = jpegSegment(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01KEEP-ICC-PROFILE', 'latin1'));
    const mpf = jpegSegment(0xe2, Buffer.from('MPF\0SECRET-MPF', 'latin1'));
    const iptc = jpegSegment(0xed, Buffer.from('Photoshop 3.0\0SECRET-IPTC', 'latin1'));
    const com = jpegSegment(0xfe, Buffer.from('SECRET-COMMENT', 'latin1'));
    const dqt = jpegSegment(0xdb, Buffer.alloc(65, 1));
    const sos = jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0]));
    const scan = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]); // stuffed FF00 and a restart marker
    const eoi = Buffer.from([0xff, 0xd9]);
    const trailer = Buffer.concat([Buffer.from([0xff, 0xd8]), exif, Buffer.from('SECRET-SECONDARY-IMAGE', 'latin1'), eoi]);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, exif, xmp, icc, mpf, iptc, com, dqt, sof, sos, scan, eoi, trailer]);
  },

  pngWithMetadata(width: number, height: number, orientation?: number): Buffer {
    const chunk = (type: string, data: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(type, 4, 'latin1');
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
      return Buffer.concat([head, data, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('iCCP', Buffer.from('KEEP-ICC\0\0x', 'latin1')),
      chunk('eXIf', exifTiff({ orientation })),
      chunk('tEXt', Buffer.from('Location\0SECRET-PNG-TEXT', 'latin1')),
      chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0SECRET-PNG-XMP', 'latin1')),
      chunk('tIME', Buffer.from([7, 234, 12, 24, 10, 0, 0])),
      chunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00])),
      chunk('IEND', Buffer.alloc(0)),
      Buffer.from('SECRET-AFTER-IEND', 'latin1'),
    ]);
  },

  webpWithMetadata(width: number, height: number, orientation?: number): Buffer {
    const riffChunk = (fourcc: string, data: Buffer) => {
      const head = Buffer.alloc(8);
      head.write(fourcc, 0, 'latin1');
      head.writeUInt32LE(data.length, 4);
      return Buffer.concat(data.length % 2 ? [head, data, Buffer.alloc(1)] : [head, data]);
    };
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x08 | 0x04; // EXIF and XMP flags
    vp8x.writeUIntLE(width - 1, 4, 3);
    vp8x.writeUIntLE(height - 1, 7, 3);
    const body = Buffer.concat([
      riffChunk('VP8X', vp8x),
      riffChunk('VP8L', Buffer.from([0x2f, 0, 0, 0, 0])),
      riffChunk('EXIF', Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exifTiff({ orientation })])),
      riffChunk('XMP ', Buffer.from('<x:xmpmeta>SECRET-WEBP-XMP</x:xmpmeta>', 'latin1')),
    ]);
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 'latin1');
    header.writeUInt32LE(4 + body.length, 4);
    header.write('WEBP', 8, 'latin1');
    return Buffer.concat([header, body]);
  },

  mp4(options: { durationSeconds: number; brand?: string; mdatBytes?: number; version?: 0 | 1; omitMoov?: boolean }): Buffer {
    const ftyp = box('ftyp', Buffer.from(`${options.brand ?? 'isom'}\0\0\x02\0isomiso2mp41`, 'latin1'));
    const mdat = box('mdat', Buffer.alloc(options.mdatBytes ?? 64));
    const timescale = 1000;
    const duration = Math.round(options.durationSeconds * timescale);
    let mvhdBody: Buffer;
    if (options.version === 1) {
      mvhdBody = Buffer.alloc(4 + 8 + 8 + 4 + 8 + 80);
      mvhdBody[0] = 1;
      mvhdBody.writeUInt32BE(timescale, 20);
      mvhdBody.writeBigUInt64BE(BigInt(duration), 24);
    } else {
      mvhdBody = Buffer.alloc(4 + 4 + 4 + 4 + 4 + 80);
      mvhdBody.writeUInt32BE(timescale, 12);
      mvhdBody.writeUInt32BE(duration, 16);
    }
    const moov = box('moov', box('mvhd', mvhdBody), box('trak', Buffer.alloc(16)));
    return Buffer.concat(options.omitMoov ? [ftyp, mdat] : [ftyp, mdat, moov]);
  },
};
