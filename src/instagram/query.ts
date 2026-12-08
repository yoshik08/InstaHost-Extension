/**
 * The shared DOM watcher reports the top-most added elements, and an added
 * element may itself be what a feature looks for (a link, a count, a tray item
 * Instagram rendered again on its own). `querySelectorAll` searches only below
 * the root, so features use this instead.
 */
export function queryWithin<T extends Element = Element>(root: ParentNode, selector: string): T[] {
  const found = Array.from(root.querySelectorAll<T>(selector));
  if (root instanceof Element && root.matches(selector)) found.unshift(root as T);
  return found;
}
