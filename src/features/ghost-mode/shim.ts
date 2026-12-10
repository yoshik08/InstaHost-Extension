/**
 * Ghost mode's page-world half. Installed at document_start in Instagram's
 * own JavaScript world (src/entrypoints/ghost.content.ts), before Instagram's
 * code runs, it wraps fetch, XMLHttpRequest, navigator.sendBeacon and
 * WebSocket.send. See ARCHITECTURE.md ("Ghost mode").
 *
 * Rules:
 * - Only requests and frames recognized in src/instagram/signals.ts are ever
 *   held or dropped. Everything else is forwarded unchanged, synchronously.
 * - With ghost mode off, recognized signals are forwarded too.
 * - A recognized signal that arrives before the settings are known waits for
 *   them, so nothing leaks while the page loads. After HOLD_MAX_MS without
 *   settings it is sent, so a broken InstaHost cannot break Instagram.
 * - Any error in InstaHost's code forwards the original call.
 *
 * No extension APIs here: this file runs in the page's world.
 */
import {
  FRIENDLY_NAME_HEADER,
  FRIENDLY_NAMES,
  GHOST_CATEGORIES,
  GRAPHQL_PATHS,
  MAX_INSPECTED_FRAME,
  MESSAGE_TEXT_KEYS,
  REST_PATHS,
  TYPING_MARKERS,
  type GhostCategory,
} from '../../instagram/signals';
import {
  anyEnabled,
  BLOCKED_EVENT,
  CONFIG_EVENT,
  parseConfig,
  parseRelease,
  PING_EVENT,
  PONG_EVENT,
  RELEASE_EVENT,
  RELEASED_EVENT,
  type GhostConfig,
} from './protocol';

export const HOLD_MAX_MS = 15_000;
/** Held-back signals kept for "Mark as seen" and "Mark as read": the newest few, for a while. */
export const HELD_KEEP = 20;
export const HELD_KEEP_MS = 30 * 60_000;
/** Address and body text kept per held signal, for matching only. */
const HELD_TEXT_MAX = 16 * 1024;

const INSTALLED = Symbol.for('instahost.ghost-shim');

/* ---------- Recognizing signals (pure) ---------- */

function isInstagramHost(hostname: string): boolean {
  return hostname === 'instagram.com' || hostname.endsWith('.instagram.com');
}

function normalizedPath(url: URL): string {
  return url.pathname.replace(/\/+$/, '') || '/';
}

function parseUrl(url: string, base: string): URL | null {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

/** Could this URL carry a signal? Cheap; decides whether the body needs reading. */
export function isCandidateUrl(url: string, base: string): boolean {
  const parsed = parseUrl(url, base);
  if (!parsed || !isInstagramHost(parsed.hostname)) return false;
  const path = normalizedPath(parsed);
  return GRAPHQL_PATHS.has(path) || GHOST_CATEGORIES.some((c) => REST_PATHS[c].includes(path));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsName(text: string, name: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9_])${escapeRegExp(name)}($|[^A-Za-z0-9_])`).test(text);
}

export interface HttpSignal {
  url: string;
  /** Value of the friendly-name header, if one was set. */
  friendlyName: string | null;
  /** The body as text, when it could be read. */
  body: string | null;
}

export function classifyHttp(request: HttpSignal, base: string): GhostCategory | null {
  const url = parseUrl(request.url, base);
  if (!url || !isInstagramHost(url.hostname)) return null;
  const path = normalizedPath(url);
  for (const category of GHOST_CATEGORIES) {
    if (REST_PATHS[category].includes(path)) return category;
  }
  if (!GRAPHQL_PATHS.has(path)) return null;
  for (const category of GHOST_CATEGORIES) {
    for (const name of FRIENDLY_NAMES[category]) {
      if (request.friendlyName?.trim() === name) return category;
      if (request.body !== null && containsName(request.body, name)) return category;
    }
  }
  return null;
}

const QUOTE = '\\\\*"';
const TYPING_PATTERN = new RegExp(`(?:${QUOTE}|/)(?:${TYPING_MARKERS.map(escapeRegExp).join('|')})(?:${QUOTE}|\\b)`);
const MESSAGE_PATTERN = new RegExp(`${QUOTE}(?:${MESSAGE_TEXT_KEYS.map(escapeRegExp).join('|')})${QUOTE}\\s*:`);

/** Readable text of a frame or body, or null when it cannot be read synchronously or is too long. */
export function syncText(data: unknown, limit = Number.POSITIVE_INFINITY): string | null {
  if (typeof data === 'string') return data.length > limit ? null : data;
  if (data instanceof URLSearchParams) return data.toString();
  if (typeof FormData !== 'undefined' && data instanceof FormData) {
    const name = data.get('fb_api_req_friendly_name');
    return typeof name === 'string' ? `fb_api_req_friendly_name=${name}` : '';
  }
  let bytes: Uint8Array | null = null;
  if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (!bytes || bytes.byteLength > limit) return null;
  // Latin-1 keeps every ASCII byte as is, which is all the markers need.
  let text = '';
  for (let i = 0; i < bytes.length; i += 4096) {
    text += String.fromCharCode(...bytes.subarray(i, i + 4096));
  }
  return text;
}

export function classifySocketFrame(socketUrl: string, data: unknown): GhostCategory | null {
  const url = parseUrl(socketUrl, 'wss://invalid.invalid/');
  if (!url || !isInstagramHost(url.hostname)) return null;
  const text = syncText(data, MAX_INSPECTED_FRAME);
  if (text === null || MESSAGE_PATTERN.test(text)) return null;
  return TYPING_PATTERN.test(text) ? 'typing' : null;
}

/* ---------- Installing the wrappers ---------- */

type ShimWindow = Window & typeof globalThis;

export interface GhostShim {
  /** The config in force, or null while it is not known. */
  readonly config: GhostConfig | null;
  /** Signals waiting for the config. */
  readonly waiting: number;
  /** Held-back signals that can still be sent on request. */
  readonly kept: number;
}

interface XhrInfo {
  method: string;
  url: string;
  async: boolean;
  friendlyName: string | null;
  headers: Array<[string, string]>;
}

/** A held-back signal that can be sent later, as Instagram made it. */
interface Kept {
  category: GhostCategory;
  at: number;
  /** Address and body, for matching a story's or chat's id. */
  text: string;
  send(): void;
}

function headerFrom(headers: HeadersInit | undefined, name: string): string | null {
  if (!headers) return null;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) return headers.get(name);
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  for (const [key, value] of entries) {
    if (String(key).toLowerCase() === name) return String(value);
  }
  return null;
}

export function installGhostShim(win: ShimWindow, options: { holdMaxMs?: number } = {}): GhostShim {
  const host = win as ShimWindow & { [INSTALLED]?: GhostShim };
  const existing = host[INSTALLED];
  if (existing) return existing;

  const doc = win.document;
  const holdMaxMs = options.holdMaxMs ?? HOLD_MAX_MS;
  let config: GhostConfig | null = null;
  const waiters = new Map<() => void, number>();

  const safe = (fn: () => void) => {
    try {
      fn();
    } catch {
      // Never let InstaHost's code break Instagram's.
    }
  };
  const isBlocked = (category: GhostCategory) => config !== null && config[category];
  /** Nothing can be blocked: skip all inspection. */
  const inert = () => config !== null && !anyEnabled(config);
  const report = (category: GhostCategory) =>
    safe(() => doc.dispatchEvent(new win.CustomEvent(BLOCKED_EVENT, { detail: category })));

  /* Held-back signals, kept so one can be sent on request. Typing frames are not kept. */
  let kept: Kept[] = [];
  const keep = (category: GhostCategory, text: string, send: () => void) => {
    const now = Date.now();
    kept = kept.filter((k) => now - k.at < HELD_KEEP_MS);
    kept.push({ category, at: now, text: text.slice(0, HELD_TEXT_MAX), send });
    if (kept.length > HELD_KEEP) kept.splice(0, kept.length - HELD_KEEP);
  };
  doc.addEventListener(RELEASE_EVENT, (event) => {
    let sent = false;
    let category: GhostCategory | null = null;
    safe(() => {
      const request = parseRelease((event as CustomEvent).detail);
      if (!request) return;
      category = request.category;
      const now = Date.now();
      for (let i = kept.length - 1; i >= 0; i--) {
        const entry = kept[i]!;
        if (entry.category !== request.category || now - entry.at >= HELD_KEEP_MS) continue;
        if (request.match && !entry.text.includes(request.match)) continue;
        kept.splice(i, 1);
        entry.send();
        sent = true;
        break;
      }
    });
    safe(() => doc.dispatchEvent(new win.CustomEvent(RELEASED_EVENT, { detail: JSON.stringify({ category, sent }) })));
  });

  /** Run `fn` once the config is known, or after holdMaxMs without one. */
  const whenKnown = (fn: () => void) => {
    if (config !== null) {
      safe(fn);
      return;
    }
    const timer = win.setTimeout(() => {
      waiters.delete(fn);
      safe(fn);
    }, holdMaxMs);
    waiters.set(fn, timer);
  };

  doc.addEventListener(CONFIG_EVENT, (event) => {
    const next = parseConfig((event as CustomEvent).detail);
    if (next === undefined) return;
    config = next;
    if (config === null) return;
    for (const [fn, timer] of Array.from(waiters)) {
      win.clearTimeout(timer);
      waiters.delete(fn);
      safe(fn);
    }
  });
  doc.addEventListener(PING_EVENT, () => safe(() => doc.dispatchEvent(new win.CustomEvent(PONG_EVENT))));

  /* fetch */
  const originalFetch = win.fetch;
  if (typeof originalFetch === 'function') {
    const fakeResponse = () =>
      new win.Response(JSON.stringify({ data: {}, status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    const classifyFetch = async (input: RequestInfo | URL, init: RequestInit | undefined, url: string) => {
      const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
      const friendlyName =
        headerFrom(init?.headers, FRIENDLY_NAME_HEADER) ?? request?.headers.get(FRIENDLY_NAME_HEADER) ?? null;
      let body = init?.body !== undefined && init.body !== null ? syncText(init.body) : null;
      if (body === null && request && init?.body === undefined) body = await request.clone().text();
      return { category: classifyHttp({ url, friendlyName, body }, win.location.href), text: `${url} ${body ?? ''}` };
    };
    win.fetch = function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const pass = () => Reflect.apply(originalFetch, win, [input, init]) as Promise<Response>;
      let url: string | null = null;
      try {
        url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (inert() || !isCandidateUrl(url, win.location.href)) return pass();
      } catch {
        return pass();
      }
      return classifyFetch(input, init, url)
        .catch(() => null)
        .then(
          (found) =>
            new Promise<Response>((resolve, reject) => {
              const category = found?.category ?? null;
              if (!found || !category) {
                pass().then(resolve, reject);
                return;
              }
              whenKnown(() => {
                if (isBlocked(category)) {
                  report(category);
                  keep(category, found.text, () => void pass().catch(() => undefined));
                  resolve(fakeResponse());
                } else {
                  pass().then(resolve, reject);
                }
              });
            }),
        );
    };
  }

  /* XMLHttpRequest */
  const Xhr = win.XMLHttpRequest;
  if (typeof Xhr === 'function') {
    const proto = Xhr.prototype;
    const info = new WeakMap<XMLHttpRequest, XhrInfo>();
    const { open, setRequestHeader, send } = proto;

    const finishAsLoaded = (xhr: XMLHttpRequest) => {
      const text = JSON.stringify({ data: {}, status: 'ok' });
      const define = (name: string, value: unknown) =>
        Object.defineProperty(xhr, name, { configurable: true, get: () => value });
      define('readyState', 4);
      define('status', 200);
      define('statusText', 'OK');
      define('responseText', text);
      define('response', xhr.responseType === 'json' ? JSON.parse(text) : text);
      win.setTimeout(() => {
        for (const type of ['readystatechange', 'load', 'loadend']) safe(() => xhr.dispatchEvent(new win.Event(type)));
      }, 0);
    };

    proto.open = function (this: XMLHttpRequest, ...args: unknown[]) {
      safe(() =>
        info.set(this, { method: String(args[0]), url: String(args[1]), async: args.length < 3 || args[2] !== false, friendlyName: null, headers: [] }),
      );
      return Reflect.apply(open, this, args);
    } as typeof proto.open;

    proto.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
      safe(() => {
        const entry = info.get(this);
        if (entry && String(name).toLowerCase() === FRIENDLY_NAME_HEADER) entry.friendlyName = String(value);
        if (entry && entry.headers.length < 50) entry.headers.push([String(name), String(value)]);
      });
      return Reflect.apply(setRequestHeader, this, [name, value]);
    };

    proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
      const pass = () => Reflect.apply(send, this, [body]);
      let category: GhostCategory | null = null;
      const entry = info.get(this);
      try {
        if (entry && !inert()) {
          category = classifyHttp(
            { url: entry.url, friendlyName: entry.friendlyName, body: syncText(body) },
            win.location.href,
          );
        }
      } catch {
        category = null;
      }
      if (!category || !entry) return pass();
      const text = `${entry.url} ${syncText(body) ?? ''}`;
      const decide = () => {
        if (isBlocked(category)) {
          report(category);
          // Sent later on request with a fresh request, through the original methods (never held again).
          keep(category, text, () =>
            safe(() => {
              const again = new Xhr();
              Reflect.apply(open, again, [entry.method, entry.url, true]);
              for (const [name, value] of entry.headers) Reflect.apply(setRequestHeader, again, [name, value]);
              Reflect.apply(send, again, [body]);
            }),
          );
          finishAsLoaded(this);
        } else {
          pass();
        }
      };
      // A synchronous request cannot wait; it follows the config as it is now.
      if (config !== null || !entry.async) decide();
      else whenKnown(decide);
    };
  }

  /* navigator.sendBeacon */
  const nav = win.navigator as Navigator | undefined;
  const beacon = nav?.sendBeacon;
  if (nav && typeof beacon === 'function') {
    nav.sendBeacon = function sendBeacon(url: string | URL, data?: BodyInit | null): boolean {
      const pass = () => Reflect.apply(beacon, nav, [url, data]) as boolean;
      let category: GhostCategory | null = null;
      try {
        if (!inert()) {
          category = classifyHttp({ url: String(url), friendlyName: null, body: syncText(data) }, win.location.href);
        }
      } catch {
        category = null;
      }
      if (!category) return pass();
      const text = `${String(url)} ${syncText(data) ?? ''}`;
      const hold = (category: GhostCategory) => {
        report(category);
        keep(category, text, () => void safe(() => pass()));
      };
      if (config === null) {
        whenKnown(() => {
          if (isBlocked(category)) hold(category);
          else pass();
        });
        return true;
      }
      if (isBlocked(category)) {
        hold(category);
        return true;
      }
      return pass();
    };
  }

  /* WebSocket.send */
  const Socket = win.WebSocket;
  if (typeof Socket === 'function') {
    const socketSend = Socket.prototype.send;
    Socket.prototype.send = function (this: WebSocket, data: string | ArrayBufferLike | Blob | ArrayBufferView) {
      // A closing or closed socket drops the frame anyway; skip it so the browser's console error
      // ("already in CLOSING or CLOSED state") is not reported against InstaHost's script.
      if (this.readyState === 2 || this.readyState === 3) return;
      let category: GhostCategory | null = null;
      try {
        if (!(config !== null && !config.typing)) category = classifySocketFrame(String(this.url), data);
      } catch {
        category = null;
      }
      if (!category) return Reflect.apply(socketSend, this, [data]);
      if (config === null) {
        whenKnown(() => {
          if (isBlocked(category)) report(category);
          else Reflect.apply(socketSend, this, [data]);
        });
        return;
      }
      if (isBlocked(category)) {
        report(category);
        return;
      }
      return Reflect.apply(socketSend, this, [data]);
    };
  }

  const shim: GhostShim = {
    get config() {
      return config;
    },
    get waiting() {
      return waiters.size;
    },
    get kept() {
      return kept.length;
    },
  };
  Object.defineProperty(host, INSTALLED, { value: shim });
  return shim;
}
