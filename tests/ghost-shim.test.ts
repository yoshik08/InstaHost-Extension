/**
 * Ghost mode's page-world shim on a fake window. The identifiers come from
 * src/instagram/signals.ts and are unverified on live Instagram.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BLOCKED_EVENT,
  CONFIG_EVENT,
  encodeConfig,
  GHOST_OFF,
  PING_EVENT,
  PONG_EVENT,
  type GhostConfig,
} from '../src/features/ghost-mode/protocol';
import { classifyHttp, classifySocketFrame, installGhostShim, type GhostShim } from '../src/features/ghost-mode/shim';

const BASE = 'https://www.instagram.com/stories/someone/3456/';
const STORY_BODY = 'av=1&fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&variables=%7B%7D&doc_id=1';
const DM_BODY = 'fb_api_req_friendly_name=useIGDMarkThreadAsReadMutation&variables=%7B%7D';
const OTHER_BODY = 'fb_api_req_friendly_name=PolarisFeedTimelineQuery&variables=%7B%7D';
const ALL_ON: GhostConfig = { storySeen: true, dmRead: true, typing: true, recentSearch: true };
const TYPING_FRAME = '{"request_id":7,"type":4,"payload":"{\\"thread_key\\":1,\\"is_typing\\":1}"}';

function makeWorld() {
  const doc = document.implementation.createHTMLDocument('page');
  const fetch = vi.fn(async () => new Response('from network'));
  const xhrSends: Array<{ xhr: FakeXhr; body: unknown }> = [];
  class FakeXhr extends EventTarget {
    responseType = '';
    method = '';
    url = '';
    headers: Record<string, string> = {};
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send(body?: unknown) {
      xhrSends.push({ xhr: this, body });
    }
  }
  const socketSends: unknown[] = [];
  class FakeSocket {
    constructor(public url: string) {}
    send(data: unknown) {
      if (!(this instanceof FakeSocket)) throw new TypeError('Illegal invocation');
      socketSends.push(data);
    }
  }
  const sendBeacon = vi.fn(() => true);
  const win = {
    document: doc,
    location: { href: BASE },
    fetch,
    XMLHttpRequest: FakeXhr,
    WebSocket: FakeSocket,
    navigator: { sendBeacon },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
    CustomEvent,
    Event,
    Response,
  } as unknown as Window & typeof globalThis;
  const blocked: string[] = [];
  doc.addEventListener(BLOCKED_EVENT, (event) => blocked.push((event as CustomEvent).detail));
  const configure = (config: GhostConfig | null) =>
    doc.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: encodeConfig(config) }));
  return { win, doc, fetch, FakeXhr, xhrSends, FakeSocket, socketSends, sendBeacon, blocked, configure };
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const post = (body: BodyInit, headers?: HeadersInit): RequestInit => ({ method: 'POST', body, headers });

let world: ReturnType<typeof makeWorld>;
let shim: GhostShim;

beforeEach(() => {
  world = makeWorld();
  shim = installGhostShim(world.win, { holdMaxMs: 60 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('recognizing signals', () => {
  const http = (url: string, body: string | null, friendlyName: string | null = null) =>
    classifyHttp({ url, body, friendlyName }, BASE);

  it('recognizes story views, read receipts and their older names and REST paths', () => {
    expect(http('/api/graphql', STORY_BODY)).toBe('storySeen');
    expect(http('/api/graphql/', 'fb_api_req_friendly_name=PolarisAPIReelSeenMutation')).toBe('storySeen');
    expect(http('https://www.instagram.com/graphql/query', STORY_BODY)).toBe('storySeen');
    expect(http('/api/v1/stories/reel/seen', 'reelMediaId=1')).toBe('storySeen');
    expect(http('/api/graphql', DM_BODY)).toBe('dmRead');
    expect(http('/api/graphql', 'x=1', 'useIGDMarkThreadAsReadValidationMutation')).toBe('dmRead');
  });

  it('ignores other queries, other paths, other hosts and look-alike names', () => {
    expect(http('/api/graphql', OTHER_BODY)).toBeNull();
    expect(http('/ajax/bz', STORY_BODY)).toBeNull();
    expect(http('https://evil.example/api/graphql', STORY_BODY)).toBeNull();
    expect(http('/api/graphql', 'fb_api_req_friendly_name=PolarisStoriesV3SeenMutationX')).toBeNull();
    expect(http('/api/graphql', null)).toBeNull();
  });

  it('recognizes typing frames on Instagram sockets only, and never a message', () => {
    const socket = 'wss://edge-chat.instagram.com/chat';
    expect(classifySocketFrame(socket, TYPING_FRAME)).toBe('typing');
    expect(classifySocketFrame('wss://gateway.instagram.com/ws/realtime', '{"typing_activity":{"x":1}}')).toBe('typing');
    expect(classifySocketFrame(socket, new TextEncoder().encode(`0\u0012/ls_req${TYPING_FRAME}`))).toBe('typing');
    expect(classifySocketFrame(socket, '{"payload":"{\\"text\\":\\"I am is_typing now\\",\\"is_typing\\":1}"}')).toBeNull();
    expect(classifySocketFrame(socket, '{"text":"\\"is_typing\\""}')).toBeNull();
    expect(classifySocketFrame(socket, '{"presence":"is_typingish"}')).toBeNull();
    expect(classifySocketFrame('wss://evil.example/chat', TYPING_FRAME)).toBeNull();
    expect(classifySocketFrame(socket, `${TYPING_FRAME}${' '.repeat(20_000)}`)).toBeNull();
  });
});

describe('fetch', () => {
  it('forwards everything unchanged and at once when ghost mode is off', async () => {
    world.configure(GHOST_OFF);
    const response = await world.win.fetch('/api/graphql', post(STORY_BODY));
    expect(await response.text()).toBe('from network');
    expect(world.fetch).toHaveBeenCalledWith('/api/graphql', expect.objectContaining({ body: STORY_BODY }));
    expect(world.blocked).toEqual([]);
  });

  it('forwards unrelated requests synchronously even before settings arrive', () => {
    void world.win.fetch('/api/graphql', post(OTHER_BODY));
    void world.win.fetch('https://scontent.cdninstagram.com/v/photo.jpg');
    expect(world.fetch).toHaveBeenCalledTimes(1);
    expect(world.fetch).toHaveBeenCalledWith('https://scontent.cdninstagram.com/v/photo.jpg', undefined);
  });

  it('holds a story view until settings arrive, then drops it with a harmless 200', async () => {
    const pending = world.win.fetch('/api/graphql', post(STORY_BODY));
    await tick();
    expect(shim.waiting).toBe(1);
    expect(world.fetch).not.toHaveBeenCalled();
    world.configure(ALL_ON);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: {}, status: 'ok' });
    expect(world.fetch).not.toHaveBeenCalled();
    expect(world.blocked).toEqual(['storySeen']);
  });

  it('sends a held signal when the settings say so', async () => {
    const pending = world.win.fetch('/api/graphql', post(STORY_BODY));
    await tick();
    world.configure({ ...ALL_ON, storySeen: false });
    expect(await (await pending).text()).toBe('from network');
    expect(world.blocked).toEqual([]);
  });

  it('sends a held signal after the hold limit when no settings ever arrive', async () => {
    const pending = world.win.fetch('/api/graphql', post(STORY_BODY));
    await tick(90);
    expect(await (await pending).text()).toBe('from network');
    expect(shim.waiting).toBe(0);
  });

  it('reads the friendly name from headers, Request objects, URLSearchParams and FormData', async () => {
    world.configure(ALL_ON);
    await world.win.fetch('/api/graphql', post('x=1', { 'X-FB-Friendly-Name': 'PolarisStoriesV3SeenMutation' }));
    await world.win.fetch('/api/graphql', post('x=1', new Headers({ 'x-fb-friendly-name': 'useIGDMarkThreadAsReadMutation' })));
    await world.win.fetch(new Request('https://www.instagram.com/api/graphql', { method: 'POST', body: STORY_BODY }));
    await world.win.fetch('/api/graphql', post(new URLSearchParams(DM_BODY)));
    const form = new FormData();
    form.set('fb_api_req_friendly_name', 'PolarisStoriesV3SeenMutation');
    await world.win.fetch('/api/graphql', post(form));
    expect(world.blocked).toEqual(['storySeen', 'dmRead', 'storySeen', 'dmRead', 'storySeen']);
    expect(world.fetch).not.toHaveBeenCalled();
  });

  it('blocks each kind of signal only when its own option is on', async () => {
    world.configure({ storySeen: true, dmRead: false, typing: false, recentSearch: false });
    await world.win.fetch('/api/graphql', post(DM_BODY));
    await world.win.fetch('/api/graphql', post(STORY_BODY));
    expect(world.fetch).toHaveBeenCalledTimes(1);
    expect(world.blocked).toEqual(['storySeen']);
  });

  it('forwards the original call when InstaHost’s own code fails', async () => {
    world.configure(ALL_ON);
    const broken = {
      get url(): string {
        throw new Error('boom');
      },
    } as unknown as Request;
    await world.win.fetch(broken);
    expect(world.fetch).toHaveBeenCalledWith(broken, undefined);
  });

  it('holds again when the settings become unknown (account change)', async () => {
    world.configure(GHOST_OFF);
    world.configure(null);
    const pending = world.win.fetch('/api/graphql', post(STORY_BODY));
    await tick();
    expect(shim.waiting).toBe(1);
    world.configure(ALL_ON);
    await pending;
    expect(world.blocked).toEqual(['storySeen']);
  });

  it('ignores malformed settings', async () => {
    world.configure(ALL_ON);
    world.doc.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: '{"storySeen":"yes"}' }));
    world.doc.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: { storySeen: false } }));
    expect(shim.config).toEqual(ALL_ON);
  });
});

describe('XMLHttpRequest, sendBeacon and WebSocket', () => {
  it('drops a recognized XHR and completes it as loaded, without sending', async () => {
    world.configure(ALL_ON);
    const xhr = new world.win.XMLHttpRequest();
    const loaded = vi.fn();
    xhr.addEventListener('load', loaded);
    xhr.open('POST', '/api/graphql');
    xhr.setRequestHeader('X-FB-Friendly-Name', 'PolarisStoriesV3SeenMutation');
    xhr.send('x=1');
    expect(world.xhrSends).toHaveLength(0);
    await tick();
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(xhr.status).toBe(200);
    expect(xhr.readyState).toBe(4);
    expect(world.blocked).toEqual(['storySeen']);
  });

  it('sends other XHRs, and recognized ones when off', () => {
    world.configure(GHOST_OFF);
    const a = new world.win.XMLHttpRequest();
    a.open('POST', '/api/graphql');
    a.send(STORY_BODY);
    world.configure(ALL_ON);
    const b = new world.win.XMLHttpRequest();
    b.open('POST', '/api/graphql');
    b.send(OTHER_BODY);
    expect(world.xhrSends.map((s) => s.body)).toEqual([STORY_BODY, OTHER_BODY]);
  });

  it('holds an asynchronous XHR until settings arrive; a synchronous one cannot wait and is sent', async () => {
    const asyncXhr = new world.win.XMLHttpRequest();
    asyncXhr.open('POST', '/api/graphql');
    asyncXhr.send(DM_BODY);
    const syncXhr = new world.win.XMLHttpRequest();
    syncXhr.open('POST', '/api/graphql', false);
    syncXhr.send(DM_BODY);
    expect(world.xhrSends).toHaveLength(1);
    world.configure(ALL_ON);
    expect(world.xhrSends).toHaveLength(1);
    expect(world.blocked).toEqual(['dmRead']);
  });

  it('drops recognized beacons and reports them as queued', () => {
    world.configure(ALL_ON);
    expect(world.win.navigator.sendBeacon('/api/v1/stories/reel/seen', 'reelMediaId=1')).toBe(true);
    expect(world.win.navigator.sendBeacon('/logging', 'x')).toBe(true);
    expect(world.sendBeacon).toHaveBeenCalledTimes(1);
    expect(world.sendBeacon).toHaveBeenCalledWith('/logging', 'x');
  });

  it('drops typing frames, sends messages and other frames', () => {
    world.configure(ALL_ON);
    const socket = new world.win.WebSocket('wss://edge-chat.instagram.com/chat');
    socket.send(TYPING_FRAME);
    socket.send('{"payload":"{\\"text\\":\\"hello\\"}"}');
    socket.send(new Uint8Array([0xc0, 0x00]));
    expect(world.socketSends).toEqual(['{"payload":"{\\"text\\":\\"hello\\"}"}', new Uint8Array([0xc0, 0x00])]);
    expect(world.blocked).toEqual(['typing']);
  });

  it('holds a typing frame until settings arrive, then follows them', () => {
    const socket = new world.win.WebSocket('wss://edge-chat.instagram.com/chat');
    socket.send(TYPING_FRAME);
    expect(world.socketSends).toEqual([]);
    world.configure({ ...ALL_ON, typing: false });
    expect(world.socketSends).toEqual([TYPING_FRAME]);
  });

  it('a dropped frame never reaches the native send, a forwarded one does', () => {
    world.configure(ALL_ON);
    const send = world.win.WebSocket.prototype.send;
    const fake = { url: 'wss://edge-chat.instagram.com/chat' };
    expect(() => send.call(fake as WebSocket, TYPING_FRAME)).not.toThrow();
    expect(() => send.call(fake as WebSocket, '{"payload":"x"}')).toThrow(TypeError);
  });

  it('skips the native send on a closing or closed socket, which would only drop the frame and log an error', () => {
    world.configure({ ...ALL_ON, typing: false });
    const socket = new world.win.WebSocket('wss://edge-chat.instagram.com/chat') as WebSocket & { readyState: number };
    for (const state of [2, 3]) {
      socket.readyState = state;
      expect(socket.send('{"payload":"late"}')).toBeUndefined();
    }
    socket.readyState = 1;
    socket.send('{"payload":"open"}');
    expect(world.socketSends).toEqual(['{"payload":"open"}']);
  });
});

describe('installation', () => {
  it('installs once per window and answers pings', () => {
    const before = world.win.fetch;
    expect(installGhostShim(world.win)).toBe(shim);
    expect(world.win.fetch).toBe(before);
    let answered = false;
    world.doc.addEventListener(PONG_EVENT, () => (answered = true));
    world.doc.dispatchEvent(new CustomEvent(PING_EVENT));
    expect(answered).toBe(true);
  });
});

describe('recent searches', () => {
  const SEARCH = '/api/v1/fbsearch/register_recent_search_click/';

  it('is recognized by its path', () => {
    expect(classifyHttp({ url: SEARCH, body: 'entity_id=1', friendlyName: null }, BASE)).toBe('recentSearch');
  });

  it('holds back saving a recent search only when that option is on', async () => {
    world.configure({ storySeen: false, dmRead: false, typing: false, recentSearch: true });
    await world.win.fetch(SEARCH, post('entity_id=1&entity_type=user'));
    expect(world.fetch).not.toHaveBeenCalled();
    expect(world.blocked).toContain('recentSearch');
    world.configure({ storySeen: false, dmRead: false, typing: false, recentSearch: false });
    await world.win.fetch(SEARCH, post('entity_id=1&entity_type=user'));
    expect(world.fetch).toHaveBeenCalledTimes(1);
  });
});
