import { imageDimensions, mp4DurationMs, sniffContentType } from './inspect.js';
import { fixtures } from '../../../test/support/media-fixtures.js';

describe('sniffContentType', () => {
  it('recognises accepted formats by their magic bytes', () => {
    expect(sniffContentType(fixtures.png(10, 20))).toBe('image/png');
    expect(sniffContentType(fixtures.jpeg(10, 20))).toBe('image/jpeg');
    expect(sniffContentType(fixtures.webpVp8x(10, 20))).toBe('image/webp');
    expect(sniffContentType(fixtures.mp4({ durationSeconds: 5 }))).toBe('video/mp4');
    expect(sniffContentType(fixtures.mp4({ durationSeconds: 5, brand: 'qt  ' }))).toBe('video/quicktime');
  });

  it('rejects everything else, including disguised HTML and SVG', () => {
    expect(sniffContentType(Buffer.from('%PDF-1.7\n%âãÏÓ'))).toBe('application/pdf');
    for (const text of ['<html><script>alert(1)</script>', '<svg xmlns="http://www.w3.org/2000/svg"/>', ' %PDF-1.7', 'GIF89a']) {
      expect(sniffContentType(Buffer.from(text))).toBeNull();
    }
    expect(sniffContentType(Buffer.alloc(0))).toBeNull();
  });
});

describe('imageDimensions', () => {
  it('reads PNG, JPEG (after APP segments) and the three WebP variants', () => {
    expect(imageDimensions(fixtures.png(640, 480), 'image/png')).toEqual({ width: 640, height: 480 });
    expect(imageDimensions(fixtures.jpeg(1024, 768), 'image/jpeg')).toEqual({ width: 1024, height: 768 });
    expect(imageDimensions(fixtures.webpVp8x(4000, 3000), 'image/webp')).toEqual({ width: 4000, height: 3000 });
    expect(imageDimensions(fixtures.webpVp8(320, 200), 'image/webp')).toEqual({ width: 320, height: 200 });
    expect(imageDimensions(fixtures.webpVp8l(300, 150), 'image/webp')).toEqual({ width: 300, height: 150 });
  });

  it('returns null for truncated or malformed headers', () => {
    expect(imageDimensions(fixtures.png(640, 480).subarray(0, 20), 'image/png')).toBeNull();
    expect(imageDimensions(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x00]), 'image/jpeg')).toBeNull();
    expect(imageDimensions(fixtures.png(0, 480), 'image/png')).toBeNull();
  });
});

describe('mp4DurationMs', () => {
  const reader = (buf: Buffer) => async (start: number, end: number) => buf.subarray(start, end + 1);

  it('finds moov after a large mdat with ranged reads, for mvhd versions 0 and 1', async () => {
    const v0 = fixtures.mp4({ durationSeconds: 42, mdatBytes: 200_000 });
    expect(await mp4DurationMs(reader(v0), v0.length)).toBe(42_000);
    const v1 = fixtures.mp4({ durationSeconds: 7.5, version: 1 });
    expect(await mp4DurationMs(reader(v1), v1.length)).toBe(7_500);
  });

  it('returns null without moov or with corrupt box sizes', async () => {
    const noMoov = fixtures.mp4({ durationSeconds: 3, omitMoov: true });
    expect(await mp4DurationMs(reader(noMoov), noMoov.length)).toBeNull();
    const corrupt = Buffer.from(fixtures.mp4({ durationSeconds: 3 }));
    corrupt.writeUInt32BE(0xffffff, 0);
    expect(await mp4DurationMs(reader(corrupt), corrupt.length)).toBeNull();
  });
});
