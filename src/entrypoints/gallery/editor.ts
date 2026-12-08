/**
 * The Gallery's photo editor (gallery.free-crop): rotate and crop a photo and
 * save the result as a copy. The original is kept.
 *
 * A modal dialog. The crop frame moves by dragging or with the arrow keys
 * (Shift for larger steps), and resizes with + and - or the size sliders. The
 * aspect is Free, Square, Portrait 4:5 or Wide 16:9. Escape or Cancel closes
 * without saving and returns focus to the opener. Geometry is in
 * src/core/gallery/crop.ts.
 */
import {
  ASPECTS,
  clampFrame,
  editedName,
  fitFrame,
  isWholeImage,
  moveFrame,
  outputType,
  rotatedSize,
  scaleFrame,
  type Rect,
  type Rotation,
} from '../../core/gallery/crop';
import { h, uniqueId } from '../../ui/dom';

export interface EditorOptions {
  blob: Blob;
  name: string;
  type: string;
  opener: HTMLElement | null;
  /** Save the edited copy; resolves when stored. */
  save(blob: Blob, name: string): Promise<void>;
}

const PREVIEW_MAX = 560;

export async function openEditor(options: EditorOptions): Promise<void> {
  const bitmap = await createImageBitmap(options.blob);
  let rotation: Rotation = 0;
  let ratio: number | null = null;
  let size = rotatedSize(bitmap.width, bitmap.height, rotation);
  let frame: Rect = fitFrame(size.width, size.height, ratio);

  const titleId = uniqueId('editor-title');
  const canvas = h('canvas', { class: 'ih-editor-canvas', attrs: { 'aria-hidden': 'true' } });
  const frameEl = h('div', {
    class: 'ih-editor-frame',
    attrs: { tabindex: '0', role: 'group', 'aria-label': 'Crop frame. Arrow keys move it, Shift with an arrow moves it further, plus and minus resize it.' },
  });
  const stage = h('div', { class: 'ih-editor-stage' }, canvas, frameEl);
  const live = h('p', { class: 'ih-sr-only', attrs: { 'aria-live': 'polite' } });
  const sizeText = h('p', { class: 'ih-small ih-muted ih-editor-size' });

  const aspectButtons = ASPECTS.map((aspect) => {
    const button = h('button', { class: 'ih-btn', text: aspect.label, attrs: { type: 'button', 'aria-pressed': String(aspect.ratio === ratio) } });
    button.addEventListener('click', () => {
      ratio = aspect.ratio;
      frame = fitFrame(size.width, size.height, ratio);
      for (const b of aspectButtons) b.setAttribute('aria-pressed', String(b === button));
      render(`${aspect.label} frame.`);
    });
    return button;
  });
  const slider = (label: string) => {
    const id = uniqueId('editor-slider');
    const input = h('input', { attrs: { id, type: 'range', min: '5', max: '100', step: '1' } });
    return { field: h('div', { class: 'ih-editor-slider' }, h('label', { text: label, attrs: { for: id } }), input), input };
  };
  const widthSlider = slider('Width');
  const heightSlider = slider('Height');
  const scaleSlider = slider('Size');
  const rotateLeft = h('button', { class: 'ih-btn', text: 'Rotate left', attrs: { type: 'button' } });
  const rotateRight = h('button', { class: 'ih-btn', text: 'Rotate right', attrs: { type: 'button' } });
  const reset = h('button', { class: 'ih-btn', text: 'Reset', attrs: { type: 'button' } });
  const save = h('button', { class: 'ih-btn ih-btn-primary', text: 'Save a copy', attrs: { type: 'button' } });
  const cancel = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
  const status = h('p', { class: 'ih-small', attrs: { role: 'status' } });

  const dialog = h(
    'div',
    { class: 'ih-editor', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId } },
    h('div', { class: 'ih-editor-panel' },
      h('h2', { text: `Edit ${options.name}`, attrs: { id: titleId } }),
      stage,
      sizeText,
      h('div', { class: 'ih-actions', attrs: { role: 'group', 'aria-label': 'Frame shape' } }, ...aspectButtons),
      h('div', { class: 'ih-editor-sliders' }, widthSlider.field, heightSlider.field, scaleSlider.field),
      h('div', { class: 'ih-actions' }, rotateLeft, rotateRight, reset),
      h('div', { class: 'ih-actions ih-editor-end' }, save, cancel),
      status,
      live,
    ),
  );
  const backdrop = h('div', { class: 'ih-editor-backdrop' }, dialog);

  // --- Drawing ----------------------------------------------------------------
  let scale = 1;
  const drawPreview = () => {
    scale = Math.min(1, PREVIEW_MAX / Math.max(size.width, size.height));
    canvas.width = Math.round(size.width * scale);
    canvas.height = Math.round(size.height * scale);
    const g = canvas.getContext('2d');
    if (!g) return;
    g.save();
    g.scale(scale, scale);
    drawRotated(g, bitmap, rotation);
    g.restore();
  };
  const render = (announce?: string) => {
    frame = clampFrame(frame, size.width, size.height);
    const pct = (n: number, of: number) => `${(n / of) * 100}%`;
    frameEl.style.left = pct(frame.x, size.width);
    frameEl.style.top = pct(frame.y, size.height);
    frameEl.style.width = pct(frame.width, size.width);
    frameEl.style.height = pct(frame.height, size.height);
    const free = ratio === null;
    widthSlider.field.hidden = !free;
    heightSlider.field.hidden = !free;
    scaleSlider.field.hidden = free;
    widthSlider.input.value = String(Math.round((frame.width / size.width) * 100));
    heightSlider.input.value = String(Math.round((frame.height / size.height) * 100));
    scaleSlider.input.value = String(Math.round(Math.max(frame.width / size.width, frame.height / size.height) * 100));
    sizeText.textContent = isWholeImage(frame, size.width, size.height) ? `${size.width} × ${size.height} pixels, uncropped` : `Crop: ${frame.width} × ${frame.height} pixels of ${size.width} × ${size.height}`;
    if (announce) live.textContent = announce;
  };
  const setRotation = (next: Rotation) => {
    rotation = next;
    size = rotatedSize(bitmap.width, bitmap.height, rotation);
    frame = fitFrame(size.width, size.height, ratio);
    drawPreview();
    render(`Rotated to ${rotation} degrees.`);
  };

  // --- Controls -----------------------------------------------------------------
  rotateLeft.addEventListener('click', () => setRotation(((rotation + 270) % 360) as Rotation));
  rotateRight.addEventListener('click', () => setRotation(((rotation + 90) % 360) as Rotation));
  reset.addEventListener('click', () => {
    ratio = null;
    for (const [i, b] of aspectButtons.entries()) b.setAttribute('aria-pressed', String(i === 0));
    setRotation(0);
  });
  widthSlider.input.addEventListener('input', () => {
    const cx = frame.x + frame.width / 2;
    const w = (Number(widthSlider.input.value) / 100) * size.width;
    frame = { ...frame, x: cx - w / 2, width: w };
    render();
  });
  heightSlider.input.addEventListener('input', () => {
    const cy = frame.y + frame.height / 2;
    const hgt = (Number(heightSlider.input.value) / 100) * size.height;
    frame = { ...frame, y: cy - hgt / 2, height: hgt };
    render();
  });
  scaleSlider.input.addEventListener('input', () => {
    const current = Math.max(frame.width / size.width, frame.height / size.height);
    frame = scaleFrame(frame, Number(scaleSlider.input.value) / 100 / current, size.width, size.height, ratio);
    render();
  });
  frameEl.addEventListener('keydown', (event) => {
    const step = (event.shiftKey ? 50 : 10) / scale;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) {
      event.preventDefault();
      frame = moveFrame(frame, moves[event.key]![0], moves[event.key]![1], size.width, size.height);
      render(`Frame at ${frame.x}, ${frame.y}.`);
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault();
      frame = scaleFrame(frame, event.key === '-' ? 0.9 : 1.1, size.width, size.height, ratio);
      render(`Frame ${frame.width} by ${frame.height} pixels.`);
    }
  });
  let drag: { x: number; y: number } | null = null;
  frameEl.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, y: event.clientY };
    frameEl.setPointerCapture?.(event.pointerId);
    frameEl.focus();
  });
  frameEl.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dx = (event.clientX - drag.x) / scale;
    const dy = (event.clientY - drag.y) / scale;
    drag = { x: event.clientX, y: event.clientY };
    frame = moveFrame(frame, dx, dy, size.width, size.height);
    render();
  });
  const endDrag = () => (drag = null);
  frameEl.addEventListener('pointerup', endDrag);
  frameEl.addEventListener('pointercancel', endDrag);

  // --- Closing and saving ---------------------------------------------------------
  const close = () => {
    backdrop.remove();
    bitmap.close?.();
    if (options.opener?.isConnected) options.opener.focus();
  };
  cancel.addEventListener('click', close);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')).filter((el) => !el.closest('[hidden]') && !(el as HTMLButtonElement).disabled);
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (index <= 0 ? focusable.length - 1 : index - 1) : index >= focusable.length - 1 ? 0 : index + 1;
      event.preventDefault();
      focusable[next]?.focus();
    }
  });
  save.addEventListener('click', () => {
    save.disabled = true;
    status.textContent = 'Saving…';
    const type = outputType(options.type);
    void renderEdit(bitmap, rotation, frame, type)
      .then((blob) => options.save(blob, editedName(options.name, type)))
      .then(close)
      .catch(() => {
        status.textContent = "Couldn't save the copy.";
        save.disabled = false;
      });
  });

  document.body.append(backdrop);
  drawPreview();
  render();
  frameEl.focus();
}

/** Draw the bitmap rotated by `rotation` degrees into a context sized to the rotated image. */
export function drawRotated(g: CanvasRenderingContext2D, bitmap: ImageBitmap, rotation: Rotation): void {
  const { width, height } = bitmap;
  if (rotation === 90) {
    g.translate(height, 0);
    g.rotate(Math.PI / 2);
  } else if (rotation === 180) {
    g.translate(width, height);
    g.rotate(Math.PI);
  } else if (rotation === 270) {
    g.translate(0, width);
    g.rotate(-Math.PI / 2);
  }
  g.drawImage(bitmap, 0, 0);
}

/** The edited photo at full resolution. */
export async function renderEdit(bitmap: ImageBitmap, rotation: Rotation, frame: Rect, type: string): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no canvas');
  g.translate(-frame.x, -frame.y);
  drawRotated(g, bitmap, rotation);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), type, 0.92));
}
