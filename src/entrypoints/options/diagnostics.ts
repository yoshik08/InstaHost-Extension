/**
 * Dashboard: "Troubleshooting" (adv.logs). Reads a content-free report from
 * the open Instagram tabs on request, to copy or save for an issue report.
 * Nothing is sent anywhere by InstaHost.
 */
import { browser } from 'wxt/browser';
import { browserName, formatReport } from '../../core/diagnostics-report';
import { DIAGNOSTICS_REQUEST, type TabDiagnostics } from '../../core/messages';
import { h } from '../../ui/dom';

const ANSWER_MS = 2000;

async function readTabs(): Promise<{ tabs: TabDiagnostics[]; silent: number }> {
  const open = await browser.tabs.query({ url: 'https://www.instagram.com/*' });
  const answers = await Promise.all(
    open.map((tab) =>
      tab.id === undefined
        ? Promise.resolve(null)
        : Promise.race([
            browser.tabs.sendMessage(tab.id, { type: DIAGNOSTICS_REQUEST }).catch(() => null) as Promise<TabDiagnostics | null>,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), ANSWER_MS)),
          ]),
    ),
  );
  const tabs = answers.filter((a): a is TabDiagnostics => !!a && Array.isArray(a.features) && Array.isArray(a.entries));
  return { tabs, silent: open.length - tabs.length };
}

export function createDiagnosticsSection(): HTMLElement {
  const read = h('button', { class: 'ih-btn', text: 'Create a diagnostic report', attrs: { type: 'button' } });
  const report = h('pre', { class: 'ih-report', attrs: { tabindex: '0', 'aria-label': 'Diagnostic report', hidden: '' } });
  const copy = h('button', { class: 'ih-btn', text: 'Copy report', attrs: { type: 'button', hidden: '' } });
  const save = h('button', { class: 'ih-btn', text: 'Save as file', attrs: { type: 'button', hidden: '' } });
  const status = h('p', { class: 'ih-small', attrs: { role: 'status' } });

  read.addEventListener('click', () => {
    read.disabled = true;
    status.textContent = 'Asking the open Instagram tabs…';
    void readTabs()
      .then(({ tabs, silent }) => {
        report.textContent = formatReport({
          version: browser.runtime.getManifest().version,
          browser: browserName(navigator.userAgent),
          createdAt: Date.now(),
          tabs,
          silent,
        });
        report.hidden = copy.hidden = save.hidden = false;
        status.textContent = `Report ready: ${tabs.length === 1 ? '1 tab' : `${tabs.length} tabs`} answered. Read it before sharing it.`;
      })
      .catch(() => (status.textContent = "Couldn't read the tabs."))
      .finally(() => (read.disabled = false));
  });
  copy.addEventListener('click', () => {
    void navigator.clipboard
      .writeText(report.textContent ?? '')
      .then(() => (status.textContent = 'Report copied.'))
      .catch(() => (status.textContent = "Couldn't copy it. Select the text and copy it instead."));
  });
  save.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([report.textContent ?? ''], { type: 'text/plain' }));
    const link = h('a', { attrs: { href: url, download: `instahost-report-${new Date().toISOString().slice(0, 10)}.txt` } });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = 'Report saved.';
  });

  return h(
    'section',
    { class: 'ih-category', attrs: { id: 'troubleshooting', 'aria-labelledby': 'troubleshooting-title' } },
    h('h2', { text: 'Troubleshooting', attrs: { id: 'troubleshooting-title', tabindex: '-1' } }),
    h('p', {
      class: 'ih-muted',
      text: 'If something does not work, create a report to attach to an issue. It lists InstaHost’s version, your browser, which features run or failed and why, and recent warnings from open Instagram tabs. It holds no account names, addresses, messages or page content, and InstaHost sends it nowhere: you decide where to paste it.',
    }),
    h('div', { class: 'ih-card ih-report-card' }, h('div', { class: 'ih-actions' }, read, copy, save), status, report),
  );
}
