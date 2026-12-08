import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyError, DownloadManager, MAX_PARALLEL, type ManagerSnapshot } from '../src/core/downloads/manager';
import {
  DOWNLOAD_START,
  isAllowedMediaUrl,
  isDownloadStart,
  isSafeFilename,
  type DownloadUpdate,
} from '../src/core/downloads/protocol';

const file = (n: number) => ({ url: `https://scontent.cdninstagram.com/v/${n}.jpg`, filename: `InstaHost/a_${n}.jpg` });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let nextId: number;
let api: { download: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> };
let updates: DownloadUpdate[];
let timers: Array<() => void>;
let saved: ManagerSnapshot | undefined;
let manager: DownloadManager;

function make(): DownloadManager {
  return new DownloadManager({
    api: api as never,
    notify: (_tab, update) => updates.push(update),
    save: (snapshot) => {
      saved = JSON.parse(JSON.stringify(snapshot));
    },
    setTimer: (callback) => timers.push(callback),
  });
}

beforeEach(() => {
  nextId = 1;
  api = { download: vi.fn(async () => nextId++), cancel: vi.fn(async () => undefined) };
  updates = [];
  timers = [];
  saved = undefined;
  manager = make();
});

const last = () => updates[updates.length - 1]!;

describe('download manager', () => {
  it('saves every file, reports progress and completes', async () => {
    manager.start('job1', 7, [file(1), file(2)]);
    await flush();
    expect(api.download).toHaveBeenCalledTimes(2);
    expect(api.download.mock.calls[0]![0]).toEqual({ ...file(1), conflictAction: 'uniquify', saveAs: false });
    manager.onChanged({ id: 1, state: { current: 'complete' } });
    expect(last()).toMatchObject({ jobId: 'job1', state: 'active', done: 1, total: 2 });
    manager.onChanged({ id: 2, state: { current: 'complete' } });
    expect(last()).toMatchObject({ state: 'complete', done: 2, failed: 0 });
  });

  it(`runs at most ${MAX_PARALLEL} downloads at once across jobs`, async () => {
    manager.start('a', 1, [file(1), file(2)]);
    manager.start('b', 2, [file(3), file(4)]);
    await flush();
    expect(api.download).toHaveBeenCalledTimes(MAX_PARALLEL);
    manager.onChanged({ id: 1, state: { current: 'complete' } });
    await flush();
    expect(api.download).toHaveBeenCalledTimes(4);
  });

  it('retries a network failure with backoff, then gives up after three attempts', async () => {
    manager.start('job', 1, [file(1)]);
    await flush();
    manager.onChanged({ id: 1, state: { current: 'interrupted' }, error: { current: 'NETWORK_FAILED' } });
    expect(last().state).toBe('active');
    timers.shift()!();
    await flush();
    expect(api.download).toHaveBeenCalledTimes(2);
    manager.onChanged({ id: 2, state: { current: 'interrupted' }, error: { current: 'NETWORK_TIMEOUT' } });
    timers.shift()!();
    await flush();
    manager.onChanged({ id: 3, state: { current: 'interrupted' }, error: { current: 'NETWORK_FAILED' } });
    expect(api.download).toHaveBeenCalledTimes(3);
    expect(last()).toMatchObject({ state: 'failed', error: 'network', done: 0, failed: 1 });
  });

  it('does not retry an expired link or a disk error', async () => {
    manager.start('job', 1, [file(1), file(2)]);
    await flush();
    manager.onChanged({ id: 1, state: { current: 'interrupted' }, error: { current: 'SERVER_FORBIDDEN' } });
    manager.onChanged({ id: 2, state: { current: 'complete' } });
    expect(last()).toMatchObject({ state: 'failed', error: 'expired', done: 1, failed: 1 });
    expect(timers).toHaveLength(0);
  });

  it('cancels a job: active downloads are cancelled and queued ones never start', async () => {
    manager.start('job', 1, [file(1), file(2), file(3), file(4)]);
    await flush();
    manager.cancel('job');
    expect(api.cancel).toHaveBeenCalledTimes(3);
    expect(last()).toMatchObject({ state: 'cancelled', done: 0 });
    manager.onChanged({ id: 1, state: { current: 'interrupted' }, error: { current: 'USER_CANCELED' } });
    await flush();
    expect(api.download).toHaveBeenCalledTimes(3);
    expect(updates.filter((u) => u.state === 'cancelled')).toHaveLength(1);
  });

  it('treats a cancel in the browser’s own download list as cancelling the job', async () => {
    manager.start('job', 1, [file(1), file(2)]);
    await flush();
    manager.onChanged({ id: 1, state: { current: 'interrupted' }, error: { current: 'USER_CANCELED' } });
    expect(last().state).toBe('cancelled');
    expect(api.cancel).toHaveBeenCalledWith(2);
  });

  it('marks a file the browser refuses as failed', async () => {
    api.download.mockImplementationOnce(async () => Promise.reject(new Error('Invalid filename')));
    manager.start('job', 1, [file(1)]);
    await flush();
    expect(last()).toMatchObject({ state: 'failed', error: 'refused' });
  });

  it('picks a job up again after the background restarted', async () => {
    manager.start('job', 9, [file(1), file(2)]);
    await flush();
    manager.onChanged({ id: 1, state: { current: 'complete' } });
    await flush();
    const snapshot = saved!;
    updates = [];
    const restarted = make();
    restarted.restore(snapshot);
    restarted.onChanged({ id: 2, state: { current: 'complete' } });
    expect(last()).toMatchObject({ jobId: 'job', state: 'complete', done: 2 });
  });

  it('maps browser interrupt reasons', () => {
    expect(classifyError('NETWORK_FAILED')).toEqual({ retry: true, error: 'network' });
    expect(classifyError('SERVER_FORBIDDEN')).toEqual({ retry: false, error: 'expired' });
    expect(classifyError('FILE_NO_SPACE')).toEqual({ retry: false, error: 'disk' });
    expect(classifyError('USER_CANCELED')).toEqual({ retry: false, error: 'cancelled' });
  });
});

describe('message validation', () => {
  it('accepts only Instagram media hosts over https', () => {
    expect(isAllowedMediaUrl('https://scontent-lhr8-1.cdninstagram.com/v/x.jpg')).toBe(true);
    expect(isAllowedMediaUrl('https://video.xx.fbcdn.net/o1/v/x.mp4')).toBe(true);
    expect(isAllowedMediaUrl('http://scontent.cdninstagram.com/x.jpg')).toBe(false);
    expect(isAllowedMediaUrl('https://evil.example/x.jpg')).toBe(false);
    expect(isAllowedMediaUrl('https://cdninstagram.com.evil.example/x.jpg')).toBe(false);
  });

  it('accepts only relative file names without traversal', () => {
    expect(isSafeFilename('InstaHost/someone_C1_1.jpg')).toBe(true);
    expect(isSafeFilename('../x.jpg')).toBe(false);
    expect(isSafeFilename('/etc/x.jpg')).toBe(false);
    expect(isSafeFilename('C:\\x.jpg')).toBe(false);
    expect(isSafeFilename('.hidden')).toBe(false);
  });

  it('rejects a start message with a foreign URL or too many files', () => {
    expect(isDownloadStart({ type: DOWNLOAD_START, jobId: 'j', files: [file(1)] })).toBe(true);
    expect(isDownloadStart({ type: DOWNLOAD_START, jobId: 'j', files: [{ url: 'https://evil.example/x', filename: 'x.jpg' }] })).toBe(false);
    expect(isDownloadStart({ type: DOWNLOAD_START, jobId: 'j', files: Array.from({ length: 21 }, (_, i) => file(i)) })).toBe(false);
    expect(isDownloadStart({ type: DOWNLOAD_START, jobId: 'j', files: [] })).toBe(false);
  });
});
