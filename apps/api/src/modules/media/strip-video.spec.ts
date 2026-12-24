import { mp4DurationMs, neutralizeMp4Metadata } from './inspect.js';

const box = (type: string, ...children: Buffer[]) => {
  const body = Buffer.concat(children);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + body.length, 0);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, body]);
};
const mvhd = (timescale: number, duration: number) => {
  const body = Buffer.alloc(100);
  body.writeUInt32BE(timescale, 12); // version 0: flags(4) creation(4) modification(4) timescale duration
  body.writeUInt32BE(duration, 16);
  return box('mvhd', body);
};
const text = (value: string) => Buffer.from(value, 'latin1');
const LOCATION = '+47.4979+019.0402/';
const KEY = 'com.apple.quicktime.location.ISO6709';
const XMP = Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex');

/** ftyp, moov (mvhd, udta ©xyz, meta key, trak with its own udta), a top-level XMP box, mdat. */
function phoneVideo(moovFirst = true) {
  const moov = box(
    'moov',
    mvhd(1000, 5000),
    box('udta', box('©xyz', text(LOCATION))),
    box('meta', text(KEY), text(LOCATION)),
    box('trak', box('tkhd', Buffer.alloc(84)), box('udta', text('track-level ' + LOCATION))),
  );
  const parts = [box('ftyp', text('qt  ')), moovFirst ? moov : Buffer.alloc(0), box('uuid', XMP, text(`<xmp>${LOCATION}</xmp>`)), box('mdat', Buffer.alloc(64, 7))];
  if (!moovFirst) parts.push(moov);
  return Buffer.concat(parts);
}
const reader = (file: Buffer) => async (start: number, end: number) => file.subarray(start, end + 1);

describe('neutralizeMp4Metadata (Q-23 for video)', () => {
  it.each([true, false])('removes location atoms, keys and XMP without changing the size (moov first: %s)', async (moovFirst) => {
    const file = phoneVideo(moovFirst);
    const before = file.length;
    const mdatBefore = file.indexOf(Buffer.alloc(64, 7));
    expect(file.includes(text(LOCATION))).toBe(true);
    expect(neutralizeMp4Metadata(file)).toEqual({ ok: true, changed: true });
    expect(file.length).toBe(before);
    expect(file.includes(text(LOCATION))).toBe(false);
    expect(file.includes(text(KEY))).toBe(false);
    expect(file.indexOf(Buffer.alloc(64, 7))).toBe(mdatBefore); // media data untouched, offsets valid
    expect(await mp4DurationMs(reader(file), file.length)).toBe(5000);
    expect(file.includes(text('tkhd'))).toBe(true);
  });

  it('leaves a clean file unchanged, and keeps uuid boxes that are not XMP', () => {
    const other = box('uuid', Buffer.alloc(16, 1), text('keep me'));
    const file = Buffer.concat([box('ftyp', text('isom')), box('moov', mvhd(600, 600)), other, box('mdat', Buffer.alloc(8))]);
    const copy = Buffer.from(file);
    expect(neutralizeMp4Metadata(file)).toEqual({ ok: true, changed: false });
    expect(file.equals(copy)).toBe(true);
  });

  it('fails closed on a structure it cannot walk', () => {
    const truncated = phoneVideo().subarray(0, 60);
    expect(neutralizeMp4Metadata(Buffer.from(truncated)).ok).toBe(false);
    const noMoov = Buffer.concat([box('ftyp', text('isom')), box('mdat', Buffer.alloc(8))]);
    expect(neutralizeMp4Metadata(noMoov).ok).toBe(false);
    const lying = Buffer.from(phoneVideo());
    lying.writeUInt32BE(0xffff, 0); // ftyp claims more bytes than exist
    expect(neutralizeMp4Metadata(lying).ok).toBe(false);
  });
});
