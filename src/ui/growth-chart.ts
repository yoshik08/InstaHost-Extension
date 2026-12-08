/**
 * A small single-series line chart for counts over time (dashboard only),
 * used for Follower analysis growth. Built to the dataviz rules: one series,
 * so no legend (the label names it); a 2px line in the neutral text ink, a
 * 10% wash under it, hairline gridlines, clean rounded ticks; a stat above with
 * the latest value and the change since the previous point; a crosshair and
 * tooltip that follow the pointer and the arrow keys. A table view is built
 * separately (growthTable) so the numbers never depend on the drawing.
 *
 * Geometry is in percent of the plot box. The SVG stretches with
 * non-scaling strokes; text, dots and the tooltip are HTML, so they never
 * stretch with it.
 */
import { h } from './dom';

export interface GrowthPoint {
  at: number;
  value: number;
}

const SVG = 'http://www.w3.org/2000/svg';
const number = new Intl.NumberFormat('en');
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });
const longDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' });

/** Clean ticks (steps of 1, 2 or 5 × 10ⁿ) that cover min..max, three or four of them. */
export function niceTicks(min: number, max: number): number[] {
  let lo = min;
  let hi = max;
  if (hi === lo) {
    const pad = Math.max(1, Math.round(Math.abs(hi) * 0.05));
    lo -= pad;
    hi += pad;
  }
  const rough = (hi - lo) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power);
  const start = Math.max(0, Math.floor(lo / step) * step);
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) ticks.push(Math.round(t));
  return ticks;
}

/** Full under 10,000, compact (12.5K) on an axis that reaches it. */
export function tickText(value: number, axisMax: number): string {
  return axisMax >= 10_000 ? compact.format(value) : number.format(value);
}

export function deltaText(points: readonly GrowthPoint[]): string {
  if (points.length < 2) return 'First scan';
  const last = points[points.length - 1]!;
  const prev = points[points.length - 2]!;
  const change = last.value - prev.value;
  const sign = change > 0 ? '+' : change < 0 ? '−' : '±';
  return `${sign}${number.format(Math.abs(change))} since ${shortDate.format(prev.at)}`;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

const pct = (n: number) => `${Math.round(n * 1000) / 1000}%`;

export interface GrowthChart {
  element: HTMLElement;
}

/** Points oldest first. With fewer than two, only the stat is shown. */
export function growthChart(label: string, points: readonly GrowthPoint[]): GrowthChart {
  const last = points[points.length - 1];
  const stat = h(
    'div',
    { class: 'ih-growth-stat' },
    h('span', { class: 'ih-growth-label', text: label }),
    h('span', { class: 'ih-growth-value', text: last ? number.format(last.value) : '—' }),
    h('span', { class: 'ih-growth-delta', text: last ? deltaText(points) : 'No scans yet' }),
  );
  const element = h('figure', { class: 'ih-growth' }, stat);
  if (points.length < 2) {
    element.append(h('p', { class: 'ih-growth-note', text: 'The chart starts after your second scan.' }));
    return { element };
  }

  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const yMin = ticks[0]!;
  const yMax = ticks[ticks.length - 1]!;
  const t0 = points[0]!.at;
  const t1 = last!.at;
  const x = (p: GrowthPoint, i: number) => (t1 > t0 ? ((p.at - t0) / (t1 - t0)) * 100 : (i / (points.length - 1)) * 100);
  const y = (v: number) => 100 - ((v - yMin) / (yMax - yMin)) * 100;
  const xs = points.map(x);
  const ys = points.map((p) => y(p.value));

  const drawing = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });
  for (const t of ticks) drawing.append(svg('path', { class: 'ih-growth-grid', d: `M0 ${y(t)}H100`, 'vector-effect': 'non-scaling-stroke' }));
  const line = xs.map((px, i) => `${i ? 'L' : 'M'}${px} ${ys[i]}`).join('');
  drawing.append(
    svg('path', { class: 'ih-growth-area', d: `${line}L${xs[xs.length - 1]} 100L${xs[0]} 100Z` }),
    svg('path', { class: 'ih-growth-line', d: line, 'vector-effect': 'non-scaling-stroke' }),
  );

  const yLabels = ticks.map((t) => h('span', { class: 'ih-growth-tick', text: tickText(t, yMax), attrs: { style: `top:${pct(y(t))}` } }));
  const endDot = h('span', { class: 'ih-growth-dot', attrs: { style: `left:${pct(xs[xs.length - 1]!)};top:${pct(ys[ys.length - 1]!)}` } });
  const crosshair = h('span', { class: 'ih-growth-crosshair', attrs: { hidden: '' } });
  const activeDot = h('span', { class: 'ih-growth-dot ih-growth-dot-active', attrs: { hidden: '' } });
  const tip = h('span', { class: 'ih-growth-tip', attrs: { hidden: '' } });
  const live = h('span', { class: 'ih-sr-only', attrs: { 'aria-live': 'polite' } });

  const summary = `${label} over ${points.length} scans, from ${number.format(points[0]!.value)} on ${longDate.format(t0)} to ${number.format(last!.value)} on ${longDate.format(t1)}. Use the arrow keys to read each scan.`;
  const plot = h(
    'div',
    { class: 'ih-growth-plot', attrs: { tabindex: '0', role: 'group', 'aria-label': summary } },
    drawing,
    endDot,
    crosshair,
    activeDot,
    tip,
  );
  const axis = h(
    'div',
    { class: 'ih-growth-x', attrs: { 'aria-hidden': 'true' } },
    h('span', { text: shortDate.format(t0) }),
    h('span', { text: shortDate.format(t1) }),
  );
  element.append(h('div', { class: 'ih-growth-body' }, h('div', { class: 'ih-growth-y', attrs: { 'aria-hidden': 'true' } }, ...yLabels), plot), axis, live);

  let active: number | null = null;
  const show = (index: number | null, announce: boolean) => {
    active = index;
    const hidden = index === null;
    crosshair.hidden = hidden;
    activeDot.hidden = hidden;
    tip.hidden = hidden;
    if (index === null) return;
    const p = points[index]!;
    const left = pct(xs[index]!);
    crosshair.style.left = left;
    activeDot.style.left = left;
    activeDot.style.top = pct(ys[index]!);
    tip.textContent = `${longDate.format(p.at)} · ${number.format(p.value)}`;
    tip.style.left = left;
    tip.style.top = pct(ys[index]!);
    tip.dataset.side = xs[index]! > 60 ? 'left' : 'right';
    if (announce) live.textContent = tip.textContent;
  };
  const nearest = (clientX: number) => {
    const box = plot.getBoundingClientRect();
    const at = box.width > 0 ? ((clientX - box.left) / box.width) * 100 : 0;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i]! - at) < Math.abs(xs[best]! - at)) best = i;
    return best;
  };
  plot.addEventListener('pointermove', (event) => show(nearest(event.clientX), false));
  plot.addEventListener('pointerleave', () => {
    if (document.activeElement !== plot) show(null, false);
  });
  plot.addEventListener('focus', () => show(active ?? points.length - 1, true));
  plot.addEventListener('blur', () => show(null, false));
  plot.addEventListener('keydown', (event) => {
    const current = active ?? points.length - 1;
    const next =
      event.key === 'ArrowLeft' ? Math.max(0, current - 1)
      : event.key === 'ArrowRight' ? Math.min(points.length - 1, current + 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? points.length - 1
      : null;
    if (next === null) return;
    event.preventDefault();
    show(next, true);
  });
  return { element };
}

export interface TableRow {
  at: number;
  values: readonly number[];
}

/** The same numbers as a table, newest first, behind a disclosure. */
export function growthTable(columns: readonly string[], rows: readonly TableRow[]): HTMLDetailsElement {
  const head = h('tr', {}, h('th', { text: 'Scan', attrs: { scope: 'col' } }), ...columns.map((c) => h('th', { text: c, attrs: { scope: 'col' } })));
  const body = [...rows]
    .reverse()
    .map((row) =>
      h('tr', {}, h('th', { text: longDate.format(row.at), attrs: { scope: 'row' } }), ...row.values.map((v) => h('td', { text: number.format(v) }))),
    );
  return h(
    'details',
    { class: 'ih-growth-table' },
    h('summary', { text: 'Show as table' }),
    h('table', {}, h('thead', {}, head), h('tbody', {}, ...body)),
  );
}
