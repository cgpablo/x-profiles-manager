/**
 * Reduce las imágenes de perfil antes de subirlas a la nube (para ahorrar cuota). Usa solo APIs del navegador,
 * así que es el mismo código en Electron y en el WebView de Android. El original local no se toca.
 */

import type { ImageResizer } from '@xpm/sync';

/** Lado mayor máximo. Un avatar se ve como mucho a unos 200 px: 512 sobra incluso en pantallas retina */
export const MAX_DIMENSION = 512;
const QUALITY = 0.88;
/** Un PNG opaco por encima de este peso se intenta guardar como JPEG */
const HEAVY_PNG_BYTES = 250 * 1024;
const SUPPORTED = new Set(['image/png', 'image/jpeg', 'image/webp']);

type Ctx = CanvasRenderingContext2D;

/** Lienzo con lo mínimo que usamos; `OffscreenCanvas` no está en los tipos de esta versión de TypeScript. */
interface Drawable {
  width: number;
  height: number;
  getContext(kind: '2d'): Ctx | null;
  convertToBlob?(options: { type: string; quality: number }): Promise<Blob>;
  toBlob?(callback: (blob: Blob | null) => void, type: string, quality: number): void;
}

function createCanvas(width: number, height: number): Drawable {
  const Offscreen = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => Drawable }).OffscreenCanvas;
  if (Offscreen) return new Offscreen(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas as unknown as Drawable;
}

function encode(canvas: Drawable, type: string): Promise<Blob> {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality: QUALITY });
  return new Promise((resolve, reject) =>
    canvas.toBlob!((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo codificar la imagen'))), type, QUALITY)
  );
}

function hasTransparency(canvas: Drawable): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return true;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

export const resizeImage: ImageResizer = async (bytes, mime) => {
  // Un GIF puede estar animado y un canvas se quedaría con un solo fotograma
  if (mime === 'image/gif') return null;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  } catch {
    return null;
  }

  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const tooBig = longest > MAX_DIMENSION;
    const unsupported = !SUPPORTED.has(mime);
    if (!tooBig && !unsupported) return null;

    const scale = tooBig ? MAX_DIMENSION / longest : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);

    // Se conserva el formato de origen; lo que no se admite (bmp...) pasa a PNG
    const type = mime === 'image/jpeg' || mime === 'image/webp' ? mime : 'image/png';
    let blob = await encode(canvas, type);

    if (type === 'image/png' && blob.size > HEAVY_PNG_BYTES && !hasTransparency(canvas)) {
      const jpeg = await encode(canvas, 'image/jpeg');
      if (jpeg.size < blob.size) blob = jpeg;
    }

    const out = new Uint8Array(await blob.arrayBuffer());
    // Si la imagen ya era pequeña y recodificarla no la mejora, se deja la original
    if (!tooBig && out.length >= bytes.length) return null;
    return { bytes: out, mime: blob.type };
  } finally {
    bitmap.close();
  }
};
