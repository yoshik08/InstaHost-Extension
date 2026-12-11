/**
 * Copy clean link (FEATURES.md: links.copy-clean-link).
 * Adds a button after the Share icon of posts and reels that copies the
 * canonical permalink with every query parameter and fragment removed.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import {
  findActionRow,
  findUnits,
  isReelsRoute,
  applyRail,
  isRailColumn,
  resolveMediaRef,
  unitForControl,
  type MediaUnit,
} from '../../instagram/media';
import { canonicalUrl } from '../../instagram/urls';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { COPY_CLEAN_LINK } from '../catalog';
import { writeClipboardText } from '../../ui/clipboard';

export const CONTROL_NAME = 'copy-clean-link';
const CONTROL_SELECTOR = `[data-instahost-control="${CONTROL_NAME}"]`;
const FEATURE_SELECTOR = `[data-instahost-feature="${COPY_CLEAN_LINK.id}"]`;
const RESET_AFTER_MS = 1600;

export const MESSAGES = {
  label: 'Copy clean link',
  copied: 'Clean link copied',
  copyFailed: "Couldn't copy the link",
  notFound: "Couldn't find this post's link",
} as const;

type ControlState = 'idle' | 'copied' | 'error';

const TITLES: Record<ControlState, string> = {
  idle: MESSAGES.label,
  copied: MESSAGES.copied,
  error: MESSAGES.copyFailed,
};

function markOwned(element: Element): void {
  element.setAttribute('data-instahost', '');
  element.setAttribute('data-instahost-feature', COPY_CLEAN_LINK.id);
}

export function createControl(doc: Document, labelled = false): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'ih-control';
  markOwned(button);
  button.setAttribute('data-instahost-control', CONTROL_NAME);
  button.setAttribute('data-state', 'idle');
  button.setAttribute('aria-label', MESSAGES.label);
  button.title = MESSAGES.label;
  button.append(createIcon(doc, 'link'), createIcon(doc, 'check'), createIcon(doc, 'error'));
  if (labelled) {
    const text = doc.createElement('span');
    text.textContent = MESSAGES.label;
    text.setAttribute('aria-hidden', 'true');
    button.append(text);
  }
  return button;
}

function startCopyCleanLink(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom } = ctx;
  const showInPosts = values[COPY_CLEAN_LINK.inPosts] === true;
  const showInReels = values[COPY_CLEAN_LINK.inReels] === true;
  const resetTimers = new WeakMap<Element, ReturnType<typeof setTimeout> | undefined>();

  const liveRegion = doc.createElement('div');
  markOwned(liveRegion);
  liveRegion.className = 'ih-sr-only';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  doc.body.append(liveRegion);
  scope.own(liveRegion);

  // Remove every control this feature injected, wherever Instagram moved it.
  scope.add(() => {
    for (const node of Array.from(doc.querySelectorAll(FEATURE_SELECTOR))) node.remove();
  });

  const announce = (message: string) => {
    // Toggle a trailing space so a repeated message is announced again.
    liveRegion.textContent = liveRegion.textContent === message ? `${message} ` : message;
  };

  const setState = (control: Element, state: ControlState) => {
    control.setAttribute('data-state', state);
    (control as HTMLElement).title = TITLES[state];
  };

  const allowed = (unit: MediaUnit) => (unit.surface === 'post' ? showInPosts : showInReels);

  /** Where a unit's button goes, read before any button is inserted (one layout per batch, not per post). */
  const plan = (unit: MediaUnit) => {
    const placement = findActionRow(unit.element);
    return { unit, placement, column: placement ? isRailColumn(placement.row, win) : false };
  };

  const ensureControl = ({ unit, placement, column }: ReturnType<typeof plan>) => {
    // Checked again at insert time: nested units planned in the same batch share one button.
    if (unit.element.querySelector(CONTROL_SELECTOR) || placement?.row.querySelector(CONTROL_SELECTOR)) return;
    if (placement) {
      const control = createControl(doc);
      if (placement.after) placement.after.after(control);
      else placement.row.append(control);
      applyRail(control, placement.row, column);
      return;
    }
    if (unit.surface === 'post') {
      // No recognizable action row (e.g. non-English labels): end-of-post bar.
      const bar = doc.createElement('div');
      bar.className = 'ih-control-bar';
      markOwned(bar);
      bar.append(createControl(doc, true));
      unit.element.append(bar);
    }
  };

  const process = (roots: readonly Element[]) => {
    const includeReels = showInReels && isReelsRoute(win.location.pathname);
    const wanted = findUnits(roots, { includeReels, includePostPages: true }).filter((unit) => allowed(unit) && !unit.element.querySelector(CONTROL_SELECTOR));
    const plans = wanted.map(plan);
    for (const planned of plans) ensureControl(planned);
  };

  const copyFor = async (control: Element) => {
    const unit = unitForControl(control);
    const ref = unit ? resolveMediaRef(unit, win) : null;
    let state: ControlState;
    if (!ref) {
      state = 'error';
      announce(MESSAGES.notFound);
    } else {
      const copied = await writeClipboardText(canonicalUrl(ref), doc);
      if (scope.disposed) return;
      state = copied ? 'copied' : 'error';
      announce(copied ? MESSAGES.copied : MESSAGES.copyFailed);
    }
    setState(control, state);
    if (!ref) (control as HTMLElement).title = MESSAGES.notFound;
    scope.clearTimeout(resetTimers.get(control));
    resetTimers.set(
      control,
      scope.timeout(() => setState(control, 'idle'), RESET_AFTER_MS),
    );
  };

  const controlFrom = (event: Event): Element | null => {
    const target = event.target as Element | null;
    return typeof target?.closest === 'function' ? target.closest(CONTROL_SELECTOR) : null;
  };

  // Event delegation in the capture phase: Instagram's handlers never see our clicks.
  scope.listen(
    doc,
    'click',
    (event) => {
      const control = controlFrom(event);
      if (!control) return;
      event.preventDefault();
      event.stopPropagation();
      void copyFor(control);
    },
    { capture: true },
  );
  const isolateKeys = (event: KeyboardEvent) => {
    if ((event.key === 'Enter' || event.key === ' ') && controlFrom(event)) event.stopPropagation();
  };
  scope.listen(doc, 'keydown', isolateKeys, { capture: true });
  scope.listen(doc, 'keyup', isolateKeys, { capture: true });

  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
}

export const copyCleanLinkModule: FeatureModule = {
  id: COPY_CLEAN_LINK.id,
  styles: INJECTED_CONTROL_STYLES,
  detect: ({ doc }) => (doc.body ? null : 'The page has no document body yet.'),
  start: startCopyCleanLink,
};
