/**
 * A full-window image viewer InstaHost opens inside instagram.com
 * (profile.photo-zoom), in a shadow root so Instagram's styles never reach it.
 *
 * A modal dialog: the image fits the window; zoom with the buttons, the wheel,
 * + and -, or a click on the image (fit ↔ 2×); 0 fits again. When zoomed, drag
 * or use the arrow keys to move around. Escape, the Close button or a click on
 * the backdrop closes it and returns focus to the control that opened it.
 * Tab stays inside the dialog.
 */
import type { Scope } from '../core/scope';

export const VIEWER_HOST = 'image-viewer';
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;
const STEP = 1.5;
const PAN_STEP = 60;

const STYLES = /* css */ `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483002;
  font: 400 14px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #f5f5f5; }
:host([hidden]) { display: none; }
.backdrop { position: absolute; inset: 0; background: #000; }
.dialog { position: absolute; inset: 0; display: grid; grid-template-rows: auto 1fr auto; outline: none; }
.top, .bar { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 12px 16px; }
.top { justify-content: space-between; }
.bar { justify-content: center; }
h2 { margin: 0; font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stage { position: relative; overflow: hidden; display: grid; place-items: center; touch-action: none; }
.player { max-width: calc(100vw - 32px); max-height: calc(100vh - 136px); background: #000; }
.player[hidden], img[hidden], .bar[hidden] { display: none; }
img { max-width: calc(100vw - 32px); max-height: calc(100vh - 136px); border-radius: 4px; user-select: none; -webkit-user-drag: none;
  cursor: zoom-in; transform-origin: center; transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1); }
.zoomed img { cursor: grab; }
.dragging img { cursor: grabbing; transition: none; }
button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; min-width: 36px; height: 36px;
  padding: 0 12px; border-radius: 8px; background: #000; box-shadow: inset 0 0 0 1px #4a4a4a; cursor: pointer; font-weight: 600; font-size: 13px; }
button:hover { background: #1f1f1f; }
button:focus-visible { outline: 2px solid #4cb5f9; outline-offset: 2px; }
button:disabled { color: #737373; cursor: default; }
.level { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; color: #a8a8a8; font-size: 13px; }
.error { color: #a8a8a8; }
@media (prefers-reduced-motion: reduce) { img { transition: none; } }
`;

export interface ViewerImage {
  url: string;
  /** Accessible name of the dialog and the image, e.g. "@someone's profile picture". */
  label: string;
  /** Videos and audio play with the browser's controls; zoom is for images only. Default image. */
  kind?: 'image' | 'video' | 'audio';
}

export class ImageViewer {
  readonly #doc: Document;
  readonly #host: HTMLElement;
  readonly #dialog: HTMLElement;
  readonly #title: HTMLElement;
  readonly #stage: HTMLElement;
  readonly #img: HTMLImageElement;
  readonly #player: HTMLVideoElement;
  readonly #bar: HTMLElement;
  readonly #level: HTMLElement;
  readonly #zoomOut: HTMLButtonElement;
  readonly #zoomIn: HTMLButtonElement;
  readonly #fit: HTMLButtonElement;
  readonly #close: HTMLButtonElement;
  #opener: HTMLElement | null = null;
  #zoom = 1;
  #x = 0;
  #y = 0;
  #drag: { id: number; x: number; y: number; moved: boolean } | null = null;

  constructor(doc: Document, scope: Scope) {
    this.#doc = doc;
    const host = doc.createElement('div');
    host.setAttribute('data-instahost', VIEWER_HOST);
    host.hidden = true;
    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = STYLES;
    const backdrop = doc.createElement('div');
    backdrop.className = 'backdrop';
    const dialog = doc.createElement('div');
    dialog.className = 'dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'viewer-title');
    dialog.tabIndex = -1;
    const top = doc.createElement('div');
    top.className = 'top';
    this.#title = doc.createElement('h2');
    this.#title.id = 'viewer-title';
    this.#close = this.#button('Close', 'Close');
    top.append(this.#title, this.#close);
    this.#stage = doc.createElement('div');
    this.#stage.className = 'stage';
    this.#img = doc.createElement('img');
    this.#img.decoding = 'async';
    this.#img.referrerPolicy = 'no-referrer';
    this.#player = doc.createElement('video');
    this.#player.controls = true;
    this.#player.hidden = true;
    this.#player.className = 'player';
    this.#stage.append(this.#img, this.#player);
    const bar = doc.createElement('div');
    bar.className = 'bar';
    this.#bar = bar;
    this.#zoomOut = this.#button('−', 'Zoom out');
    this.#level = doc.createElement('span');
    this.#level.className = 'level';
    this.#level.setAttribute('aria-live', 'polite');
    this.#zoomIn = this.#button('+', 'Zoom in');
    this.#fit = this.#button('Fit', 'Fit to window');
    bar.append(this.#zoomOut, this.#level, this.#zoomIn, this.#fit);
    dialog.append(top, this.#stage, bar);
    root.append(style, backdrop, dialog);
    this.#host = host;
    this.#dialog = dialog;
    doc.documentElement.append(host);
    scope.own(host);
    scope.add(() => this.close());

    this.#close.addEventListener('click', () => this.close());
    // A button that disables itself (Fit, or a zoom limit) would drop focus out of the dialog: keep it inside.
    const keepFocus = (button: HTMLButtonElement) => {
      if (button.disabled) this.#dialog.focus();
    };
    this.#zoomIn.addEventListener('click', () => {
      this.zoomTo(this.#zoom * STEP);
      keepFocus(this.#zoomIn);
    });
    this.#zoomOut.addEventListener('click', () => {
      this.zoomTo(this.#zoom / STEP);
      keepFocus(this.#zoomOut);
    });
    this.#fit.addEventListener('click', () => {
      this.zoomTo(1);
      keepFocus(this.#fit);
    });
    // A click on the backdrop or the empty stage closes; a click on the image zooms.
    backdrop.addEventListener('click', () => this.close());
    this.#stage.addEventListener('click', (event) => {
      if (event.target === this.#stage) this.close();
    });
    this.#img.addEventListener('click', () => {
      if (this.#drag?.moved) return;
      this.zoomTo(this.#zoom > 1 ? 1 : 2);
    });
    this.#img.addEventListener('error', () => {
      this.#img.hidden = true;
      const note = doc.createElement('p');
      note.className = 'error';
      note.textContent = "Couldn't load the picture.";
      this.#stage.append(note);
    });
    this.#stage.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.zoomTo(event.deltaY < 0 ? this.#zoom * 1.15 : this.#zoom / 1.15);
      },
      { passive: false },
    );
    this.#img.addEventListener('pointerdown', (event) => {
      if (this.#zoom <= 1) return;
      this.#drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      this.#stage.classList.add('dragging');
      this.#img.setPointerCapture?.(event.pointerId);
    });
    this.#img.addEventListener('pointermove', (event) => {
      if (!this.#drag || event.pointerId !== this.#drag.id) return;
      const dx = event.clientX - this.#drag.x;
      const dy = event.clientY - this.#drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.#drag.moved = true;
      this.#drag.x = event.clientX;
      this.#drag.y = event.clientY;
      this.#pan(dx, dy);
    });
    const endDrag = () => {
      this.#stage.classList.remove('dragging');
      // Let the click that ends a drag see `moved`, then forget it.
      setTimeout(() => (this.#drag = null), 0);
    };
    this.#img.addEventListener('pointerup', endDrag);
    this.#img.addEventListener('pointercancel', endDrag);
    dialog.addEventListener('keydown', (event) => this.#key(event));
    // Keys and clicks inside stay with InstaHost, not Instagram's shortcuts.
    host.addEventListener('keydown', (event) => event.stopPropagation());
  }

  get isOpen(): boolean {
    return !this.#host.hidden;
  }

  get zoom(): number {
    return this.#zoom;
  }

  get offset(): { x: number; y: number } {
    return { x: this.#x, y: this.#y };
  }

  open(image: ViewerImage, opener: HTMLElement | null): void {
    this.#opener = opener;
    this.#title.textContent = image.label;
    for (const note of Array.from(this.#stage.querySelectorAll('.error'))) note.remove();
    const still = (image.kind ?? 'image') === 'image';
    this.#img.hidden = !still;
    this.#player.hidden = still;
    this.#bar.hidden = !still;
    if (still) {
      this.#img.alt = image.label;
      this.#img.src = image.url;
    } else {
      this.#player.setAttribute('aria-label', image.label);
      this.#player.src = image.url;
    }
    this.zoomTo(1);
    this.#host.hidden = false;
    this.#close.focus();
  }

  close(): void {
    if (this.#host.hidden) return;
    this.#host.hidden = true;
    this.#img.removeAttribute('src');
    this.#player.pause();
    this.#player.removeAttribute('src');
    const opener = this.#opener;
    this.#opener = null;
    if (opener?.isConnected) opener.focus();
  }

  zoomTo(level: number): void {
    this.#zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(level * 100) / 100));
    if (this.#zoom === 1) {
      this.#x = 0;
      this.#y = 0;
    }
    this.#pan(0, 0);
    this.#zoomOut.disabled = this.#zoom <= MIN_ZOOM;
    this.#zoomIn.disabled = this.#zoom >= MAX_ZOOM;
    this.#fit.disabled = this.#zoom === 1;
    this.#level.textContent = `${Math.round(this.#zoom * 100)}%`;
    this.#stage.classList.toggle('zoomed', this.#zoom > 1);
  }

  #button(text: string, label: string): HTMLButtonElement {
    const button = this.#doc.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.setAttribute('aria-label', label);
    return button;
  }

  /** Move the zoomed image, keeping some of it on screen. */
  #pan(dx: number, dy: number): void {
    const box = this.#img.getBoundingClientRect();
    const limitX = ((box.width || 0) / this.#zoom) * (this.#zoom - 1) / 2 || (this.#zoom - 1) * 200;
    const limitY = ((box.height || 0) / this.#zoom) * (this.#zoom - 1) / 2 || (this.#zoom - 1) * 200;
    this.#x = Math.max(-limitX, Math.min(limitX, this.#x + dx));
    this.#y = Math.max(-limitY, Math.min(limitY, this.#y + dy));
    this.#img.style.transform = `translate(${this.#x}px, ${this.#y}px) scale(${this.#zoom})`;
  }

  #key(event: KeyboardEvent): void {
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case 'Escape':
        handled();
        this.close();
        return;
      case '+':
      case '=':
        if (this.#bar.hidden) return;
        handled();
        this.zoomTo(this.#zoom * STEP);
        return;
      case '-':
        if (this.#bar.hidden) return;
        handled();
        this.zoomTo(this.#zoom / STEP);
        return;
      case '0':
        if (this.#bar.hidden) return;
        handled();
        this.zoomTo(1);
        return;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        if (this.#zoom <= 1) return;
        handled();
        this.#pan(
          event.key === 'ArrowLeft' ? PAN_STEP : event.key === 'ArrowRight' ? -PAN_STEP : 0,
          event.key === 'ArrowUp' ? PAN_STEP : event.key === 'ArrowDown' ? -PAN_STEP : 0,
        );
        return;
      case 'Tab': {
        // Keep focus inside the dialog.
        const focusable: HTMLElement[] = this.#bar.hidden
          ? [this.#close, this.#player]
          : [this.#close, this.#zoomOut, this.#zoomIn, this.#fit].filter((b) => !b.disabled);
        const root = this.#dialog.getRootNode() as ShadowRoot;
        const index = focusable.indexOf(root.activeElement as HTMLElement);
        const next = event.shiftKey ? (index <= 0 ? focusable.length - 1 : index - 1) : index >= focusable.length - 1 ? 0 : index + 1;
        handled();
        focusable[next]?.focus();
        return;
      }
      default:
    }
  }
}
