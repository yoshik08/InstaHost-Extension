/**
 * Geometry for the Gallery's photo editor (gallery.free-crop): crop frames in
 * image pixels, kept inside the (rotated) image and to an aspect ratio.
 * Pure, so it is tested without a canvas.
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Rotation = 0 | 90 | 180 | 270;

/** Aspect choices: width / height, or null for free. */
export const ASPECTS: ReadonlyArray<{ label: string; ratio: number | null }> = [
  { label: 'Free', ratio: null },
  { label: 'Square', ratio: 1 },
  { label: 'Portrait 4:5', ratio: 4 / 5 },
  { label: 'Wide 16:9', ratio: 16 / 9 },
];

export const MIN_CROP = 16;

/** The image's size after rotation. */
export function rotatedSize(width: number, height: number, rotation: Rotation): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

/** The largest centred frame of this aspect that fits the image. */
export function fitFrame(width: number, height: number, ratio: number | null): Rect {
  if (ratio === null) return { x: 0, y: 0, width, height };
  let w = width;
  let h = Math.round(width / ratio);
  if (h > height) {
    h = height;
    w = Math.round(height * ratio);
  }
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

/** Keep a frame inside the image and at least MIN_CROP on each side. */
export function clampFrame(frame: Rect, width: number, height: number): Rect {
  const w = Math.max(Math.min(MIN_CROP, width), Math.min(Math.round(frame.width), width));
  const h = Math.max(Math.min(MIN_CROP, height), Math.min(Math.round(frame.height), height));
  return {
    x: Math.max(0, Math.min(Math.round(frame.x), width - w)),
    y: Math.max(0, Math.min(Math.round(frame.y), height - h)),
    width: w,
    height: h,
  };
}

export function moveFrame(frame: Rect, dx: number, dy: number, width: number, height: number): Rect {
  return clampFrame({ ...frame, x: frame.x + dx, y: frame.y + dy }, width, height);
}

/**
 * Resize around the frame's centre by a factor, keeping its aspect (or the given ratio),
 * then keep it inside the image.
 */
export function scaleFrame(frame: Rect, factor: number, width: number, height: number, ratio: number | null): Rect {
  const cx = frame.x + frame.width / 2;
  const cy = frame.y + frame.height / 2;
  let w = frame.width * factor;
  let h = ratio === null ? frame.height * factor : w / ratio;
  // Never larger than the image, keeping the ratio.
  const shrink = Math.min(1, width / w, height / h);
  w *= shrink;
  h *= shrink;
  return clampFrame({ x: cx - w / 2, y: cy - h / 2, width: w, height: h }, width, height);
}

/** A frame the size of the image means "no crop". */
export function isWholeImage(frame: Rect, width: number, height: number): boolean {
  return frame.x === 0 && frame.y === 0 && frame.width === width && frame.height === height;
}

/** "beach.jpg" → "beach (edited).jpg"; the type decides the extension of the saved copy. */
export function editedName(name: string, type: string): string {
  const ext = type === 'image/jpeg' ? '.jpg' : type === 'image/webp' ? '.webp' : '.png';
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base} (edited)${ext}`;
}

/** The type to save in: the original's when the browser can encode it, else PNG. */
export function outputType(type: string): string {
  return type === 'image/jpeg' || type === 'image/webp' || type === 'image/png' ? type : 'image/png';
}
