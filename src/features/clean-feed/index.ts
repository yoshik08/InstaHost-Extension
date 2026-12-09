/**
 * Clean feed (FEATURES.md: filter.clean-feed). Quietly removes what
 * Instagram inserts: sponsored posts, suggested posts and accounts, Meta AI
 * and Threads promotions. "As if nothing happened": items vanish with no
 * placeholder, and come back the moment the feature stops.
 *
 * Hiding is one attribute plus one stylesheet, so stopping restores every
 * item by removing the attribute. Only added subtrees are examined; a post
 * whose content is replaced (recycled nodes) is examined again and shown if
 * its label no longer matches.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { CLEAN_FEED as SELECT, FOLLOW_TEXTS, SELECTORS } from '../../instagram/selectors';
import { CLEAN_FEED } from '../catalog';

export const HIDDEN_ATTR = 'data-instahost-hidden';

export type HiddenReason = 'sponsored' | 'suggested-post' | 'suggested-reels' | 'ai' | 'suggested-accounts' | 'meta-ai' | 'threads' | 'live';

/** Texts at the top of a post, where Instagram prints "Sponsored" or "Suggested for you". */
export function headerTexts(article: Element, limit = SELECT.headerTextNodes): string[] {
  const doc = article.ownerDocument;
  const walker = doc.createTreeWalker(article, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: string[] = [];
  for (let node = walker.nextNode(); node && texts.length < limit; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    if (text) texts.push(text);
  }
  return texts;
}

function textIn(texts: readonly string[], labels: readonly string[]): boolean {
  return texts.some((text) => labels.includes(text));
}

/** The block a "Suggested for you" heading belongs to: the nearest ancestor holding several Follow buttons. */
export function suggestionsBlock(heading: Element): Element | null {
  let node = heading.parentElement;
  for (let depth = 0; node && depth < SELECT.blockMaxDepth; depth++, node = node.parentElement) {
    if (node.matches('main, body, [role="main"]') || node.querySelector(SELECTORS.postContainer)) return null;
    const follows = Array.from(node.querySelectorAll('button, [role="button"]')).filter((b) =>
      FOLLOW_TEXTS.has(b.textContent?.trim() ?? ''),
    );
    if (follows.length >= SELECT.blockMinFollowButtons) return node;
  }
  return null;
}

/** The block a "Suggested reels" heading belongs to: the nearest ancestor holding at least two reel links and no post. */
export function reelsBlock(heading: Element): Element | null {
  let node = heading.parentElement;
  for (let depth = 0; node && depth < SELECT.blockMaxDepth; depth++, node = node.parentElement) {
    if (node.matches('main, body, [role="main"]') || node.querySelector(SELECTORS.postContainer)) return null;
    if (node.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"]').length >= 2) return node;
  }
  return null;
}

function startCleanFeed(ctx: FeatureContext): void {
  const { doc, scope, values, dom } = ctx;
  const on = {
    sponsored: values[CLEAN_FEED.sponsored] === true,
    suggestedPosts: values[CLEAN_FEED.suggestedPosts] === true,
    suggestedAccounts: values[CLEAN_FEED.suggestedAccounts] === true,
    metaAi: values[CLEAN_FEED.metaAi] === true,
    threads: values[CLEAN_FEED.threads] === true,
    sensitive: values[CLEAN_FEED.sensitive] === true,
    lives: values[CLEAN_FEED.lives] === true,
    suggestedReels: values[CLEAN_FEED.suggestedReels] === true,
    ai: values[CLEAN_FEED.aiPosts] === true,
  };
  /** Covers already opened, so a user who covers a post again is not overridden. */
  const opened = new WeakSet<Element>();

  const hide = (element: Element, reason: HiddenReason) => {
    if (element.getAttribute(HIDDEN_ATTR) !== reason) element.setAttribute(HIDDEN_ATTR, reason);
  };
  // Everything comes back when the feature stops.
  scope.add(() => {
    for (const element of Array.from(doc.querySelectorAll(`[${HIDDEN_ATTR}]`))) element.removeAttribute(HIDDEN_ATTR);
  });

  const checkPost = (article: Element) => {
    const texts = headerTexts(article);
    if (on.sponsored && textIn(texts, SELECT.sponsoredLabels)) hide(article, 'sponsored');
    else if (on.suggestedPosts && textIn(texts, SELECT.suggestedPostLabels)) hide(article, 'suggested-post');
    else if (on.suggestedReels && textIn(texts, SELECT.suggestedReelLabels)) hide(article, 'suggested-reels');
    else if (on.ai && textIn(texts, SELECT.aiLabels)) hide(article, 'ai');
    else if (article.hasAttribute(HIDDEN_ATTR)) article.removeAttribute(HIDDEN_ATTR); // recycled for a normal post
  };

  /** Press Instagram's own "See post" button, only inside a cover that says "Sensitive content". */
  const openSensitiveCovers = (root: Element) => {
    for (const button of Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"]'))) {
      if (opened.has(button) || button.closest('[data-instahost]')) continue;
      if (!(SELECT.sensitiveRevealTexts as readonly string[]).includes(button.textContent?.trim() ?? '')) continue;
      // Never look beyond the button's own post (the feed holds other posts' covers).
      const post = button.closest(SELECTORS.postContainer);
      let cover: Element | null = button.parentElement;
      let found = false;
      for (let depth = 0; cover && depth < SELECT.sensitiveMaxDepth && !found; depth++, cover = cover === post ? null : cover.parentElement) {
        if (!post && cover.querySelector(SELECTORS.postContainer)) break;
        found = Array.from(cover.querySelectorAll('span, div, h2, h3, p')).some(
          (el) => el.childElementCount === 0 && (SELECT.sensitiveLabels as readonly string[]).includes(el.textContent?.trim() ?? ''),
        );
      }
      if (!found) continue;
      opened.add(button);
      button.click();
    }
  };

  const process = (roots: readonly Element[]) => {
    for (const root of roots) {
      const posts = new Set<Element>();
      const owner = root.closest(SELECTORS.postContainer);
      if (owner) posts.add(owner);
      for (const post of Array.from(root.querySelectorAll(SELECTORS.postContainer))) posts.add(post);
      if (on.sponsored || on.suggestedPosts || on.suggestedReels || on.ai) for (const post of posts) checkPost(post);

      if (on.suggestedReels) {
        // A row of suggested reels outside any post: the block under its heading that holds reel links.
        const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!(SELECT.suggestedReelLabels as readonly string[]).includes(node.textContent?.trim() ?? '')) continue;
          const heading = node.parentElement;
          if (!heading || heading.closest(`${SELECTORS.postContainer}, [data-instahost]`)) continue;
          const block = reelsBlock(heading);
          if (block) hide(block, 'suggested-reels');
        }
      }

      if (on.suggestedAccounts) {
        const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent?.trim() ?? '';
          if (!(SELECT.suggestedAccountsLabels as readonly string[]).includes(text)) continue;
          const heading = node.parentElement;
          if (!heading || heading.closest(SELECTORS.postContainer)) continue;
          const block = suggestionsBlock(heading);
          if (block) hide(block, 'suggested-accounts');
        }
      }
      if (on.metaAi) {
        for (const element of Array.from(root.querySelectorAll(SELECT.metaAi))) {
          hide(element.closest('a, button, [role="button"], [role="link"]') ?? element, 'meta-ai');
        }
      }
      if (on.threads) {
        for (const link of Array.from(root.querySelectorAll(SELECT.threadsLink))) hide(link, 'threads');
      }
      if (on.sensitive) openSensitiveCovers(root);
      if (on.lives) {
        // A live broadcast in the stories tray: an item carrying a whole-text "LIVE" badge.
        for (const item of Array.from(root.querySelectorAll(SELECT.trayItem))) {
          const badge = Array.from(item.querySelectorAll('span, div')).some(
            (el) => el.childElementCount === 0 && (SELECT.liveLabels as readonly string[]).includes(el.textContent?.trim() ?? ''),
          );
          if (badge) hide(item.closest('li') ?? item, 'live');
        }
      }
    }
  };

  scope.add(dom.subscribe(process));
  if (doc.body) process([doc.body]);
}

export const cleanFeedModule: FeatureModule = {
  id: CLEAN_FEED.id,
  styles: `[${HIDDEN_ATTR}]{display:none!important}`,
  start: startCleanFeed,
};
