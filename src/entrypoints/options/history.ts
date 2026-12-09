/**
 * Dashboard: "Your history". Shows, for one Instagram account at a time, the
 * profiles visited (Profile tools) and the posts downloaded (Downloads), with
 * ways to forget one entry or clear a list. Everything shown is read from
 * this browser's storage under accountDataKey(account, …).
 */
import { storage } from 'wxt/utils/storage';
import type { Directory } from '../../core/accounts/directory';
import { handle } from '../../core/accounts/view';
import { clearHistory, historyKey, loadHistory, type DownloadRecord } from '../../features/downloads/history';
import { analyze, clearSnapshots, countsKey, loadCounts, loadSnapshots, snapshotsKey } from '../../features/follower-analysis/snapshots';
import { growthChart, growthTable } from '../../ui/growth-chart';
import { clearUsage, loadUsage, usageKey, type UsageLog } from '../../features/reel-limits/usage';
import { clearVisits, forgetVisit, loadVisits, visitsKey, type ProfileVisit } from '../../features/profile-tools/visits';
import { clearNotifications, loadNotifications, normalizeNotifications, notificationsKey, searchNotifications, type NotificationRecord } from '../../features/notification-history/store';
import { clearRequests, forgetRequest, loadRequests, normalizeRequests, requestsKey, type FollowRequest } from '../../features/follow-requests/log';
import { h, uniqueId } from '../../ui/dom';
import { createNotesCard } from './notes';
import { createWatchlistCard } from './watchlist';

const SHOWN = 100;

export function relativeTime(then: number, now = Date.now()): string {
  const seconds = Math.round((then - now) / 1000);
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

export interface HistorySection {
  element: HTMLElement;
  update(directory: Directory): void;
}

export function createHistorySection(): HistorySection {
  const selectId = uniqueId('history-account');
  const select = h('select', { class: 'ih-select', attrs: { id: selectId } });
  const picker = h(
    'div',
    { class: 'ih-history-picker' },
    h('label', { text: 'Instagram account', attrs: { for: selectId } }),
    select,
  );
  const empty = h('p', { class: 'ih-muted', text: 'No Instagram account has been seen in this browser yet. Open Instagram while signed in first.' });
  const status = h('p', { class: 'ih-sr-only', attrs: { role: 'status' } });

  const list = (title: string, emptyText: string, clearLabel: string) => {
    const titleId = uniqueId('history-list');
    const items = h('ul', { class: 'ih-list', attrs: { 'aria-labelledby': titleId } });
    const none = h('p', { class: 'ih-muted', text: emptyText });
    const clear = h('button', { class: 'ih-btn ih-btn-quiet-danger', text: clearLabel, attrs: { type: 'button' } });
    const confirmRow = h('div', { class: 'ih-actions', attrs: { hidden: '', role: 'group', 'aria-label': `${clearLabel}?` } });
    const element = h(
      'div',
      { class: 'ih-card ih-history-list' },
      h('div', { class: 'ih-history-head' }, h('h3', { text: title, attrs: { id: titleId } }), clear),
      confirmRow,
      none,
      items,
    );
    return { element, items, none, clear, confirmRow };
  };

  const visits = list('Profiles you visited', 'Nothing yet. Turn on “Remember profiles I visit” under Profile tools to start a list.', 'Clear visits');
  const reels = list('Time on Reels', 'Nothing yet. Turn on Reel limits to see how much Reels you watch each day.', 'Clear Reels usage');
  const followers = list('Follower analysis', 'Nothing yet. Open your own profile on Instagram and use the Follower analysis button.', 'Clear scans');
  // Growth across scans: followers and following as two small charts (different scales, so never one axis).
  const growth = h('div', { class: 'ih-growth-row', attrs: { hidden: '' } });
  followers.element.insertBefore(growth, followers.items);
  const watchlist = createWatchlistCard();
  const notes = createNotesCard();
  const requests = list('Follow requests you sent', 'Nothing yet. Turn on Follow requests log under Profiles to keep a list of the requests you send.', 'Clear requests');
  const notifications = list('Notifications you saw', 'Nothing yet. Turn on Notification history under Profiles, then open Instagram’s Notifications.', 'Clear notifications');
  const notificationSearchId = uniqueId('notification-search');
  const notificationSearch = h('input', {
    class: 'ih-input',
    attrs: { id: notificationSearchId, type: 'search', placeholder: 'Search, for example “comment alex”', autocomplete: 'off', spellcheck: 'false' },
  });
  const notificationCount = h('p', { class: 'ih-muted', attrs: { 'aria-live': 'polite' } });
  notifications.element.insertBefore(
    h('div', { class: 'ih-list-field' }, h('label', { text: 'Search notifications', attrs: { for: notificationSearchId } }), notificationSearch, notificationCount),
    notifications.none,
  );
  let notificationRecords: NotificationRecord[] = [];
  const downloads = list('Posts you downloaded', 'Nothing yet. Posts you save with the Downloads button appear here.', 'Clear download history');

  const element = h(
    'section',
    { class: 'ih-category', attrs: { id: 'history', 'aria-labelledby': 'history-title' } },
    h('h2', { text: 'Your history', attrs: { id: 'history-title', tabindex: '-1' } }),
    h('p', {
      class: 'ih-muted',
      text: 'Kept only in this browser, separately for each Instagram account, and never sent anywhere. Forgetting an account under Profiles and accounts deletes its history too.',
    }),
    picker,
    empty,
    visits.element,
    reels.element,
    followers.element,
    watchlist.element,
    notes.element,
    requests.element,
    notifications.element,
    downloads.element,
    status,
  );

  let account: string | null = null;
  let unwatch: Array<() => void> = [];

  const askToClear = (target: ReturnType<typeof list>, label: string, run: () => Promise<void>) => {
    const yes = h('button', { class: 'ih-btn ih-btn-danger', text: label, attrs: { type: 'button' } });
    const no = h('button', { class: 'ih-btn', text: 'Cancel', attrs: { type: 'button' } });
    target.confirmRow.replaceChildren(yes, no);
    target.confirmRow.hidden = false;
    yes.focus();
    const done = () => {
      target.confirmRow.hidden = true;
      target.confirmRow.replaceChildren();
      target.clear.focus();
    };
    no.addEventListener('click', done);
    yes.addEventListener('click', () => {
      run()
        .then(() => (status.textContent = 'Cleared.'))
        .catch(() => (status.textContent = "Couldn't clear it."))
        .finally(done);
    });
  };

  visits.clear.addEventListener('click', () => {
    if (account) askToClear(visits, 'Yes, clear visits', () => clearVisits(account!));
  });
  reels.clear.addEventListener('click', () => {
    if (account) askToClear(reels, 'Yes, clear usage', () => clearUsage(account!));
  });
  followers.clear.addEventListener('click', () => {
    if (account) askToClear(followers, 'Yes, clear scans', () => clearSnapshots(account!));
  });
  notifications.clear.addEventListener('click', () => {
    if (account) askToClear(notifications, 'Yes, clear notifications', () => clearNotifications(account!));
  });
  requests.clear.addEventListener('click', () => {
    if (account) askToClear(requests, 'Yes, clear requests', () => clearRequests(account!));
  });
  downloads.clear.addEventListener('click', () => {
    if (account) askToClear(downloads, 'Yes, clear history', () => clearHistory(account!));
  });

  const renderVisits = (records: readonly ProfileVisit[]) => {
    visits.none.hidden = records.length > 0;
    visits.clear.hidden = records.length === 0;
    visits.items.replaceChildren(
      ...records.slice(0, SHOWN).map((visit) => {
        const forget = h('button', {
          class: 'ih-btn ih-btn-quiet-danger',
          text: 'Forget',
          attrs: { type: 'button', 'aria-label': `Forget ${handle(visit.username)}` },
        });
        forget.addEventListener('click', () => {
          if (!account) return;
          forgetVisit(account, visit.username)
            .then(() => (status.textContent = `${handle(visit.username)} forgotten.`))
            .catch(() => (status.textContent = "Couldn't forget it."));
        });
        return h(
          'li',
          { class: 'ih-list-item' },
          h(
            'div',
            { class: 'ih-list-text' },
            h('a', {
              class: 'ih-list-title',
              text: handle(visit.username),
              attrs: { href: `https://www.instagram.com/${visit.username}/`, target: '_blank', rel: 'noopener noreferrer' },
            }),
            h('span', {
              class: 'ih-list-detail',
              text: `${visit.count === 1 ? '1 visit' : `${visit.count} visits`} · last ${relativeTime(visit.last)}`,
            }),
          ),
          h('div', { class: 'ih-actions' }, forget),
        );
      }),
    );
  };

  const renderReels = (log: UsageLog) => {
    const days = Object.keys(log).sort().reverse();
    reels.none.hidden = days.length > 0;
    reels.clear.hidden = days.length === 0;
    const dateText = new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long' });
    reels.items.replaceChildren(
      ...days.map((day) => {
        const usage = log[day]!;
        const [y, m, d] = day.split('-').map(Number);
        const minutes = Math.round(usage.ms / 60_000);
        const parts = [minutes === 1 ? '1 minute' : `${minutes} minutes`, usage.reels === 1 ? '1 reel' : `${usage.reels} reels`];
        if (usage.extraMinutes > 0) parts.push(`${usage.extraMinutes} extra minutes allowed`);
        return h(
          'li',
          { class: 'ih-list-item' },
          h(
            'div',
            { class: 'ih-list-text' },
            h('span', { class: 'ih-list-title', text: dateText.format(new Date(y!, m! - 1, d!)) }),
            h('span', { class: 'ih-list-detail', text: parts.join(' · ') }),
          ),
        );
      }),
    );
  };

  const renderFollowers = async (target: string) => {
    const [snapshots, counts] = await Promise.all([loadSnapshots(target), loadCounts(target)]);
    if (account !== target) return;
    const latest = snapshots[0];
    followers.none.hidden = latest !== undefined;
    followers.clear.hidden = latest === undefined;
    growth.hidden = counts.length === 0;
    growth.replaceChildren(
      ...(counts.length
        ? [
            growthChart('Followers', counts.map((c) => ({ at: c.at, value: c.followers }))).element,
            growthChart('Following', counts.map((c) => ({ at: c.at, value: c.following }))).element,
            ...(counts.length > 1 ? [growthTable(['Followers', 'Following'], counts.map((c) => ({ at: c.at, values: [c.followers, c.following] })))] : []),
          ]
        : []),
    );
    if (!latest) {
      followers.items.replaceChildren();
      return;
    }
    const result = analyze(latest, snapshots[1] ?? null);
    const row = (title: string, detail: string, names: readonly string[] = []) =>
      h(
        'li',
        { class: 'ih-list-item' },
        h(
          'div',
          { class: 'ih-list-text' },
          h('span', { class: 'ih-list-title', text: title }),
          h('span', { class: 'ih-list-detail', text: names.length ? `${detail}: ${names.slice(0, 50).map((n) => handle(n)).join(', ')}${names.length > 50 ? `, and ${names.length - 50} more` : ''}` : detail }),
        ),
      );
    const names = (pairs: readonly [string, string][] | null) => (pairs ?? []).map((p) => p[1]);
    followers.items.replaceChildren(
      row(`Last scan ${relativeTime(latest.at)}`, `${latest.followers.length.toLocaleString('en')} followers, ${latest.following.length.toLocaleString('en')} following`),
      row(`Not following you back: ${result.notFollowingBack.length.toLocaleString('en')}`, result.notFollowingBack.length ? 'Accounts' : 'None', names(result.notFollowingBack)),
      row(`Following you, not followed back: ${result.fans.length.toLocaleString('en')}`, result.fans.length ? 'Accounts' : 'None', names(result.fans)),
      row(
        result.newFollowers ? `New followers since the previous scan: ${result.newFollowers.length}` : 'New followers: after your next scan',
        result.newFollowers?.length ? 'Accounts' : result.newFollowers ? 'None' : 'Scan again later to compare',
        names(result.newFollowers),
      ),
      row(
        result.lostFollowers ? `Lost followers since the previous scan: ${result.lostFollowers.length}` : 'Lost followers: after your next scan',
        result.lostFollowers?.length ? 'Accounts' : result.lostFollowers ? 'None' : 'Scan again later to compare',
        names(result.lostFollowers),
      ),
    );
  };

  const REQUEST_STATE: Record<FollowRequest['state'], string> = {
    pending: 'pending',
    accepted: 'accepted',
    ended: 'no longer pending',
  };
  const renderRequests = (records: readonly FollowRequest[]) => {
    requests.none.hidden = records.length > 0;
    requests.clear.hidden = records.length === 0;
    requests.items.replaceChildren(
      ...records.slice(0, SHOWN).map((record) => {
        const forget = h('button', {
          class: 'ih-btn ih-btn-quiet-danger',
          text: 'Forget',
          attrs: { type: 'button', 'aria-label': `Forget the request to ${handle(record.username)}` },
        });
        forget.addEventListener('click', () => {
          if (!account) return;
          forgetRequest(account, record.username)
            .then(() => (status.textContent = `${handle(record.username)} forgotten.`))
            .catch(() => (status.textContent = "Couldn't forget it."));
        });
        const changed = record.changedAt && record.state !== 'pending' ? `, ${REQUEST_STATE[record.state]} ${relativeTime(record.changedAt)}` : ` · ${REQUEST_STATE[record.state]}`;
        return h(
          'li',
          { class: 'ih-list-item' },
          h(
            'div',
            { class: 'ih-list-text' },
            h('a', {
              class: 'ih-list-title',
              text: handle(record.username),
              attrs: { href: `https://www.instagram.com/${record.username}/`, target: '_blank', rel: 'noopener noreferrer' },
            }),
            h('span', { class: 'ih-list-detail', text: `Requested ${relativeTime(record.at)}${changed}` }),
          ),
          h('div', { class: 'ih-actions' }, forget),
        );
      }),
    );
  };

  const renderNotifications = () => {
    const all = notificationRecords;
    const shown = searchNotifications(all, notificationSearch.value);
    notifications.none.hidden = all.length > 0;
    notifications.clear.hidden = all.length === 0;
    notificationSearch.parentElement!.hidden = all.length === 0;
    notificationCount.textContent = notificationSearch.value.trim() ? `${shown.length} of ${all.length} match.` : `${all.length} kept.`;
    notifications.items.replaceChildren(
      ...shown.slice(0, SHOWN).map((record) =>
        h(
          'li',
          { class: 'ih-list-item' },
          h(
            'div',
            { class: 'ih-list-text' },
            h('span', { class: 'ih-list-title', text: record.text }),
            h('span', { class: 'ih-list-detail', text: `${handle(record.username)} · seen ${relativeTime(record.at)}` }),
          ),
        ),
      ),
    );
  };
  notificationSearch.addEventListener('input', renderNotifications);

  const renderDownloads = (records: readonly DownloadRecord[]) => {
    downloads.none.hidden = records.length > 0;
    downloads.clear.hidden = records.length === 0;
    downloads.items.replaceChildren(
      ...records.slice(0, SHOWN).map((record) =>
        h(
          'li',
          { class: 'ih-list-item' },
          h(
            'div',
            { class: 'ih-list-text' },
            h('a', {
              class: 'ih-list-title',
              text: record.owner ? `${handle(record.owner)} · ${record.shortcode}` : record.shortcode,
              attrs: { href: `https://www.instagram.com/p/${encodeURIComponent(record.shortcode)}/`, target: '_blank', rel: 'noopener noreferrer' },
            }),
            h('span', {
              class: 'ih-list-detail',
              text: `${record.files === 1 ? '1 file' : `${record.files} files`} · ${relativeTime(record.at)}`,
            }),
          ),
        ),
      ),
    );
  };

  const load = () => {
    for (const stop of unwatch) stop();
    unwatch = [];
    watchlist.show(account);
    notes.show(account);
    if (!account) return;
    const current = account;
    void loadVisits(current).then((records) => account === current && renderVisits(records));
    void loadUsage(current).then((log) => account === current && renderReels(log));
    void renderFollowers(current);
    void loadHistory(current).then((records) => account === current && renderDownloads(records));
    void loadRequests(current).then((records) => account === current && renderRequests(records));
    void loadNotifications(current).then((records) => {
      if (account !== current) return;
      notificationRecords = records;
      renderNotifications();
    });
    unwatch.push(
      storage.watch<ProfileVisit[]>(visitsKey(current), (records) => account === current && renderVisits(records ?? [])),
      storage.watch<unknown>(snapshotsKey(current), () => void renderFollowers(current)),
      storage.watch<unknown>(countsKey(current), () => void renderFollowers(current)),
      storage.watch<UsageLog>(usageKey(current), () => void loadUsage(current).then((log) => account === current && renderReels(log))),
      storage.watch<DownloadRecord[]>(historyKey(current), (records) => account === current && renderDownloads(records ?? [])),
      storage.watch<unknown>(requestsKey(current), (records) => account === current && renderRequests(normalizeRequests(records))),
      storage.watch<unknown>(notificationsKey(current), (records) => {
        if (account !== current) return;
        notificationRecords = normalizeNotifications(records);
        renderNotifications();
      }),
    );
  };

  select.addEventListener('change', () => {
    account = select.value || null;
    load();
  });

  return {
    element,
    update(directory) {
      const accounts = Object.keys(directory.accounts).sort();
      const has = accounts.length > 0;
      empty.hidden = has;
      picker.hidden = !has;
      visits.element.hidden = !has;
      reels.element.hidden = !has;
      followers.element.hidden = !has;
      watchlist.element.hidden = !has;
      notes.element.hidden = !has;
      requests.element.hidden = !has;
      notifications.element.hidden = !has;
      downloads.element.hidden = !has;
      const options = accounts.map((key) => h('option', { text: handle(directory.accounts[key]!.username), attrs: { value: key } }));
      const same = select.options.length === options.length && accounts.every((key, i) => select.options[i]?.value === key);
      if (!same) select.replaceChildren(...options);
      const wanted = account && accounts.includes(account) ? account : directory.lastAccount && accounts.includes(directory.lastAccount) ? directory.lastAccount : accounts[0] ?? null;
      if (wanted !== account) {
        account = wanted;
        select.value = wanted ?? '';
        load();
      }
    },
  };
}
