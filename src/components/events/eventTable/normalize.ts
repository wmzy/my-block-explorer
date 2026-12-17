import type { ApiEvent, EventData } from './types';

// Flattens one API response's rows into table rows: decoded args are spread
// onto the row (string JSON parsed, a bad payload degrading to an empty
// object) and a numeric block timestamp becomes an ISO string.
export const normalizeApiEvents = (rows: ApiEvent[]): EventData[] =>
  rows.map(e => {
    const args =
      typeof e.decodedArgs === 'string'
        ? (() => {
            try {
              return JSON.parse(e.decodedArgs) as Record<string, unknown>;
            } catch {
              return {};
            }
          })()
        : (e.decodedArgs ?? {});
    // null (timestamp never fetched) stays null and renders as a placeholder
    const blockTimestamp =
      typeof e.blockTimestamp === 'number'
        ? new Date(e.blockTimestamp * 1000).toISOString()
        : (e.blockTimestamp ?? null);
    return { ...args, ...e, blockTimestamp } as EventData;
  });
