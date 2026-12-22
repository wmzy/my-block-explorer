import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoDiscovery } from '@/hooks/useAutoDiscovery';
import { getApiBase, setApiBase, getStoredManualBase } from '@/util/apiBase';
import {
  inFlight,
  inFlightUrls,
  installFetch,
  MANUAL_BASE,
  MANUAL_URL,
  PORT_URLS,
  respond,
} from './helpers/autoDiscoveryKit';

describe('useAutoDiscovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installFetch();
    localStorage.clear();
    setApiBase('');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('probes all five ports in parallel within a single 1.5s budget', async () => {
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});

    expect(inFlightUrls()).toEqual(PORT_URLS);
    expect(result.current.status).toBe('discovering');

    await act(async () => {
      vi.advanceTimersByTime(1499);
    });
    expect(result.current.status).toBe('discovering');
    expect(inFlight.size).toBe(5);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.status).toBe('not-found');
    expect(result.current.isScanning).toBe(false);
    expect(result.current.serviceInfo).toBeNull();
    expect(getApiBase()).toBe('');
  });

  it('picks the lowest healthy port even when a higher one answers first', async () => {
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});

    respond(PORT_URLS[2]);
    await act(async () => {});
    expect(result.current.status).toBe('discovering');

    respond(PORT_URLS[0]);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(result.current.status).toBe('found');
    expect(result.current.serviceInfo?.port).toBe(8201);
    expect(getApiBase()).toBe('http://localhost:8201');
  });

  it('probes a stored manual base first and never port-scans when it is alive', async () => {
    localStorage.setItem('my-block-explorer-api-url', MANUAL_BASE);
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});

    expect(inFlightUrls()).toEqual([MANUAL_URL]);

    respond(MANUAL_URL);
    await act(async () => {});

    expect(result.current.status).toBe('found');
    expect(result.current.serviceInfo?.url).toBe(MANUAL_BASE);
    expect(result.current.serviceInfo?.port).toBe(9000);
    expect(getApiBase()).toBe(MANUAL_BASE);
  });

  it('keeps a dead stored manual base stored while degrading to the scan', async () => {
    localStorage.setItem('my-block-explorer-api-url', MANUAL_BASE);
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});

    await act(async () => {
      vi.advanceTimersByTime(4999);
    });
    expect(inFlightUrls()).toEqual([MANUAL_URL]);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(inFlightUrls()).toEqual(PORT_URLS);
    expect(getStoredManualBase()).toBe(MANUAL_BASE);

    respond(PORT_URLS[3]);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(result.current.status).toBe('found');
    expect(result.current.serviceInfo?.port).toBe(8204);
    expect(getApiBase()).toBe('http://localhost:8204');
    expect(getStoredManualBase()).toBe(MANUAL_BASE);
  });

  it('degrades to the scan immediately when the stored base errors (not times out)', async () => {
    localStorage.setItem('my-block-explorer-api-url', MANUAL_BASE);
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});

    const probe = inFlight.get(MANUAL_URL);
    inFlight.delete(MANUAL_URL);
    probe?.reject(new TypeError('Failed to fetch'));
    await act(async () => {});

    expect(inFlightUrls()).toEqual(PORT_URLS);
    expect(getStoredManualBase()).toBe(MANUAL_BASE);

    respond(PORT_URLS[0]);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.status).toBe('found');
    expect(getApiBase()).toBe('http://localhost:8201');
  });

  it('does not let a late scan overwrite a newer explicit setApiUrl', async () => {
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});
    expect(inFlightUrls()).toEqual(PORT_URLS);

    await act(async () => {
      const connected = result.current.setApiUrl(MANUAL_BASE);
      respond(MANUAL_URL);
      await expect(connected).resolves.toBe(true);
    });
    expect(getApiBase()).toBe(MANUAL_BASE);

    respond(PORT_URLS[0]);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(getApiBase()).toBe(MANUAL_BASE);
    expect(result.current.serviceInfo?.url).toBe(MANUAL_BASE);
    expect(result.current.status).toBe('found');
  });

  it('does not let a late scan overwrite a disconnect', async () => {
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});

    act(() => {
      result.current.disconnect();
    });
    expect(getApiBase()).toBe('');

    respond(PORT_URLS[0]);
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });

    expect(getApiBase()).toBe('');
    expect(result.current.status).toBe('not-found');
  });

  it('setApiUrl connects mid-session and persists the manual base', async () => {
    const { result } = renderHook(() => useAutoDiscovery());
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.status).toBe('not-found');

    await act(async () => {
      const connected = result.current.setApiUrl('http://localhost:8201');
      respond(PORT_URLS[0]);
      await expect(connected).resolves.toBe(true);
    });

    expect(result.current.status).toBe('found');
    expect(result.current.isConnected).toBe(true);
    expect(getApiBase()).toBe('http://localhost:8201');
    expect(getStoredManualBase()).toBe('http://localhost:8201');
  });
});
