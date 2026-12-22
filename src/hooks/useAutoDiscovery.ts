import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  setApiBase,
  getStoredManualBase,
  getSameOriginApiBase,
  storeManualBase,
} from '@/util/apiBase';
import { DEFAULT_PROBE_PORTS } from '@/config/discovery';
import { errorMessage } from '@/util/errorHandler';
import { fetchWithTimeout } from '@/util/fetchWithTimeout';

export { DEFAULT_PROBE_PORTS as DEFAULT_PORTS };
const DEFAULT_HOST = 'localhost';
const PROBE_TIMEOUT_MS = 1500;
const MANUAL_URL_TIMEOUT_MS = 5000;

async function probeHealth(url: string, timeoutMs: number): Promise<Record<string, unknown>> {
  try {
    const response = await fetchWithTimeout(
      `${url}/api/health`,
      { headers: { Accept: 'application/json' } },
      timeoutMs,
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const health = await response.json();
    if (typeof health !== 'object' || health === null) {
      throw new Error('Invalid health response');
    }
    return health as Record<string, unknown>;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Request timeout', { cause: error });
    }
    throw error;
  }
}

async function probePort(
  port: number,
  host = DEFAULT_HOST,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<ServiceInfo | null> {
  const url = `http://${host}:${port}`;
  const startTime = Date.now();
  let health: Record<string, unknown>;
  try {
    health = await probeHealth(url, timeoutMs);
  } catch {
    return null;
  }

  if (!health?.status) return null;

  return {
    host,
    port,
    url,
    version: health.version as string | undefined,
    latency: Date.now() - startTime,
  };
}

function serviceInfoFromUrl(url: string, health: Record<string, unknown>): ServiceInfo {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parseInt(parsed.port, 10) || (parsed.protocol === 'https:' ? 443 : 80),
    url,
    version: health.version as string | undefined,
  };
}

export type DiscoveryStatus =
  | 'idle'
  | 'discovering'
  | 'found'
  | 'not-found'
  | 'error';

export type ServiceInfo = {
  host: string;
  port: number;
  url: string;
  version?: string;
  latency?: number;
};

export type ManualBaseFallback = {
  configured: string;
  using: string;
};

function sameBackendOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

export function useAutoDiscovery() {
  const sameOriginBase = getSameOriginApiBase();
  const [status, setStatus] = useState<DiscoveryStatus>(sameOriginBase === null ? 'idle' : 'found');
  const [serviceInfo, setServiceInfo] = useState<ServiceInfo | null>(() =>
    sameOriginBase === null ? null : serviceInfoFromUrl(sameOriginBase, {}),
  );
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [switchedFromManual, setSwitchedFromManual] = useState<ManualBaseFallback | null>(null);

  const attemptRef = useRef(0);
  const beginAttempt = useCallback((): number => {
    attemptRef.current += 1;
    return attemptRef.current;
  }, []);

  const isConnected = useMemo(() => status === 'found', [status]);

  const discover = useCallback(
    async (
      ports: readonly number[] = DEFAULT_PROBE_PORTS,
      host = DEFAULT_HOST,
    ): Promise<ServiceInfo | null> => {
      const attempt = beginAttempt();
      setStatus('discovering');
      setError(null);
      setIsScanning(true);
      setServiceInfo(null);

      try {
        const services = await Promise.all(ports.map(port => probePort(port, host)));
        if (attempt !== attemptRef.current) return null;
        const service = services.find(candidate => candidate !== null) ?? null;

        if (service) {
          setServiceInfo(service);
          setStatus('found');
          setApiBase(service.url);
          return service;
        }

        setStatus('not-found');
        return null;
      } catch (err) {
        if (attempt !== attemptRef.current) return null;
        setError(errorMessage(err, 'Discovery failed'));
        setStatus('error');
        return null;
      } finally {
        if (attempt === attemptRef.current) setIsScanning(false);
      }
    },
    [beginAttempt],
  );

  const trySavedThenScan = useCallback(
    async (attempt: number, onSavedFound?: () => void): Promise<ServiceInfo | null> => {
      const sameOrigin = getSameOriginApiBase();
      if (sameOrigin !== null) {
        let version: string | undefined;
        try {
          const health = await probeHealth(sameOrigin, MANUAL_URL_TIMEOUT_MS);
          version = typeof health.version === 'string' ? health.version : undefined;
        } catch {
          // Keep the same-origin connection; only the version is missing.
        }
        if (attempt !== attemptRef.current) return null;
        const info = serviceInfoFromUrl(sameOrigin, {});
        setServiceInfo(version === undefined ? info : { ...info, version });
        setStatus('found');
        setApiBase(sameOrigin);
        setSwitchedFromManual(null);
        onSavedFound?.();
        return info;
      }

      const savedUrl = getStoredManualBase();
      if (savedUrl) {
        try {
          const health = await probeHealth(savedUrl, MANUAL_URL_TIMEOUT_MS);

          if (attempt !== attemptRef.current) return null;
          if (health?.status) {
            const info = serviceInfoFromUrl(savedUrl, health);
            setServiceInfo(info);
            setStatus('found');
            setApiBase(savedUrl);
            setSwitchedFromManual(null);
            onSavedFound?.();
            return info;
          }
        } catch {
          // Saved URL unreachable right now: fall through to the scan
          // without erasing the stored choice.
        }
      }

      const service = await discover();
      if (savedUrl && service && !sameBackendOrigin(service.url, savedUrl)) {
        setSwitchedFromManual({ configured: savedUrl, using: service.url });
      }
      return service;
    },
    [discover],
  );

  const autoDiscover = useCallback(async (): Promise<ServiceInfo | null> => {
    return trySavedThenScan(beginAttempt());
  }, [trySavedThenScan, beginAttempt]);

  const setApiUrl = useCallback(
    async (url: string): Promise<boolean> => {
      const attempt = beginAttempt();
      try {
        const health = await probeHealth(url, MANUAL_URL_TIMEOUT_MS);

        if (attempt !== attemptRef.current) return false;
        if (health?.status) {
          setServiceInfo(serviceInfoFromUrl(url, health));
          setStatus('found');
          setError(null);
          setSwitchedFromManual(null);

          storeManualBase(url);
          setApiBase(url);

          return true;
        }

        return false;
      } catch (err) {
        if (attempt !== attemptRef.current) return false;
        setError(errorMessage(err, 'Invalid API URL'));
        return false;
      }
    },
    [beginAttempt],
  );

  const disconnect = useCallback(() => {
    beginAttempt();
    setApiBase('');
    setServiceInfo(null);
    setError(null);
    setIsScanning(false);
    setStatus('not-found');
  }, [beginAttempt]);

  const reconnect = useCallback(async (): Promise<ServiceInfo | null> => {
    const attempt = beginAttempt();
    if (getStoredManualBase()) {
      setStatus('discovering');
      setIsScanning(true);
      setError(null);
    }
    return trySavedThenScan(attempt, () => setIsScanning(false));
  }, [trySavedThenScan, beginAttempt]);

  useEffect(() => {
    void autoDiscover();
  }, [autoDiscover]);

  return {
    status,
    serviceInfo,
    error,
    isScanning,
    isConnected,
    switchedFromManual,
    discover,
    autoDiscover,
    setApiUrl,
    disconnect,
    reconnect,
  };
}
