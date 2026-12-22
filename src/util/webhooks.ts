import { decodeEventLog, getEventSelector, parseAbiItem, type AbiEvent, type Log } from 'viem';
import { errorMessage } from './errorHandler';
import { fetchWithTimeout } from './fetchWithTimeout';

export const WATCH_WEBHOOK_TIMEOUT_MS = 5_000;

type WebhookEventPayload = {
  id: string;
  chainId: number;
  address: string;
  eventName: string | null;
  args: Record<string, unknown>;
  blockNumber: string;
  transactionHash: string | null;
  logIndex: number | null;
  detectedAt: string;
};

export function webhookEventId(
  chainId: number,
  txHash: string | null,
  logIndex: number | null,
): string {
  return `${chainId}:${txHash ?? 'tx?'}:${logIndex ?? -1}`;
}

const WELL_KNOWN_EVENTS: Record<string, { name: string; event: AbiEvent }> = {
  [getEventSelector('Transfer(address,address,uint256)')]: {
    name: 'Transfer',
    event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)'),
  },
  [getEventSelector('Approval(address,address,uint256)')]: {
    name: 'Approval',
    event: parseAbiItem(
      'event Approval(address indexed owner, address indexed spender, uint256 value)',
    ),
  },
  [getEventSelector('OwnershipTransferred(address,address)')]: {
    name: 'OwnershipTransferred',
    event: parseAbiItem(
      'event OwnershipTransferred(address indexed previousOwner, address indexed newOwner)',
    ),
  },
};

export function wellKnownEventName(topic0: string): string | null {
  return WELL_KNOWN_EVENTS[topic0]?.name ?? null;
}

export function eventNameFromSignature(signature: string): string | null {
  const match = /^([A-Za-z_$][A-Za-z0-9_$]*)\(/.exec(signature);
  return match !== null ? match[1] : null;
}

export function isDiscordWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'discord.com' && host !== 'www.discord.com') return false;
    return parsed.pathname.startsWith('/api/webhooks/');
  } catch {
    return false;
  }
}

export function toJsonSafeValue(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(toJsonSafeValue);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      out[key] = toJsonSafeValue(child);
    }
    return out;
  }
  return value;
}

export function buildWebhookPayload(
  chainId: number,
  watchedAddress: string,
  log: Log,
  at: Date = new Date(),
  resolvedEventNames?: ReadonlyMap<string, string>,
): WebhookEventPayload {
  const topic0 = log.topics[0] ?? null;
  let eventName: string | null = null;
  let args: Record<string, unknown>;

  const wellKnown = topic0 !== null ? WELL_KNOWN_EVENTS[topic0] : undefined;
  if (wellKnown !== undefined) {
    eventName = wellKnown.name;
    try {
      const decoded = decodeEventLog({
        abi: [wellKnown.event],
        data: log.data,
        topics: [...log.topics],
      });
      args =
        typeof decoded.args === 'object' && decoded.args !== null
          ? (toJsonSafeValue(decoded.args) as Record<string, unknown>)
          : {};
    } catch {
      args = { topics: [...log.topics], data: log.data };
    }
  } else if (topic0 !== null) {
    eventName = resolvedEventNames?.get(topic0) ?? null;
    args = { topics: [...log.topics], data: log.data };
  } else {
    args = { topics: [...log.topics], data: log.data };
  }

  return {
    id: webhookEventId(chainId, log.transactionHash ?? null, log.logIndex ?? null),
    chainId,
    address: watchedAddress.toLowerCase(),
    eventName,
    args,
    blockNumber: (log.blockNumber ?? 0n).toString(),
    transactionHash: log.transactionHash ?? null,
    logIndex: log.logIndex ?? null,
    detectedAt: at.toISOString(),
  };
}

const DISCORD_DESCRIPTION_MAX = 900;

export function summarizeArgsForEmbed(args: Record<string, unknown>): string {
  const parts = Object.entries(args).map(([key, value]) => {
    const text =
      typeof value === 'string'
        ? value
        : typeof value === 'object' && value !== null
          ? JSON.stringify(value)
          : String(value);
    return `${key}=${text}`;
  });
  const joined = parts.join(', ');
  if (joined.length <= DISCORD_DESCRIPTION_MAX) return joined;
  return `${joined.slice(0, DISCORD_DESCRIPTION_MAX - 1)}…`;
}

export function buildDiscordMessage(
  payload: WebhookEventPayload,
  txUrl: string | null,
): { content: string; embeds: { title: string; description: string; url?: string }[] } {
  const embed: { title: string; description: string; url?: string } = {
    title: payload.eventName ?? 'Event (unknown signature)',
    description: summarizeArgsForEmbed(payload.args),
  };
  if (txUrl !== null && payload.transactionHash !== null) {
    embed.url = txUrl;
  }
  return {
    content:
      `Watched address ${payload.address} emitted ${payload.eventName ?? 'an event'}` +
      ` in block ${payload.blockNumber} (chain ${payload.chainId})`,
    embeds: [embed],
  };
}

export function shortWebhookReason(reason: string): string {
  const collapsed = reason.replace(/\s+/g, ' ').trim();
  return collapsed.length <= 80 ? collapsed : `${collapsed.slice(0, 79)}…`;
}

export type WebhookSendResult = { ok: true; status: number } | { ok: false; reason: string };

export type WebhookSender = (
  url: string,
  body: unknown,
  timeoutMs?: number,
) => Promise<WebhookSendResult>;

export const fetchWebhookSender: WebhookSender = async (url, body, timeoutMs) => {
  const budget = timeoutMs ?? WATCH_WEBHOOK_TIMEOUT_MS;
  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      budget,
    );
    if (!res.ok) {
      return { ok: false, reason: shortWebhookReason(`HTTP ${res.status}`) };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { ok: false, reason: 'timeout' };
    }
    return {
      ok: false,
      reason: shortWebhookReason(errorMessage(err, 'network error')),
    };
  }
};

export async function sendWebhookWithRetry(
  url: string,
  body: unknown,
  sender: WebhookSender,
  timeoutMs?: number,
): Promise<WebhookSendResult> {
  const first = await sender(url, body, timeoutMs);
  if (first.ok) return first;
  return sender(url, body, timeoutMs);
}
