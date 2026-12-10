/* ✨ Muse: a photo for a question (contract §2, §3.5, §12). Every photo is drawn again on the phone (a canvas) and leaves as a
   JPEG of at most 1600 px on its longest side: the drawing keeps the picture only, so what the camera wrote in the file
   (EXIF: the driveway's GPS position, the phone's name) never leaves. At most 3 a question; a photo still too heavy once
   made smaller, or one the phone cannot read, is refused with the words of §3.5. Never kept by Muse (the admin's change
   requests aside, server side). The decisions are pure (the drawing is handed in): tested in photo.test.ts. */

export const PHOTO_SIDE = 1600;
/** at most this many characters of `data:image/jpeg;base64,…` (≤ 1.5 MB as the server counts, whichever way it counts) */
export const PHOTO_MAX = 1_500_000;
export const MAX_PHOTOS = 3;
/** tried in turn until the photo is light enough */
const QUALITIES = [0.85, 0.72, 0.6, 0.48];
const JPEG = 'data:image/jpeg;base64,';

export type PhotoCode = 'photo_type' | 'photo_too_big' | 'photos_many';

/** the size it is drawn at: the longest side at most `max`, the shape kept, never made bigger */
export function fitSize(width: number, height: number, max = PHOTO_SIDE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export interface Picture { width: number; height: number; source: CanvasImageSource; close(): void }
/** the drawing (the browser's own below; a test hands in its pretend one) */
export interface PhotoIo {
  /** reads the photo (throws when the phone cannot) */
  decode(file: Blob): Promise<Picture>;
  /** draws it at that size and makes a JPEG of that quality */
  encode(pic: Picture, width: number, height: number, quality: number): Promise<Blob>;
  dataUrl(blob: Blob): Promise<string>;
}

/** one photo → its JPEG for Muse, or the code of the refusal */
export async function shrinkPhoto(file: Blob, io: PhotoIo = browserIo): Promise<{ ok: true; url: string } | { ok: false; code: PhotoCode }> {
  let pic: Picture;
  try { pic = await io.decode(file); } catch { return { ok: false, code: 'photo_type' }; }
  try {
    if (!(pic.width > 0 && pic.height > 0)) return { ok: false, code: 'photo_type' };
    const size = fitSize(pic.width, pic.height);
    for (const q of QUALITIES) {
      const url = await io.dataUrl(await io.encode(pic, size.width, size.height, q));
      if (!url.startsWith(JPEG)) return { ok: false, code: 'photo_type' };
      if (url.length <= PHOTO_MAX) return { ok: true, url };
    }
    return { ok: false, code: 'photo_too_big' };
  } catch {
    return { ok: false, code: 'photo_type' };
  } finally { pic.close(); }
}

/** photos chosen for the question being written: the ones that fit after those already there (3 at most), made ready
    in turn; the first refusal is said (the photos made before it stay) */
export async function addPhotos(had: string[], files: Blob[], io: PhotoIo = browserIo): Promise<{ photos: string[]; fault: PhotoCode | null }> {
  const room = Math.max(0, MAX_PHOTOS - had.length);
  const photos = [...had];
  let fault: PhotoCode | null = files.length > room ? 'photos_many' : null;
  for (const f of files.slice(0, room)) {
    const r = await shrinkPhoto(f, io);
    if (r.ok) photos.push(r.url); else { fault = r.code; break; }
  }
  return { photos, fault };
}

/* ---------- the browser's drawing ---------- */
const browserIo: PhotoIo = {
  async decode(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw e; }
    // the browser turns the photo the way the camera held it (image-orientation: from-image) before it is drawn
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => URL.revokeObjectURL(url) };
  },
  encode(pic, width, height, quality) {
    return new Promise((resolve, reject) => {
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      const g = c.getContext('2d');
      if (!g) { reject(new Error('no canvas')); return; }
      g.drawImage(pic.source, 0, 0, width, height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('no jpeg'))), 'image/jpeg', quality);
    });
  },
  dataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
};
