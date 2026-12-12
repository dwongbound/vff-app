// Photos are shrunk on the device before they're kept for upload (Dylan,
// 2026-12-11: "compress photos to save storage"). A phone photo is 3–5 MB at
// 4000 px; at MAX_PHOTO_EDGE as a JPEG it's a few hundred KB and still sharp
// enough to read a Hobbs meter or a receipt. Doing it HERE rather than in
// storage means less to upload from the ramp, less in the outbox's IndexedDB,
// and the bucket never holds the big one. iPhone HEIC comes out as JPEG too,
// which every browser can show.
//
// `fitWithin` / `shouldShrink` are pure (unit-tested); `shrinkPhoto` needs a
// browser. Anything that goes wrong — a format this browser can't decode, a
// canvas that won't encode — hands back the ORIGINAL file: a photo kept at
// full size is better than a photo lost.

/** Longest side, in pixels, a kept photo is drawn at. */
export const MAX_PHOTO_EDGE = 2000;
/** JPEG quality for the shrunk copy. */
export const PHOTO_QUALITY = 0.82;
/** A file this small and within MAX_PHOTO_EDGE is already fine as it is. */
export const SMALL_PHOTO_BYTES = 600 * 1024;

/** The size to draw a width × height image at so neither side passes `max`. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Whether an image is worth re-encoding at all. */
export function shouldShrink(width: number, height: number, bytes: number): boolean {
  return Math.max(width, height) > MAX_PHOTO_EDGE || bytes > SMALL_PHOTO_BYTES;
}

/** "IMG_0412.HEIC" → "IMG_0412.jpg": the name follows the new format. */
export function jpegName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base || "photo"}.jpg`;
}

/** Decodes a file through an <img>, which honours EXIF rotation and, on
 *  Safari, reads HEIC. Rejects when the browser can't decode it. */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("undecodable"));
    };
    img.src = url;
  });
}

/** A smaller JPEG copy of `file`, or `file` itself when shrinking wouldn't
 *  help or isn't possible here. Never throws. */
export async function shrinkPhoto(file: File): Promise<File> {
  try {
    const img = await loadImage(file);
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height || !shouldShrink(width, height, file.size)) return file;

    const size = fitWithin(width, height, MAX_PHOTO_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no transparency: a PNG screenshot's clear pixels would turn
    // black without a white floor under them.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(img, 0, 0, size.width, size.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", PHOTO_QUALITY)
    );
    // Keep the original when the copy didn't come out smaller (a small,
    // already-compressed JPEG can grow on re-encoding).
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], jpegName(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}
