// Dish photos come from Cloudinary as .../image/upload/v123/qflip/<restaurant>/<id>.jpg.
// Inserting a transformation after "upload/" makes Cloudinary resize the picture and pick the
// best format (f_auto: WebP/AVIF) and quality (q_auto) per browser. Other URLs pass unchanged.
const UPLOAD_MARK = '/image/upload/';

export function sizedImage(url: string, width: number): string {
  const at = url.indexOf(UPLOAD_MARK);
  if (!url.startsWith('https://res.cloudinary.com/') || at < 0) return url;
  const cut = at + UPLOAD_MARK.length;
  return `${url.slice(0, cut)}f_auto,q_auto,c_fill,ar_1:1,w_${width},dpr_1.0/${url.slice(cut)}`;
}

/** 1x and 2x versions for a square thumbnail `width` CSS pixels wide. */
export function sizedSrcset(url: string, width: number): string {
  return `${sizedImage(url, width)} 1x, ${sizedImage(url, width * 2)} 2x`;
}

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** The server checks the real file; this only gives a quicker, friendlier message. */
export function photoProblem(file: { type: string; size: number }): string {
  if (!PHOTO_TYPES.includes(file.type)) return 'Choose a JPG, PNG or WebP photo.';
  if (file.size > PHOTO_MAX_BYTES) return 'The photo must be 2 MB or smaller.';
  return '';
}
