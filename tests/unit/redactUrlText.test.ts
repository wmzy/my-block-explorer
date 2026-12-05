// Error text crosses API/log/MCP boundaries; keyed RPC URLs must not.
import { describe, it, expect } from 'vitest';
import { redactUrlsInText } from '@/util/redactUrlText';

describe('redactUrlsInText', () => {
  it('collapses a keyed RPC URL to scheme + host', () => {
    expect(
      redactUrlsInText('HTTP request failed. URL: https://eth-mainnet.g.alchemy.com/v2/SECRET123'),
    ).toBe('HTTP request failed. URL: https://eth-mainnet.g.alchemy.com/…');
  });

  it('strips userinfo and query strings', () => {
    expect(redactUrlsInText('dial https://user:pass@rpc.example/path?key=abc failed')).toBe(
      'dial https://rpc.example/… failed',
    );
  });

  it('collapses unparsable matches rather than leaking them', () => {
    expect(redactUrlsInText('bad http://%%% value')).toBe('bad … value');
  });

  it('leaves text without URLs untouched (byte-identical)', () => {
    const text = 'Transaction not found (HTTP 404).';
    expect(redactUrlsInText(text)).toBe(text);
  });

  it('handles multiple URLs in one message', () => {
    expect(redactUrlsInText('a https://x.example/1 b http://y.example/2')).toBe(
      'a https://x.example/… b http://y.example/…',
    );
  });
});
