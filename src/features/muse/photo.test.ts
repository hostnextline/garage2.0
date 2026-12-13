/* ✨ Muse: a photo for a question (contract §2, §3.5, §12, §15.1): 3000 × 2000 → a JPEG of at most 1600 px, drawn again
   (the camera's EXIF with its GPS position never leaves), the 4th refused, a photo the phone cannot read, one still too
   heavy. The drawing is a pretend canvas (jsdom has none); the browser itself is checked end to end (§15.4 step 3). */
import { describe, it, expect } from 'vitest';
import { fitSize, shrinkPhoto, addPhotos, PHOTO_MAX, type PhotoIo, type Picture } from './photo';

/** a camera's JPEG: SOI, an APP1 « Exif » segment holding a GPS block, then the picture */
function cameraJpeg(width: number, height: number): Blob {
  const exif = new TextEncoder().encode('Exif\0\0GPSLatitude 45.5312898 GPSLongitude -73.6544639');
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe1]), exif, new TextEncoder().encode(`picture ${width}x${height}`)], { type: 'image/jpeg' });
}
const sizes = new WeakMap<Blob, { width: number; height: number }>();
function camera(width: number, height: number): Blob { const b = cameraJpeg(width, height); sizes.set(b, { width, height }); return b; }

/** a pretend canvas: it reads the size it was given, and its JPEG holds only what it drew (as a real canvas does) */
function pretend(o: { bytesAt?: (q: number) => number; badType?: boolean } = {}) {
  const drawn: { width: number; height: number; quality: number }[] = [];
  let closed = 0;
  const io: PhotoIo = {
    async decode(file) {
      const s = sizes.get(file);
      if (!s) throw new Error('cannot read');
      return { ...s, source: {} as CanvasImageSource, close: () => { closed++; } } as Picture;
    },
    async encode(_pic, width, height, quality) {
      drawn.push({ width, height, quality });
      const n = o.bytesAt ? o.bytesAt(quality) : 300_000;
      return new Blob([new Uint8Array([0xff, 0xd8]), new Uint8Array(n)], { type: o.badType ? 'image/png' : 'image/jpeg' });
    },
    async dataUrl(blob) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return `data:${blob.type};base64,${btoa(bin)}`;
    }
  };
  return { io, drawn, closed: () => closed };
}
const decoded = (url: string) => atob(url.slice(url.indexOf(',') + 1));

describe('the size of a photo for Muse', () => {
  it('the longest side at most 1600 px, the shape kept, a small photo never made bigger', () => {
    expect(fitSize(3000, 2000)).toEqual({ width: 1600, height: 1067 });
    expect(fitSize(2000, 3000)).toEqual({ width: 1067, height: 1600 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('a photo made ready', () => {
  it('3000 × 2000 from the camera → a JPEG of 1600 × 1067, drawn again: the EXIF and its GPS position are gone', async () => {
    const p = pretend();
    const r = await shrinkPhoto(camera(3000, 2000), p.io);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.url.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(p.drawn).toEqual([{ width: 1600, height: 1067, quality: 0.85 }]);
    expect(decoded(r.url)).not.toMatch(/Exif|GPS|45\.53/);
    expect(p.closed()).toBe(1);
  });
  it('a small photo is drawn again all the same (its EXIF must not leave either)', async () => {
    const p = pretend();
    const r = await shrinkPhoto(camera(640, 480), p.io);
    expect(p.drawn).toEqual([{ width: 640, height: 480, quality: 0.85 }]);
    expect(r.ok && decoded(r.url)).not.toMatch(/Exif|GPS/);
  });
  it('too heavy at first: a lower quality is tried; still too heavy at the lowest → « trop lourde, même réduite »', async () => {
    const lighter = pretend({ bytesAt: (q) => (q > 0.8 ? 1_400_000 : 500_000) });
    const r = await shrinkPhoto(camera(3000, 2000), lighter.io);
    expect(r.ok && r.url.length).toBeLessThanOrEqual(PHOTO_MAX);
    expect(lighter.drawn.map((d) => d.quality)).toEqual([0.85, 0.72]);
    const never = pretend({ bytesAt: () => 1_400_000 });
    expect(await shrinkPhoto(camera(3000, 2000), never.io)).toEqual({ ok: false, code: 'photo_too_big' });
    expect(never.closed()).toBe(1);
  });
  it('a file the phone cannot read (a document, a format it does not know) → « Ce format de photo n’est pas lu »', async () => {
    const p = pretend();
    expect(await shrinkPhoto(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), p.io)).toEqual({ ok: false, code: 'photo_type' });
    expect(await shrinkPhoto(camera(10, 10), pretend({ badType: true }).io)).toEqual({ ok: false, code: 'photo_type' });
  });
});

describe('3 photos at most a question', () => {
  it('a 4th is refused (« 3 photos au plus par question »), the 3 first stay', async () => {
    const p = pretend();
    const two = await addPhotos([], [camera(3000, 2000), camera(2000, 3000)], p.io);
    expect(two).toMatchObject({ fault: null });
    expect(two.photos).toHaveLength(2);
    const more = await addPhotos(two.photos, [camera(1000, 1000), camera(1200, 900)], p.io);
    expect(more.fault).toBe('photos_many');
    expect(more.photos).toHaveLength(3);
    const none = await addPhotos(more.photos, [camera(100, 100)], p.io);
    expect(none).toEqual({ photos: more.photos, fault: 'photos_many' });
  });
  it('a photo refused among several: said, the ones made before it stay', async () => {
    const r = await addPhotos([], [camera(800, 600), new Blob(['x']), camera(800, 600)], pretend().io);
    expect(r.photos).toHaveLength(1);
    expect(r.fault).toBe('photo_type');
  });
});
