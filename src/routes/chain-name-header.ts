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
    for (const byte of encoder.encode(char)) {
      out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
};

export const setChainNameHeader = (c: Context, chainId: number): void => {
  c.header('X-Chain-Name', chainNameHeaderValue(getChainName(chainId)));
};
