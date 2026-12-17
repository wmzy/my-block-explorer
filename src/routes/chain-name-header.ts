// The one writer of the X-Chain-Name response header every chain-scoped
// route sets (routes/addresses, contracts, events, search, storage). Node
// accepts only Latin-1 bytes in a header value: a custom chain registered
// under a CJK or emoji name made the response write throw ERR_INVALID_CHAR,
// which the app-level onError rendered as a 500 on EVERY chain-scoped
// endpoint of that chain. Chain names stay free-form Unicode, so the
// header value percent-encodes (UTF-8, uppercase hex) every character
// outside printable Latin-1; '%' itself is encoded as %25 so the encoding
// round-trips losslessly. Characters Node does accept (U+0020–U+007E,
// U+00A0–U+00FF) pass through verbatim — an ASCII name is byte-identical.
// Documented in openapi.ts ("Common response headers").
import type { Context } from 'hono';
import { getChainName } from '../config/chains';

const encoder = new TextEncoder();

const isVerbatim = (codePoint: number): boolean =>
  (codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xa0 && codePoint <= 0xff);

export const chainNameHeaderValue = (name: string): string => {
  let out = '';
  for (const char of name) {
    const codePoint = char.codePointAt(0)!;
    if (codePoint !== 0x25 && isVerbatim(codePoint)) {
      out += char;
      continue;
    }
    // TextEncoder rather than encodeURIComponent: a lone surrogate —
    // reachable through JSON.parse('"\\ud800"') — must not throw here
    // either; it encodes as U+FFFD like every other well-formed scalar.
    for (const byte of encoder.encode(char)) {
      out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
};

export const setChainNameHeader = (c: Context, chainId: number): void => {
  c.header('X-Chain-Name', chainNameHeaderValue(getChainName(chainId)));
};
