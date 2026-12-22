import { fetchWithTimeout } from './fetchWithTimeout';

export async function fetchJson(
  url: string,
  timeoutMs: number,
  init?: RequestInit,
): Promise<unknown> {
  const response = await fetchWithTimeout(url, init ?? {}, timeoutMs);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
