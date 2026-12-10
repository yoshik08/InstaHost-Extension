/**
 * A note that takes the place of a page's content inside Instagram's <main>,
 * with buttons, for features that keep a page out of the way (Messages-only
 * mode). The content is hidden with the feature's own attribute, so stopping
 * one feature never reveals what another hid. The note follows Instagram's
 * text color, so it reads in light and dark mode.
 */
import type { Scope } from '../core/scope';

export interface CoverAction {
  label: string;
  run(): void;
  /** Drawn as the main action. */
  primary?: boolean;
}

export interface CoverOptions {
  /** data-instahost-control value of the note. */
  name: string;
  /** Attribute that hides the page content; one per feature. */
  hideAttr: string;
  title: string;
  body: string;
  actions: readonly CoverAction[];
}

export function coverStyles(name: string, hideAttr: string): string {
  const note = `[data-instahost-control="${name}"]`;
  return `
[${hideAttr}] { display: none !important; }
${note} {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 420px;
  margin: 96px auto;
  padding: 0 24px;
  color: inherit;
  text-align: center;
  font: 400 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
${note} h2 { margin: 0; font-size: 16px; font-weight: 600; }
${note} p { margin: 0; opacity: 0.7; }
${note} .ih-cover-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 4px; }
${note} button {
  all: unset;
  box-sizing: border-box;
  padding: 0 16px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  font-weight: 600;
  line-height: 34px;
  cursor: pointer;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
${note} button[data-primary] { border-color: currentColor; }
${note} button:hover { opacity: 0.7; }
${note} button:focus-visible { outline: 2px solid #4cb5f9; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { ${note} button { transition: none; } }
`;
}

export class PageCover {
  readonly #options: CoverOptions;
  readonly note: HTMLElement;

  constructor(doc: Document, scope: Scope, options: CoverOptions) {
    this.#options = options;
    const note = doc.createElement('section');
    note.setAttribute('data-instahost', '');
    note.setAttribute('data-instahost-control', options.name);
    const titleId = `instahost-${options.name}-title`;
    note.setAttribute('aria-labelledby', titleId);
    const title = doc.createElement('h2');
    title.id = titleId;
    title.textContent = options.title;
    const body = doc.createElement('p');
    body.textContent = options.body;
    const actions = doc.createElement('div');
    actions.className = 'ih-cover-actions';
    for (const action of options.actions) {
      const button = doc.createElement('button');
      button.type = 'button';
      const label = doc.createElement('span');
      label.textContent = action.label;
      button.append(label);
      if (action.primary) button.setAttribute('data-primary', '');
      scope.listen(button, 'click', () => action.run());
      actions.append(button);
    }
    note.append(title, body, actions);
    this.note = note;
    scope.own(note);
    scope.add(() => this.hide(doc));
  }

  get shown(): boolean {
    return this.note.isConnected;
  }

  /** Cover `main`'s content with the note. */
  show(main: Element): void {
    for (const child of Array.from(main.children)) {
      if (child !== this.note) child.setAttribute(this.#options.hideAttr, '');
    }
    if (this.note.parentElement !== main) main.prepend(this.note);
  }

  /** Remove the note and reveal everything it covered. */
  hide(doc: Document): void {
    this.note.remove();
    for (const element of Array.from(doc.querySelectorAll(`[${this.#options.hideAttr}]`))) {
      element.removeAttribute(this.#options.hideAttr);
    }
  }
}
