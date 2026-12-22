import type { ApiEvent, EventData } from './types';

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
    const blockTimestamp =
      typeof e.blockTimestamp === 'number'
        ? new Date(e.blockTimestamp * 1000).toISOString()
        : (e.blockTimestamp ?? null);
    return { ...args, ...e, blockTimestamp } as EventData;
  });
