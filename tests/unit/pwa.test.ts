import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'haze-ui';
import { registerPwa } from '@/util/pwa';
import { setLocale } from '@/i18n/locale';

type FakeWorker = EventTarget & { state: string; postMessage: ReturnType<typeof vi.fn> };

const makeWorker = (state: string): FakeWorker =>
  Object.assign(new EventTarget(), { state, postMessage: vi.fn() });

type FakeRegistration = EventTarget & {
  installing: FakeWorker | null;
};

const fakeServiceWorker = () =>
  Object.assign(new EventTarget(), {
    controller: null as FakeWorker | null,
    register: vi.fn(),
  });

type FakeSW = ReturnType<typeof fakeServiceWorker>;

describe('registerPwa', () => {
  let addEventListenerSpy: ReturnType<typeof vi.spyOn>;
  let loadHandlers: ((...args: unknown[]) => void)[];
  let sw: FakeSW;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('PROD', true);
    loadHandlers = [];
    addEventListenerSpy = vi.spyOn(window, 'addEventListener').mockImplementation(((
      type: string,
      handler: (...args: unknown[]) => void,
    ) => {
      if (type === 'load') loadHandlers.push(handler);
    }) as typeof window.addEventListener);
    sw = fakeServiceWorker();
    Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
  });

  afterEach(() => {
    addEventListenerSpy.mockRestore();
    vi.unstubAllEnvs();
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  const fireLoad = () => {
    for (const handler of loadHandlers) handler();
  };

  it('never registers in development builds', () => {
    vi.stubEnv('PROD', false);
    registerPwa();
    expect(loadHandlers).toHaveLength(0);
    expect(sw.register).not.toHaveBeenCalled();
  });

  it('is a no-op without service-worker support', () => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    expect(() => registerPwa()).not.toThrow();
    expect(loadHandlers).toHaveLength(0);
  });

  it('registers the base-prefixed worker script on window load', async () => {
    sw.register.mockResolvedValue({ addEventListener: vi.fn(), installing: null });
    registerPwa();
    expect(sw.register).not.toHaveBeenCalled();
    fireLoad();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalledTimes(1));
    expect(sw.register).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}sw.js`);
  });

  it('stays silent when registration fails', async () => {
    sw.register.mockRejectedValue(new Error('no sw for you'));
    registerPwa();
    fireLoad();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalled());
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('offers Reload via a persistent toast when an update finished installing', async () => {
    const waiting = makeWorker('installing');
    const registration: FakeRegistration = Object.assign(new EventTarget(), {
      installing: waiting,
    });
    sw.register.mockResolvedValue(registration);
    registerPwa();
    fireLoad();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalled());

    sw.controller = makeWorker('activated');
    registration.dispatchEvent(new Event('updatefound'));
    waiting.state = 'installed';
    waiting.dispatchEvent(new Event('statechange'));

    expect(toast.info).toHaveBeenCalledTimes(1);
    const call = vi.mocked(toast.info).mock.calls.at(0);
    if (call === undefined) throw new Error('update toast call missing');
    const [message, options] = call;
    expect(message).toContain('update');
    expect(options?.duration).toBe(0);
    expect(options?.action?.label).toBe('Reload');

    options?.action?.onClick();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('localizes the update toast under zh-CN', async () => {
    setLocale('zh-CN');
    const waiting = makeWorker('installing');
    const registration: FakeRegistration = Object.assign(new EventTarget(), {
      installing: waiting,
    });
    sw.register.mockResolvedValue(registration);
    registerPwa();
    fireLoad();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalled());

    sw.controller = makeWorker('activated');
    registration.dispatchEvent(new Event('updatefound'));
    waiting.state = 'installed';
    waiting.dispatchEvent(new Event('statechange'));

    const call = vi.mocked(toast.info).mock.calls.at(0);
    if (call === undefined) throw new Error('update toast call missing');
    const [message, options] = call;
    expect(message).toBe('重新加载以应用更新。');
    expect(options?.title).toBe('有新版本可用。');
    expect(options?.action?.label).toBe('重新加载');
  });

  it('does not toast on a first install (no controlling worker yet)', async () => {
    const installing = makeWorker('installing');
    const registration: FakeRegistration = Object.assign(new EventTarget(), {
      installing,
    });
    sw.register.mockResolvedValue(registration);
    registerPwa();
    fireLoad();
    await vi.waitFor(() => expect(sw.register).toHaveBeenCalled());

    installing.state = 'installed';
    installing.dispatchEvent(new Event('statechange'));

    expect(toast.info).not.toHaveBeenCalled();
  });
});
