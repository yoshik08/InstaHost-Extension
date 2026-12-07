/**
 * Decides what the OLED dark theme changes, from the values Instagram's
 * stylesheet currently gives its color variables. Pure, so it is tested
 * without a browser.
 */
import { THEME_VARIABLES } from '../../instagram/selectors';

export interface ParsedColor {
  r: number;
  g: number;
  b: number;
  /** `triplet`: "18, 18, 18", used by Instagram as rgb(var(--x)). `color`: any CSS color. */
  format: 'triplet' | 'color';
}

/** Darker than this counts as a dark background (relative luminance; #3a3a3a is about 0.04). */
export const DARK_LUMINANCE = 0.05;
/** The shade menus and dialogs keep unless "Full OLED" is on. */
export const ELEVATED_LIFT = 12;

const TRIPLET = /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/;
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i;

export function parseCssColor(raw: string): ParsedColor | null {
  const value = raw.trim();
  let match = TRIPLET.exec(value);
  if (match) return clamp(+match[1]!, +match[2]!, +match[3]!, 'triplet');
  match = HEX.exec(value);
  if (match) {
    const hex = match[1]!.length === 3 ? match[1]!.replace(/./g, (c) => c + c) : match[1]!;
    return clamp(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 'color');
  }
  match = RGB.exec(value);
  if (match) {
    // A translucent background shows what is behind it; leave it alone.
    const alpha = match[4];
    if (alpha !== undefined && parseFloat(alpha) < (alpha.endsWith('%') ? 100 : 1)) return null;
    return clamp(+match[1]!, +match[2]!, +match[3]!, 'color');
  }
  if (value === 'black') return { r: 0, g: 0, b: 0, format: 'color' };
  if (value === 'white') return { r: 255, g: 255, b: 255, format: 'color' };
  return null;
}

function clamp(r: number, g: number, b: number, format: ParsedColor['format']): ParsedColor | null {
  return r > 255 || g > 255 || b > 255 ? null : { r, g, b, format };
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance({ r, g, b }: ParsedColor): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function format(shade: number, as: ParsedColor['format']): string {
  return as === 'triplet' ? `${shade}, ${shade}, ${shade}` : `rgb(${shade}, ${shade}, ${shade})`;
}

export interface OledPlan {
  /** Instagram is showing its dark appearance. */
  dark: boolean;
  /** Variable name → replacement value, in the variable's own format. */
  overrides: ReadonlyArray<readonly [string, string]>;
}

/**
 * `read(name)` returns a variable's current value ('' when undefined).
 * `pageBackground` is the page's computed background color, used when
 * Instagram defines no page-background variable.
 */
export function planOled(read: (name: string) => string, pageBackground: string, fullBlack: boolean): OledPlan {
  const page = parseCssColor(read(THEME_VARIABLES.pageBackground)) ?? parseCssColor(pageBackground);
  if (!page || luminance(page) >= DARK_LUMINANCE) return { dark: false, overrides: [] };

  const overrides: Array<readonly [string, string]> = [];
  const add = (names: readonly string[], shade: number) => {
    for (const name of names) {
      const current = parseCssColor(read(name));
      // Only darken what is already dark, so a misnamed variable can never turn a light surface black.
      if (current && luminance(current) < DARK_LUMINANCE) overrides.push([name, format(shade, current.format)]);
    }
  };
  add(THEME_VARIABLES.backgrounds, 0);
  add(THEME_VARIABLES.elevated, fullBlack ? 0 : ELEVATED_LIFT);
  return { dark: true, overrides };
}
