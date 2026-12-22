import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { setApiBase } from '@/util/apiBase';
import type { WatchFeedEvent } from '@/types/watch';

vi.mock('react-dom/client', () => ({ createRoot: () => ({ render: vi.fn() }) }));

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, Set<(event: { data: string }) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: { data: string }) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, data: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
}

class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn();
  static instances: Array<{ title: string; tag: string | undefined }> = [];
  title: string;
  tag: string | undefined;
  constructor(title: string, options?: { tag?: string }) {
    this.title = title;
    this.tag = options?.tag;
    FakeNotification.instances.push({ title, tag: options?.tag });
  }
}

const BASE = 'http://backend.test';
const CHAIN_KEY = 'be:lastChainId';

const permissionChangeListeners = new Set<() => void>();
const permissionsDouble = {
  query: () =>
    Promise.resolve({
      addEventListener: (_type: 'change', listener: () => void) => {
        permissionChangeListeners.add(listener);
      },
    }),
};

const dispatchPermissionChange = (): void => {
  for (const listener of permissionChangeListeners) listener();
};

const streamUrls = (): string[] => FakeEventSource.instances.map(source => source.url);

describe('watch notification SSE gating (src/index.tsx wireWatchNotifications)', () => {
  beforeAll(async () => {
    vi.useFakeTimers();
    const rootEl = document.createElement('div');
    rootEl.id = 'root';
    document.body.appendChild(rootEl);
    localStorage.setItem(CHAIN_KEY, '1');
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('Notification', FakeNotification);
    Object.assign(navigator, { permissions: permissionsDouble });
    FakeNotification.permission = 'default';
    setApiBase(BASE);
    await import('@/index');
  });

  afterAll(() => {
    FakeNotification.permission = 'denied';
    setApiBase('');
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'permissions');
  });

  it('never subscribes while permission is default/denied — even with base+chain present, even across poll ticks', () => {
    expect(FakeEventSource.instances).toHaveLength(0);

    dispatchPermissionChange();
    expect(FakeEventSource.instances).toHaveLength(0);

    FakeNotification.permission = 'denied';
    dispatchPermissionChange();
    expect(FakeEventSource.instances).toHaveLength(0);

    vi.advanceTimersByTime(30_000);
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('subscribes on the permissionchange flip to granted (current chain, one stream)', async () => {
    FakeNotification.permission = 'granted';
    dispatchPermissionChange();

    expect(streamUrls()).toEqual([`${BASE}/api/chains/1/blocks/stream`]);
    expect(FakeEventSource.instances[0].closed).toBe(false);

    vi.advanceTimersByTime(10_000);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('raises one browser Notification per log frame, deduped by chain:txHash:logIndex', async () => {
    const { watchEventKey } = await import('@/services/watch');
    const frame: WatchFeedEvent = {
      kind: 'log',
      chainId: 1,
      address: '0x1234567890abcdef1234567890abcdef12345678',
      blockNumber: '101',
      txHash: '0xabc0000000000000000000000000000000000000000000000000000000000def',
      logIndex: 7,
      topic0: null,
      message: null,
      at: '2026-09-30T00:00:00.000Z',
    };
    const source = FakeEventSource.instances[0];
    const wire = JSON.stringify(frame);

    source.emit('watch', wire);
    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0].title).toBe('Watch activity');
    expect(FakeNotification.instances[0].tag).toBe(watchEventKey(frame));

    source.emit('watch', wire);
    expect(FakeNotification.instances).toHaveLength(1);

    const gapFrame: WatchFeedEvent = {
      ...frame,
      kind: 'gap',
      txHash: null,
      logIndex: null,
    };
    source.emit('watch', JSON.stringify(gapFrame));
    expect(FakeNotification.instances).toHaveLength(1);
  });

  it('keeps the api-base trigger: base loss closes the stream, arrival re-opens it', () => {
    setApiBase('');
    expect(FakeEventSource.instances[0].closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(1);

    setApiBase(BASE);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(streamUrls()[1]).toBe(`${BASE}/api/chains/1/blocks/stream`);
    expect(FakeEventSource.instances[1].closed).toBe(false);
  });

  it('re-subscribes through the poll when the remembered chain changes (while granted)', () => {
    localStorage.setItem(CHAIN_KEY, '11155111');
    vi.advanceTimersByTime(5_000);

    expect(FakeEventSource.instances).toHaveLength(3);
    expect(streamUrls()[2]).toBe(`${BASE}/api/chains/11155111/blocks/stream`);
    expect(FakeEventSource.instances[1].closed).toBe(true);
    expect(FakeEventSource.instances[2].closed).toBe(false);
  });

  it('revoking permission tears the subscription and the poll back down', () => {
    FakeNotification.permission = 'denied';
    dispatchPermissionChange();

    expect(FakeEventSource.instances[2].closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(3);

    localStorage.setItem(CHAIN_KEY, '1');
    vi.advanceTimersByTime(30_000);
    expect(FakeEventSource.instances).toHaveLength(3);

    FakeNotification.permission = 'granted';
    dispatchPermissionChange();
    expect(FakeEventSource.instances).toHaveLength(4);
    expect(streamUrls()[3]).toBe(`${BASE}/api/chains/1/blocks/stream`);
  });
});
