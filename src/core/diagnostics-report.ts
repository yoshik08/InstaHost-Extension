/**
 * The diagnostic report the dashboard offers to copy or save (adv.logs).
 * Plain text, made only of InstaHost's version, the browser's name and
 * version, feature statuses and the content-free entries each Instagram tab
 * keeps (src/core/diagnostics.ts). No account names, addresses, messages or
 * page content: the report is meant to be pasted into a public issue.
 */
import type { TabDiagnostics } from './messages';

export interface ReportInput {
  version: string;
  browser: string;
  createdAt: number;
  tabs: readonly TabDiagnostics[];
  /** Tabs that did not answer (not loaded yet, or opened before InstaHost was installed). */
  silent: number;
}

/** "Chrome 156" or "Firefox 161" from a user agent; never the rest of it (it names the system). */
export function browserName(userAgent: string): string {
  const firefox = /Firefox\/(\d+)/.exec(userAgent);
  if (firefox) return `Firefox ${firefox[1]}`;
  const edge = /Edg\/(\d+)/.exec(userAgent);
  if (edge) return `Edge ${edge[1]}`;
  const chrome = /Chrome\/(\d+)/.exec(userAgent);
  if (chrome) return `Chrome ${chrome[1]}`;
  return 'Unknown browser';
}

const time = (at: number, base: number) => {
  const seconds = Math.round((at - base) / 1000);
  return seconds >= 0 ? `+${seconds}s` : `${seconds}s`;
};

export function formatReport(input: ReportInput): string {
  const lines = [
    'InstaHost diagnostic report',
    `InstaHost ${input.version} · ${input.browser} · ${new Date(input.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `Instagram tabs: ${input.tabs.length} answered${input.silent ? `, ${input.silent} did not (reload them)` : ''}`,
  ];
  input.tabs.forEach((tab, i) => {
    lines.push('', `Tab ${i + 1}: ${tab.page} page, account ${tab.accountKnown ? 'confirmed' : 'not confirmed'}`);
    const byStatus = (status: string) => tab.features.filter((f) => f.status === status);
    const running = byStatus('running').map((f) => f.id);
    lines.push(`  Running (${running.length}): ${running.join(', ') || 'none'}`);
    for (const status of ['failed', 'unsupported']) {
      for (const f of byStatus(status)) lines.push(`  ${status === 'failed' ? 'Failed' : 'Unsupported'}: ${f.id}${f.detail ? ` (${f.detail})` : ''}`);
    }
    const base = tab.entries[0]?.at ?? 0;
    const notable = tab.entries.filter((e) => e.event !== 'started' && e.event !== 'stopped');
    lines.push(`  Warnings and failures (${notable.length} of the last ${tab.entries.length} events):`);
    for (const e of notable.slice(-40)) lines.push(`    ${time(e.at, base)} ${e.source} ${e.event}${e.detail ? `: ${e.detail}` : ''}`);
    if (tab.selectors?.length) {
      lines.push('  Page structure (counts of matching elements only):');
      for (const line of tab.selectors) {
        const name = String(line.name).replace(/[\r\n]/g, ' ').slice(0, 80);
        lines.push(`    ${name}: ${Number.isFinite(line.count) ? line.count : '?'}`);
      }
    }
  });
  if (!input.tabs.length) lines.push('', 'No Instagram tab answered. Open instagram.com, wait for it to load, and read the report again.');
  return lines.join('\n');
}
