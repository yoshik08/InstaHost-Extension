/**
 * Full-size photos (FEATURES.md: media.viewer-zoom). A button in each post's
 * action row opens the photo on screen in InstaHost's image viewer
 * (src/ui/image-viewer.ts) at the largest size in its srcset. In a carousel
 * it is the slide in view. No request is made: Instagram already sent the
 * address to the page. Videos are not opened.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { isAllowedMediaUrl } from '../../core/downloads/protocol';
import { findActionRow, findUnits, unitForControl } from '../../instagram/media';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { ImageViewer } from '../../ui/image-viewer';
import { PHOTO_VIEWER } from '../catalog';
import { largestFromSrcset } from '../story-tools';

export const CONTROL_NAME = 'photo-viewer';
const CONTROL_SELECTOR = `[data-instahost-control="${CONTROL_NAME}"]`;
/** Images whose largest srcset size is below this are avatars or thumbnails (up to about 320px), not the post (up to 1080px). */
const MIN_PHOTO_WIDTH = 480;

const STYLES = `${INJECTED_CONTROL_STYLES}
.ih-control${CONTROL_SELECTOR} svg { display: block; }
`;

const widest = (srcset: string) =>
  Math.max(0, ...srcset.split(',').map((part) => Number.parseFloat(part.trim().split(/\s+/)[1] ?? '0') || 0));

/** The post's photos (not avatars), and its videos, in document order. */
export function postMedia(post: Element): Array<HTMLImageElement | HTMLVideoElement> {
  return Array.from(post.querySelectorAll<HTMLImageElement | HTMLVideoElement>('img[srcset], video')).filter(
    (el) => !el.closest('[data-instahost]') && (el instanceof HTMLVideoElement || widest(el.getAttribute('srcset') ?? '') >= MIN_PHOTO_WIDTH),
  );
}

/**
 * The media item in view: the one whose centre lies inside the post's box (a carousel moves the others
 * out of it). Without layout (or if none is inside), the first.
 */
export function shownItem(post: Element): HTMLImageElement | HTMLVideoElement | null {
  const items = postMedia(post);
  const box = post.getBoundingClientRect();
  if (box.width > 0) {
    for (const item of items) {
      const r = item.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      if (r.width > 0 && cx >= box.left && cx <= box.right) return item;
    }
  }
  return items[0] ?? null;
}

function startPhotoViewer(ctx: FeatureContext): void {
  const { doc, scope, dom } = ctx;
  let viewer: ImageViewer | null = null;

  const ensure = (roots: readonly Element[]) => {
    for (const unit of findUnits(roots, { includeReels: false })) {
      const post = unit.element;
      if (post.querySelector(CONTROL_SELECTOR) || !postMedia(post).some((m) => m instanceof HTMLImageElement)) continue;
      const placement = findActionRow(post);
      if (!placement) continue;
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'ih-control';
      button.setAttribute('data-instahost', '');
      button.setAttribute('data-instahost-control', CONTROL_NAME);
      button.setAttribute('aria-label', 'View photo full size');
      button.title = 'View photo full size (InstaHost)';
      button.append(createIcon(doc, 'expand'));
      // After Share and InstaHost's own buttons beside it (Copy clean link, Download).
      let after = placement.after;
      while (after?.nextElementSibling?.matches('[data-instahost-control="copy-clean-link"], [data-instahost-control="download"]')) after = after.nextElementSibling;
      if (after) after.after(button);
      else placement.row.append(button);
    }
  };

  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>(CONTROL_SELECTOR);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const post = unitForControl(button)?.element;
      const item = post ? shownItem(post) : null;
      if (!(item instanceof HTMLImageElement)) {
        button.title = 'This slide is a video; only photos open full size';
        return;
      }
      const url = largestFromSrcset(item.getAttribute('srcset') ?? '') ?? item.currentSrc;
      if (!url || !isAllowedMediaUrl(url)) return;
      viewer ??= new ImageViewer(doc, scope);
      viewer.open({ url, label: item.alt?.trim() || 'Photo' }, button);
    },
    { capture: true },
  );

  ensure([doc.body]);
  scope.add(dom.subscribe(ensure));
  scope.add(() => {
    for (const button of Array.from(doc.querySelectorAll(CONTROL_SELECTOR))) button.remove();
  });
}

export const photoViewerModule: FeatureModule = {
  id: PHOTO_VIEWER.id,
  styles: STYLES,
  start: startPhotoViewer,
};
