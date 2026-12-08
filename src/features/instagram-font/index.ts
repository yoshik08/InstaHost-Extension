/**
 * Instagram font (FEATURES.md: theme.fonts, partial). Instagram's text in
 * another installed font. One attribute on <html> names the choice and the
 * stylesheet sets the family on the page's text elements; SVG icons are
 * left alone. Removing the attribute restores Instagram's own fonts.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { FONT } from '../catalog';

export const FONT_ATTR = 'data-instahost-font';

/** Choice values (stored numbers) to CSS font stacks. Keep the catalog's choices in step. */
export const FONT_STACKS: Readonly<Record<number, string>> = {
  1: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  2: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif',
  3: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT Bold", Calibri, sans-serif',
  4: 'Verdana, "Atkinson Hyperlegible", Tahoma, "DejaVu Sans", sans-serif',
  5: 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace',
};

const STYLES = Object.entries(FONT_STACKS)
  .map(
    ([value, stack]) =>
      `html[${FONT_ATTR}="${value}"] body, html[${FONT_ATTR}="${value}"] body :is(div, span, a, p, h1, h2, h3, h4, li, button, input, textarea, time, label, strong, em) { font-family: ${stack} !important; }`,
  )
  .join('\n');

function startInstagramFont(ctx: FeatureContext): void {
  const { doc, scope, values } = ctx;
  const choice = Number(values[FONT.family] ?? 1);
  if (!FONT_STACKS[choice]) return;
  doc.documentElement.setAttribute(FONT_ATTR, String(choice));
  scope.add(() => doc.documentElement.removeAttribute(FONT_ATTR));
}

export const instagramFontModule: FeatureModule = {
  id: FONT.id,
  styles: STYLES,
  start: startInstagramFont,
};
