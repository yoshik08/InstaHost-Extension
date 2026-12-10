// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { dockCovered } from '../src/features/ghost-button/measure';

describe('Ghost button under an Instagram panel (live, 2026-12-10)', () => {
  const setup = (topAtPoint: (els: { host: Element; sidebar: Element; panel: Element; rail: Element }) => Element[]) => {
    document.body.innerHTML = '<nav id="sidebar"><div id="rail"></div></nav><div id="panel"></div><div id="host"></div>';
    const els = {
      host: document.getElementById('host')!,
      sidebar: document.getElementById('sidebar')!,
      panel: document.getElementById('panel')!,
      rail: document.getElementById('rail')!,
    };
    (document as Document & { elementsFromPoint: (x: number, y: number) => Element[] }).elementsFromPoint = () => topAtPoint(els);
    return els;
  };

  it('is covered when a panel, not the sidebar, is drawn at its spot (ignoring the dock itself)', () => {
    const { host, sidebar } = setup(({ host, panel, sidebar }) => [host, panel, sidebar]);
    expect(dockCovered(document, host, sidebar, 30, 800)).toBe(true);
  });

  it('is not covered over the sidebar, a container of it, or the bare page', () => {
    let els = setup(({ host, rail }) => [host, rail]);
    expect(dockCovered(document, els.host, els.sidebar, 30, 800)).toBe(false);
    els = setup(({ host }) => [host, document.body]);
    expect(dockCovered(document, els.host, els.sidebar, 30, 800)).toBe(false);
    els = setup(({ host }) => [host, document.body.parentElement!]);
    expect(dockCovered(document, els.host, els.sidebar, 30, 800)).toBe(false);
    expect(dockCovered(document, els.host, null, 30, 800)).toBe(false);
  });
});
