import { vi } from 'vitest';

export const PORT_URLS = [8201, 8202, 8203, 8204, 8205].map(
  port => `http://localhost:${port}/api/health`,
);
export const MANUAL_BASE = 'http://192.168.1.50:9000';
export const MANUAL_URL = `${MANUAL_BASE}/api/health`;

type PendingProbe = {
  resolve: (response: Response) => void;
  reject: (error: unknown) => void;
};

export const inFlight = new Map<string, PendingProbe>();

export function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      return new Promise<Response>((resolve, reject) => {
        inFlight.set(url, { resolve, reject });
        init?.signal?.addEventListener('abort', () => {
          if (inFlight.get(url)) {
            inFlight.delete(url);
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          }
        });
      });
    }),
  );
}

export function okHealth(version = 'test-version'): Response {
  return new Response(JSON.stringify({ status: 'ok', version }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

export function respond(url: string, response: Response = okHealth()) {
  const probe = inFlight.get(url);
  inFlight.delete(url);
  probe?.resolve(response);
}

export const inFlightUrls = () => Array.from(inFlight.keys());
