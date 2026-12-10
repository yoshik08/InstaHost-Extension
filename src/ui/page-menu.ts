/**
 * A small menu InstaHost opens inside instagram.com, beside the control that
 * opened it. Rendered in a shadow root so Instagram's styles never reach it,
 * drawn like Confirm actions' question (true black, hairline edge).
 *
 * Keyboard: focus moves to the first item; Up/Down/Home/End move; Enter or
 * Space chooses; Escape or Tab closes and returns focus to the opener.
 * A click outside, scrolling or resizing closes it too.
 */
import type { Scope } from '../core/scope';

export interface PageMenuItem {
  id: string;
  label: string;
  /** Shown dimmed after the label, e.g. the value that will be copied. */
  detail?: string;
  disabled?: boolean;
}

const STYLES = /* css */ `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483001; pointer-events: none;
  font: 400 14px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #f5f5f5; }
.menu { position: fixed; pointer-events: auto; display: grid; gap: 2px; min-width: 220px; max-width: 320px; padding: 6px;
  border-radius: 14px; background: #262626; box-shadow: 0 4px 12px rgba(0,0,0,.25), 0 16px 40px rgba(0,0,0,.45);
  animation: rise 160ms cubic-bezier(0.16, 1, 0.3, 1); }
.menu[hidden] { display: none; }
@keyframes rise { from { opacity: 0; transform: translateY(4px); } }
.title { margin: 4px 10px 6px; font-size: 12px; font-weight: 600; color: #a8a8a8; }
button { all: unset; box-sizing: border-box; display: flex; align-items: baseline; gap: 8px; width: 100%; min-height: 36px;
  padding: 8px 10px; border-radius: 8px; cursor: pointer; font-weight: 600; }
button:hover, button:focus-visible { background: #363636; }
button:focus-visible { outline: 2px solid #4cb5f9; outline-offset: -2px; }
button[aria-disabled="true"] { color: #737373; cursor: default; }
.detail { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; color: #a8a8a8; }
.status { margin: 6px 10px 4px; font-size: 12px; color: #a8a8a8; }
.status:empty { display: none; }
@media (prefers-reduced-motion: reduce) { .menu { animation: none; } }
`;

export class PageMenu {
  readonly #doc: Document;
  readonly #menu: HTMLElement;
  readonly #title: HTMLElement;
  readonly #list: HTMLElement;
  readonly #status: HTMLElement;
  #opener: HTMLElement | null = null;
  #onSelect: ((id: string) => void) | null = null;

  constructor(doc: Document, scope: Scope, name: string) {
    this.#doc = doc;
    const host = doc.createElement('div');
    host.setAttribute('data-instahost', name);
    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = STYLES;
    this.#menu = doc.createElement('div');
    this.#menu.className = 'menu';
    this.#menu.hidden = true;
    this.#title = doc.createElement('p');
    this.#title.className = 'title';
    this.#title.id = 'menu-title';
    this.#list = doc.createElement('div');
    this.#list.setAttribute('role', 'menu');
    this.#list.setAttribute('aria-labelledby', 'menu-title');
    this.#status = doc.createElement('p');
    this.#status.className = 'status';
    this.#status.setAttribute('role', 'status');
    this.#menu.append(this.#title, this.#list, this.#status);
    root.append(style, this.#menu);
    doc.documentElement.append(host);
    scope.own(host);

    this.#list.addEventListener('click', (event) => {
      const item = (event.target as Element).closest('button');
      if (!item || item.getAttribute('aria-disabled') === 'true') return;
      this.#onSelect?.(item.dataset.id ?? '');
    });
    this.#list.addEventListener('keydown', (event) => this.#key(event));
    const outside = (event: Event) => {
      if (this.isOpen && !event.composedPath().includes(host) && !event.composedPath().includes(this.#opener!)) this.close(false);
    };
    scope.listen(doc, 'pointerdown', outside, { capture: true });
    const win = doc.defaultView;
    if (win) {
      scope.listen(win, 'resize', () => this.close(false));
      scope.listen(win, 'scroll', () => this.close(false), { capture: true, passive: true });
    }
    scope.add(() => this.close(false));
  }

  get isOpen(): boolean {
    return !this.#menu.hidden;
  }

  /** The element that opened the menu, while it is open. */
  get opener(): HTMLElement | null {
    return this.isOpen ? this.#opener : null;
  }

  /** Items currently shown; for tests. */
  get items(): HTMLButtonElement[] {
    return Array.from(this.#list.querySelectorAll('button'));
  }

  get statusText(): string {
    return this.#status.textContent ?? '';
  }

  open(opener: HTMLElement, title: string, items: readonly PageMenuItem[], onSelect: (id: string) => void): void {
    this.#opener = opener;
    this.#onSelect = onSelect;
    this.#title.textContent = title;
    this.#status.textContent = '';
    this.setItems(items);
    this.#menu.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    this.#place(opener);
    this.items.find((b) => b.getAttribute('aria-disabled') !== 'true')?.focus({ preventScroll: true });
  }

  /** Replace the items in place, keeping focus on the same id when possible. */
  setItems(items: readonly PageMenuItem[]): void {
    const focused = (this.#list.getRootNode() as ShadowRoot).activeElement as HTMLElement | null;
    const focusedId = focused?.dataset?.id;
    this.#list.replaceChildren(
      ...items.map((item) => {
        const button = this.#doc.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        button.dataset.id = item.id;
        const label = this.#doc.createElement('span');
        label.textContent = item.label;
        button.append(label);
        if (item.detail) {
          const detail = this.#doc.createElement('span');
          detail.className = 'detail';
          detail.textContent = item.detail;
          button.append(detail);
        }
        if (item.disabled) button.setAttribute('aria-disabled', 'true');
        button.tabIndex = -1;
        return button;
      }),
    );
    if (focusedId && this.isOpen) this.items.find((b) => b.dataset.id === focusedId)?.focus({ preventScroll: true });
  }

  setStatus(text: string): void {
    this.#status.textContent = text;
  }

  close(refocus: boolean): void {
    if (this.#menu.hidden) return;
    this.#menu.hidden = true;
    const opener = this.#opener;
    this.#opener = null;
    this.#onSelect = null;
    opener?.setAttribute('aria-expanded', 'false');
    if (refocus && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  #key(event: KeyboardEvent): void {
    const items = this.items.filter((b) => b.getAttribute('aria-disabled') !== 'true');
    const current = items.indexOf((this.#list.getRootNode() as ShadowRoot).activeElement as HTMLButtonElement);
    const move = (index: number) => {
      event.preventDefault();
      items[(index + items.length) % items.length]?.focus({ preventScroll: true });
    };
    switch (event.key) {
      case 'ArrowDown':
        move(current + 1);
        break;
      case 'ArrowUp':
        move(current - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(items.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        this.close(true);
        break;
      case 'Tab':
        event.preventDefault();
        this.close(true);
        break;
      default:
        return;
    }
    event.stopPropagation();
  }

  #place(opener: HTMLElement): void {
    const win = this.#doc.defaultView;
    const rect = opener.getBoundingClientRect();
    const width = 260;
    const viewportW = win?.innerWidth ?? 1024;
    const viewportH = win?.innerHeight ?? 768;
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
    const below = rect.bottom + 6;
    this.#menu.style.left = `${Math.round(left)}px`;
    if (below + 240 > viewportH && rect.top > 240) {
      this.#menu.style.top = '';
      this.#menu.style.bottom = `${Math.round(viewportH - rect.top + 6)}px`;
    } else {
      this.#menu.style.bottom = '';
      this.#menu.style.top = `${Math.round(below)}px`;
    }
  }
}
