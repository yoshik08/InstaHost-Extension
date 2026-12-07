import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountWatcher, detectAccount, findNavigation, usernameFromHref } from '../src/instagram/account';
import { DomWatcher } from '../src/instagram/dom-watcher';
import {
  feedPage,
  feedPageAs,
  feedPost,
  FIXTURE_ACCOUNT,
  loginPage,
  messagesPage,
  navBar,
  reelItem,
  reelsPage,
  storyViewerPage,
} from './fixtures/instagram';

function render(html: string): void {
  document.body.innerHTML = html;
}

describe('usernameFromHref', () => {
  it('reads profile links', () => {
    expect(usernameFromHref('/Some.User_1/')).toBe('some.user_1');
    expect(usernameFromHref('/someone')).toBe('someone');
    expect(usernameFromHref('https://www.instagram.com/someone/')).toBe('someone');
    expect(usernameFromHref('https://instagram.com/someone/?hl=en')).toBe('someone');
  });

  it('rejects Instagram pages, deeper paths and other sites', () => {
    for (const href of [
      '/',
      '/explore/',
      '/reels/',
      '/direct/inbox/',
      '/p/ABC/',
      '/someone/tagged/',
      '/accounts/edit/',
      'https://www.threads.com/someone/',
      'https://evil.example/someone/',
      '/bad%20name/',
      'javascript:alert(1)',
    ]) {
      expect(usernameFromHref(href), href).toBeNull();
    }
  });
});

describe('detectAccount', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('reads the signed-in account from the sidebar on feed, reels and messages pages', () => {
    for (const page of [feedPage(feedPost('AAA111')), reelsPage(reelItem('R1')), messagesPage()]) {
      render(page);
      expect(detectAccount(document)).toBe(FIXTURE_ACCOUNT);
    }
  });

  it('reads it from the bottom bar of a narrow window', () => {
    render(`<div id="ig-root"><main role="main">${feedPost('AAA111')}</main>${navBar('narrow.user', 'bottom')}</div>`);
    expect(detectAccount(document)).toBe('narrow.user');
  });

  it('never takes a post author for the signed-in account', () => {
    render(feedPageAs(null, feedPost('AAA111'), feedPost('BBB222')));
    expect(findNavigation(document)).not.toBeNull();
    expect(detectAccount(document)).toBeNull();
  });

  it('finds nothing without a navigation bar: login page and full-screen story viewer', () => {
    render(loginPage());
    expect(detectAccount(document)).toBeNull();
    render(storyViewerPage());
    expect(detectAccount(document)).toBeNull();
  });

  it('refuses to guess when the navigation bar links to two profiles', () => {
    render(feedPage(feedPost('AAA111')));
    const extra = document.createElement('div');
    extra.innerHTML = '<a href="/other.user/"><img alt="" src="data:,"></a>';
    document.querySelector('.sidebar-links')?.append(extra);
    expect(detectAccount(document)).toBeNull();
  });

  it('does not treat a page region holding Explore and Reels links as the navigation bar', () => {
    render(
      `<div id="ig-root"><main role="main"><a href="/explore/">Explore</a><a href="/reels/">Reels</a>${feedPost('AAA111')}</main></div>`,
    );
    expect(findNavigation(document)).toBeNull();
    expect(detectAccount(document)).toBeNull();
  });
});

describe('AccountWatcher', () => {
  let dom: DomWatcher;
  let changes: string[];
  let watcher: AccountWatcher;

  beforeEach(() => {
    document.body.innerHTML = '';
    dom = new DomWatcher(document, { delayMs: 0 });
    changes = [];
    watcher = new AccountWatcher(document, dom, (account) => changes.push(account));
  });

  afterEach(() => {
    watcher.stop();
  });

  it('reports the account found at start', () => {
    render(feedPage());
    watcher.start();
    expect(changes).toEqual([FIXTURE_ACCOUNT]);
    expect(watcher.current).toBe(FIXTURE_ACCOUNT);
  });

  it('reports an account once Instagram renders the navigation bar', () => {
    render('<div id="ig-root"></div>');
    watcher.start();
    expect(changes).toEqual([]);
    document.getElementById('ig-root')!.innerHTML = feedPage();
    dom.flushNow();
    expect(changes).toEqual([FIXTURE_ACCOUNT]);
  });

  it('reports a switch to another account, and nothing for re-renders of the same one', () => {
    render(feedPage());
    watcher.start();
    render(feedPage(feedPost('AAA111')));
    dom.flushNow();
    expect(changes).toEqual([FIXTURE_ACCOUNT]);
    render(feedPageAs('second.user'));
    dom.flushNow();
    expect(changes).toEqual([FIXTURE_ACCOUNT, 'second.user']);
  });

  it('notices an href change on the same profile link', () => {
    render(feedPage());
    watcher.start();
    document.querySelector('[data-test="nav-profile"]')!.setAttribute('href', '/renamed.user/');
    watcher.check();
    expect(changes).toEqual([FIXTURE_ACCOUNT, 'renamed.user']);
  });

  it('keeps the account when the navigation bar disappears (story viewer)', () => {
    render(feedPage());
    watcher.start();
    render(storyViewerPage());
    dom.flushNow();
    expect(watcher.current).toBe(FIXTURE_ACCOUNT);
    expect(changes).toEqual([FIXTURE_ACCOUNT]);
  });

  it('skips the page scan while the profile link it read is unchanged', () => {
    render(feedPage());
    watcher.start();
    const spy = vi.spyOn(document, 'querySelectorAll');
    for (let i = 0; i < 5; i++) watcher.check();
    expect(spy).not.toHaveBeenCalled();
  });

  it('releases its DOM subscription when stopped', () => {
    render(feedPage());
    watcher.start();
    expect(dom.observing).toBe(true);
    watcher.stop();
    expect(dom.observing).toBe(false);
    expect(watcher.running).toBe(false);
  });
});
