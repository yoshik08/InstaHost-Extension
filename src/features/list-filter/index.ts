/**
 * Find in lists (FEATURES.md: profile.list-filter). Instagram shows
 * followers, following, likes and story viewers as a list of accounts in a
 * dialog. This adds a search box above such a list that narrows the rows
 * loaded so far to those whose username or name contains what you type.
 *
 * A dialog is such a list when it shows at least ACCOUNT_LIST.minRows
 * distinct profile links. A row is the largest element around one profile
 * link that holds no other account's link. Rows are hidden with one attribute
 * of its own; rows Instagram loads later are checked as they arrive.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { ACCOUNT_LIST as SELECT, RESERVED_ROOT_PATHS } from '../../instagram/selectors';
import { LIST_FILTER } from '../catalog';

export const ROW_HIDDEN_ATTR = 'data-instahost-filtered';
export const FILTER_NAME = 'list-filter';

const USERNAME = /^[a-z0-9._]{1,30}$/;

/** The username a link points to, when it is a profile link. */
export function profileOf(link: Element): string | null {
  const match = /^\/([^/?#]+)\/?$/.exec(link.getAttribute('href') ?? '');
  if (!match) return null;
  const name = match[1]!.toLowerCase();
  return USERNAME.test(name) && !RESERVED_ROOT_PATHS.has(name) ? name : null;
}

/** Lower-case, without accents, spaces collapsed: "Zoë  K" and "zoe k" match. */
export function fold(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The account rows of a list in `dialog`, and the element holding them; null when it is not a list of accounts. */
export function accountRows(dialog: Element): { container: Element; rows: Element[] } | null {
  const links = Array.from(dialog.querySelectorAll(SELECT.profileLink)).filter((link) => !link.closest('[data-instahost]'));
  const byUser = new Map<string, Element>();
  for (const link of links) {
    const user = profileOf(link);
    if (user && !byUser.has(user)) byUser.set(user, link);
  }
  if (byUser.size < SELECT.minRows) return null;
  const rows: Element[] = [];
  for (const [user, link] of byUser) {
    let row: Element = link;
    for (let depth = 0; depth < 12; depth++) {
      const parent: Element | null = row.parentElement;
      if (!parent || parent === dialog) break;
      const others = Array.from(parent.querySelectorAll(SELECT.profileLink)).some((other) => {
        const name = profileOf(other);
        return name !== null && name !== user;
      });
      if (others) break;
      row = parent;
    }
    rows.push(row);
  }
  const container = rows[0]!.parentElement;
  if (!container || !rows.every((row) => row.parentElement === container)) return null;
  return { container, rows };
}

const STYLES = `
[${ROW_HIDDEN_ATTR}] { display: none !important; }
[data-instahost-control="${FILTER_NAME}"] {
  box-sizing: border-box; display: grid; gap: 6px; padding: 8px 16px 12px;
  font: 400 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: inherit;
}
/* Drawn like Instagram's own search field: filled, no border, 8px corners. */
[data-instahost-control="${FILTER_NAME}"] input {
  box-sizing: border-box; width: 100%; height: 36px; padding: 0 14px; border: 0; border-radius: 8px;
  background: color-mix(in srgb, currentColor 12%, transparent); color: inherit; font: inherit; outline: none;
}
[data-instahost-control="${FILTER_NAME}"] input::placeholder { color: color-mix(in srgb, currentColor 55%, transparent); }
[data-instahost-control="${FILTER_NAME}"] input:focus-visible { box-shadow: 0 0 0 2px #4cb5f9; }
[data-instahost-control="${FILTER_NAME}"] output { color: color-mix(in srgb, currentColor 62%, transparent); font-size: 12px; }
[data-instahost-control="${FILTER_NAME}"] output:empty { display: none; }
`;

function startListFilter(ctx: FeatureContext): void {
  const { doc, scope, dom } = ctx;
  /** One box per list container. */
  const boxes = new Map<Element, { input: HTMLInputElement; status: HTMLOutputElement; box: HTMLElement }>();

  scope.add(() => {
    for (const { box } of boxes.values()) box.remove();
    boxes.clear();
    for (const row of Array.from(doc.querySelectorAll(`[${ROW_HIDDEN_ATTR}]`))) row.removeAttribute(ROW_HIDDEN_ATTR);
  });

  const apply = (container: Element) => {
    const entry = boxes.get(container);
    if (!entry) return;
    const query = fold(entry.input.value);
    const rows = Array.from(container.children).filter((row) => row !== entry.box && !row.matches('[data-instahost]'));
    let shown = 0;
    for (const row of rows) {
      const match = !query || fold(row.textContent ?? '').includes(query);
      row.toggleAttribute(ROW_HIDDEN_ATTR, !match);
      if (match) shown++;
    }
    entry.status.textContent = query ? `Showing ${shown} of ${rows.length} loaded. Scroll the list to load more.` : '';
  };

  const attach = (dialog: Element) => {
    if (dialog.closest('[data-instahost]')) return;
    const found = accountRows(dialog);
    if (!found) return;
    const { container } = found;
    if (boxes.has(container)) {
      apply(container);
      return;
    }
    const box = doc.createElement('div');
    box.setAttribute('data-instahost', '');
    box.setAttribute('data-instahost-control', FILTER_NAME);
    const input = doc.createElement('input');
    input.type = 'search';
    input.placeholder = 'Find in this list';
    input.setAttribute('aria-label', 'Find in this list (InstaHost)');
    input.autocomplete = 'off';
    input.spellcheck = false;
    const status = doc.createElement('output');
    status.setAttribute('aria-live', 'polite');
    box.append(input, status);
    input.addEventListener('input', () => apply(container));
    // Typing stays in the box: Instagram's dialog shortcuts and Escape-to-close wait until the box is empty.
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (!input.value) return; // an empty box lets Escape close the dialog as usual
        input.value = '';
        apply(container);
        event.preventDefault();
      }
      event.stopPropagation();
    });
    boxes.set(container, { input, status, box });
    container.before(box);
  };

  const process = (roots: readonly Element[]) => {
    // Forget lists that left the page.
    for (const [container, { box }] of boxes) {
      if (!container.isConnected) {
        box.remove();
        boxes.delete(container);
      }
    }
    const dialogs = new Set<Element>();
    for (const root of roots) {
      const owner = root.closest(SELECT.dialog);
      if (owner) dialogs.add(owner);
      for (const dialog of Array.from(root.querySelectorAll(SELECT.dialog))) dialogs.add(dialog);
    }
    for (const dialog of dialogs) attach(dialog);
  };

  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
}

export const listFilterModule: FeatureModule = {
  id: LIST_FILTER.id,
  styles: STYLES,
  start: startListFilter,
};
