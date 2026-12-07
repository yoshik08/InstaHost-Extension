/**
 * OLED dark: while Instagram shows its dark appearance, replace its dark grey
 * backgrounds with pure black. See FEATURES.md (theme.modes) and
 * COMPATIBILITY.md ("OLED dark").
 *
 * The theme is one stylesheet that sets Instagram's own color variables, so it
 * costs no per-element work. It is re-evaluated only when <html> or <body>
 * changes class or style (Instagram switching appearance), when the system
 * color scheme changes, and on navigation.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { DARK_SCOPE_SELECTOR } from '../../instagram/selectors';
import { OLED_THEME } from '../catalog';
import { parseCssColor, planOled, type OledPlan } from './plan';

/** Set on <html> while the theme is applied. */
export const OLED_ATTR = 'data-instahost-oled';

export function oledStyles(plan: OledPlan): string {
  if (!plan.dark) return '';
  const root = `html[${OLED_ATTR}]`;
  const scopes = DARK_SCOPE_SELECTOR.split(',').map((s) => `${root} ${s.trim()}`);
  const declarations = plan.overrides.map(([name, value]) => `  ${name}: ${value} !important;`).join('\n');
  return [
    declarations ? `${[root, ...scopes].join(',\n')} {\n${declarations}\n}` : '',
    `${root}, ${root} > body {\n  background-color: #000 !important;\n}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function startOledTheme(ctx: FeatureContext): void {
  const { doc, win, scope, values, nav } = ctx;
  const root = doc.documentElement;
  const fullBlack = values[OLED_THEME.fullBlack] === true;

  const style = doc.createElement('style');
  style.setAttribute('data-instahost', OLED_THEME.id);
  (doc.head ?? root).append(style);
  scope.own(style);
  scope.add(() => root.removeAttribute(OLED_ATTR));

  let warned = false;
  const evaluate = () => {
    if (scope.disposed) return;
    // Read Instagram's own values, not the ones this theme sets.
    root.removeAttribute(OLED_ATTR);
    // <body> sees variables declared on <html> or <body>; <html> is the fallback for engines without inheritance.
    const bodyStyle = doc.body ? win.getComputedStyle(doc.body) : null;
    const rootStyle = win.getComputedStyle(root);
    const background = [bodyStyle?.backgroundColor, rootStyle.backgroundColor].find((v) => v && parseCssColor(v));
    const plan = planOled(
      (name) => bodyStyle?.getPropertyValue(name).trim() || rootStyle.getPropertyValue(name),
      background ?? '',
      fullBlack,
    );
    const css = oledStyles(plan);
    if (style.textContent !== css) style.textContent = css;
    if (plan.dark) root.setAttribute(OLED_ATTR, '');
    if (plan.dark && plan.overrides.length === 0 && !warned) {
      warned = true;
      ctx.warn('dark page without known color variables; only the page background is black');
    }
  };

  // Instagram switches appearance by changing classes on <html> or <body>; this theme's own attribute is not watched.
  const Observer = (win as Window & typeof globalThis).MutationObserver ?? globalThis.MutationObserver;
  const observer = new Observer(evaluate);
  for (const target of [root, doc.body]) {
    if (target) observer.observe(target, { attributes: true, attributeFilter: ['class', 'style'] });
  }
  scope.add(() => observer.disconnect());

  const scheme = win.matchMedia?.('(prefers-color-scheme: dark)');
  if (scheme) scope.listen(scheme, 'change', evaluate);
  scope.add(nav.subscribe(evaluate));

  evaluate();
}

export const oledThemeModule: FeatureModule = {
  id: OLED_THEME.id,
  start: startOledTheme,
};
