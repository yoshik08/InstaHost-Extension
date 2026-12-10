import { afterEach, describe, expect, it, vi } from 'vitest';
import { Diagnostics, quietDiagnosticsConsole } from '../src/core/diagnostics';
import { isContextInvalidated } from '../src/core/messages';

afterEach(() => vi.restoreAllMocks());

describe('extension reloaded under an open tab', () => {
  it('recognizes the invalidated-context error in its forms, and nothing else', () => {
    expect(isContextInvalidated(new Error('Extension context invalidated.'))).toBe(true);
    expect(isContextInvalidated('Error: Extension context invalidated.')).toBe(true);
    expect(isContextInvalidated(new Error('Could not establish connection'))).toBe(false);
    expect(isContextInvalidated(undefined)).toBe(false);
  });

  it('keeps diagnostic entries but stops writing them to the console once quieted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = new Diagnostics();
    log.record('ghostMode', 'warning', 'before');
    expect(warn).toHaveBeenCalledTimes(1);
    quietDiagnosticsConsole();
    log.record('ghostMode', 'warning', 'after');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(log.entries().map((e) => e.detail)).toEqual(['before', 'after']);
  });
});
