import { describe, expect, it } from 'vitest';
import { clampFrame, editedName, fitFrame, isWholeImage, MIN_CROP, moveFrame, outputType, rotatedSize, scaleFrame } from '../src/core/gallery/crop';

describe('photo editor geometry', () => {
  it('swaps width and height when rotated a quarter turn', () => {
    expect(rotatedSize(640, 480, 0)).toEqual({ width: 640, height: 480 });
    expect(rotatedSize(640, 480, 90)).toEqual({ width: 480, height: 640 });
    expect(rotatedSize(640, 480, 180)).toEqual({ width: 640, height: 480 });
    expect(rotatedSize(640, 480, 270)).toEqual({ width: 480, height: 640 });
  });

  it('fits the largest centred frame of an aspect', () => {
    expect(fitFrame(640, 480, null)).toEqual({ x: 0, y: 0, width: 640, height: 480 });
    expect(fitFrame(640, 480, 1)).toEqual({ x: 80, y: 0, width: 480, height: 480 });
    expect(fitFrame(640, 480, 16 / 9)).toEqual({ x: 0, y: 60, width: 640, height: 360 });
    expect(fitFrame(480, 640, 4 / 5)).toEqual({ x: 0, y: 20, width: 480, height: 600 });
  });

  it('keeps frames inside the image and not smaller than the minimum', () => {
    expect(clampFrame({ x: -50, y: 900, width: 100, height: 100 }, 640, 480)).toEqual({ x: 0, y: 380, width: 100, height: 100 });
    expect(clampFrame({ x: 0, y: 0, width: 2, height: 9999 }, 640, 480)).toEqual({ x: 0, y: 0, width: MIN_CROP, height: 480 });
    expect(moveFrame({ x: 600, y: 0, width: 100, height: 100 }, 100, -10, 640, 480)).toEqual({ x: 540, y: 0, width: 100, height: 100 });
  });

  it('scales around the centre, keeping the aspect and staying inside', () => {
    expect(scaleFrame({ x: 80, y: 0, width: 480, height: 480 }, 0.5, 640, 480, 1)).toEqual({ x: 200, y: 120, width: 240, height: 240 });
    const grown = scaleFrame({ x: 200, y: 120, width: 240, height: 240 }, 10, 640, 480, 1);
    expect(grown.width).toBe(480);
    expect(grown.height).toBe(480);
    expect(grown.x + grown.width).toBeLessThanOrEqual(640);
  });

  it('knows an uncropped frame, and names the copy by its saved type', () => {
    expect(isWholeImage({ x: 0, y: 0, width: 640, height: 480 }, 640, 480)).toBe(true);
    expect(isWholeImage({ x: 1, y: 0, width: 639, height: 480 }, 640, 480)).toBe(false);
    expect(editedName('beach.jpg', 'image/jpeg')).toBe('beach (edited).jpg');
    expect(editedName('scan.heic', outputType('image/heic'))).toBe('scan (edited).png');
    expect(editedName('noext', 'image/webp')).toBe('noext (edited).webp');
    expect(outputType('image/gif')).toBe('image/png');
  });
});
