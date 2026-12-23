import { crc32 } from 'node:zlib';
import { exifTiff, fixtures } from '../../../test/support/media-fixtures.js';
import { imageDimensions, sniffContentType } from './inspect.js';
import { orientationTiff, readOrientation, stripMetadata } from './strip-metadata.js';

const hasSecret = (buf: Buffer) => buf.toString('latin1').includes('SECRET');

/** Every PNG chunk's CRC is valid and the file ends at IEND. */
function pngChunksValid(buf: Buffer): string[] {
  const types: string[] = [];
  let i = 8;
  while (i < buf.length) {
    const length = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const crc = buf.readUInt32BE(i + 8 + length);
    expect(crc32(buf.subarray(i + 4, i + 8 + length)) >>> 0, `${type} CRC`).toBe(crc);
    types.push(type);
    i += 12 + length;
  }
  expect(i).toBe(buf.length);
  return types;
}

describe('readOrientation / orientationTiff', () => {
  it('reads the tag in both byte orders and round-trips a minimal block', () => {
    expect(readOrientation(exifTiff({ orientation: 6 }))).toBe(6);
    expect(readOrientation(exifTiff())).toBeNull();
    for (const value of [1, 3, 6, 8]) expect(readOrientation(orientationTiff(value))).toBe(value);
    expect(readOrientation(Buffer.from('garbage'))).toBeNull();
  });
});

describe('stripMetadata', () => {
  it('JPEG: removes EXIF/GPS, XMP, MPF, IPTC, comments and trailing images; keeps ICC, rotation and the scan', () => {
    const src = fixtures.jpegWithMetadata(1200, 900, 6);
    expect(hasSecret(src)).toBe(true);
    const out = stripMetadata('image/jpeg', src);
    expect(out).toMatchObject({ ok: true, changed: true, orientation: 6 });
    expect(hasSecret(out.bytes)).toBe(false);
    expect(out.bytes.toString('latin1')).toContain('KEEP-ICC-PROFILE');
    expect(sniffContentType(out.bytes)).toBe('image/jpeg');
    expect(imageDimensions(out.bytes, 'image/jpeg')).toEqual({ width: 1200, height: 900 });
    // The rebuilt APP1 carries only the orientation.
    const app1 = out.bytes.indexOf(Buffer.from('Exif\0\0', 'latin1'));
    expect(readOrientation(out.bytes.subarray(app1 + 6))).toBe(6);
    // Entropy-coded data (with stuffed FF00 and restart markers) is copied byte for byte, ending at EOI.
    expect(out.bytes.subarray(-9)).toEqual(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0xd9]));
  });

  it('JPEG without orientation (or upright) gets no EXIF at all; clean files are left untouched', () => {
    for (const orientation of [undefined, 1]) {
      const out = stripMetadata('image/jpeg', fixtures.jpegWithMetadata(10, 10, orientation));
      expect(out.bytes.includes(Buffer.from('Exif', 'latin1'))).toBe(false);
    }
    const clean = fixtures.jpeg(10, 10);
    expect(stripMetadata('image/jpeg', clean)).toEqual({ ok: true, bytes: clean, changed: false, orientation: null });
  });

  it('PNG: removes eXIf, text, iTXt XMP, tIME and trailing data; keeps iCCP; valid CRCs; eXIf before IDAT', () => {
    const out = stripMetadata('image/png', fixtures.pngWithMetadata(64, 32, 3));
    expect(out).toMatchObject({ ok: true, changed: true, orientation: 3 });
    expect(hasSecret(out.bytes)).toBe(false);
    expect(pngChunksValid(out.bytes)).toEqual(['IHDR', 'iCCP', 'eXIf', 'IDAT', 'IEND']);
    expect(imageDimensions(out.bytes, 'image/png')).toEqual({ width: 64, height: 32 });
    expect(pngChunksValid(stripMetadata('image/png', fixtures.pngWithMetadata(8, 8)).bytes)).toEqual(['IHDR', 'iCCP', 'IDAT', 'IEND']);
  });

  it('WebP: removes EXIF/XMP chunks, fixes flags and the RIFF size, keeps rotation', () => {
    const out = stripMetadata('image/webp', fixtures.webpWithMetadata(300, 200, 8));
    expect(out).toMatchObject({ ok: true, changed: true, orientation: 8 });
    expect(hasSecret(out.bytes)).toBe(false);
    expect(out.bytes.readUInt32LE(4)).toBe(out.bytes.length - 8);
    expect(out.bytes[20]! & 0x08).toBe(0x08); // EXIF flag kept for the orientation block
    expect(out.bytes[20]! & 0x04).toBe(0); // XMP flag cleared
    expect(imageDimensions(out.bytes, 'image/webp')).toEqual({ width: 300, height: 200 });

    const upright = stripMetadata('image/webp', fixtures.webpWithMetadata(30, 20));
    expect(upright.bytes[20]! & 0x0c).toBe(0);
    expect(upright.bytes.includes(Buffer.from('EXIF', 'latin1'))).toBe(false);
  });

  it('fails closed on structures it cannot walk', () => {
    const broken = fixtures.jpegWithMetadata(10, 10, 6).subarray(0, 40);
    expect(stripMetadata('image/jpeg', broken).ok).toBe(false);
    const png = fixtures.pngWithMetadata(8, 8);
    expect(stripMetadata('image/png', png.subarray(0, png.length - 40)).ok).toBe(false);
  });
});
