/**
 * Accent color (FEATURES.md: theme.colors and theme.icons, partial).
 * Instagram's own button, link and badge colors take the chosen color. One
 * attribute on <html> names the choice and a static stylesheet sets
 * Instagram's color variables for it, also inside its dark-mode scopes.
 * With "Tint the sidebar icons", the navigation bar from findNavigation()
 * gets a second attribute and its icons are drawn in the color.
 * Removing the attributes restores Instagram's colors.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { findNavigation } from '../../instagram/account';
import { ACCENT_VARIABLES, DARK_SCOPE_SELECTOR } from '../../instagram/selectors';
import { ACCENT, ACCENT_COLORS } from '../catalog';

export const ACCENT_ATTR = 'data-instahost-accent';
export const ACCENT_NAV_ATTR = 'data-instahost-accent-nav';

/** The stylesheet for one color choice. */
export function accentRules(value: number, color: string, hover: string): string {
  const scope = `html[${ACCENT_ATTR}="${value}"]`;
  const targets = [scope, `${scope} body`, ...DARK_SCOPE_SELECTOR.split(',').map((s) => `${scope} ${s.trim()}`)].join(', ');
  const declarations = ACCENT_VARIABLES.button
    .map((name) => `${name}: ${name.endsWith('-hover') ? hover : color} !important;`)
    .join(' ');
  return `${targets} { ${declarations} }
${scope} [${ACCENT_NAV_ATTR}] ${ACCENT_VARIABLES.navIcon} { color: ${color} !important; }`;
}

const STYLES = ACCENT_COLORS.map(({ value, color, hover }) => accentRules(value, color, hover)).join('\n');

function startAccentColor(ctx: FeatureContext): void {
  const { doc, scope, values, dom } = ctx;
  const value = Number(values[ACCENT.color] ?? 1);
  if (!ACCENT_COLORS.some((c) => c.value === value)) return;
  doc.documentElement.setAttribute(ACCENT_ATTR, String(value));
  scope.add(() => doc.documentElement.removeAttribute(ACCENT_ATTR));

  if (values[ACCENT.icons] === true) {
    let marked: Element | null = null;
    const mark = () => {
      const bar = findNavigation(doc);
      if (bar === marked) return;
      marked?.removeAttribute(ACCENT_NAV_ATTR);
      bar?.setAttribute(ACCENT_NAV_ATTR, '');
      marked = bar;
    };
    scope.add(() => {
      for (const element of Array.from(doc.querySelectorAll(`[${ACCENT_NAV_ATTR}]`))) element.removeAttribute(ACCENT_NAV_ATTR);
      marked = null;
    });
    // The bar is rendered once and kept; re-check only while it is missing or was replaced.
    scope.add(
      dom.subscribe(() => {
        if (!marked || !marked.isConnected) mark();
      }),
    );
    mark();
  }
}

export const accentColorModule: FeatureModule = {
  id: ACCENT.id,
  styles: STYLES,
  start: startAccentColor,
};
