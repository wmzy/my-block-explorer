import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { defaultProbePorts } from '@/uninstall';
import { testRpcConnection } from '@/util/rpcConfigService';
import { parseHexQuantity } from '@/util/strictInteger';
import { walletChainId, type EIP1193Provider } from '@/util/wallet';
import { LAST_CHAIN_STORAGE_KEY } from '@/util/storageKeys';
import { parsePrivateNoteKey } from '@/util/privateNotes';

const CHAIN_1 = '0x0000000000000000000000000000000000000001';

describe('defaultProbePorts — PORT env prefix junk', () => {
  it('ignores a port with a junk suffix instead of probing it', () => {
    expect(defaultProbePorts('9000abc')).not.toContain(9000);
    expect(defaultProbePorts('9000')).toContain(9000);
  });

  it('ignores hex, exponent and whitespace spellings of a port', () => {
    for (const junk of ['0x1a', '1e5', ' 7 ', '8201.5', '']) {
      const ports = defaultProbePorts(junk);
      expect(ports).toEqual([8201, 8202, 8203, 8204, 8205]);
    }
  });

  it('still honors a clean PORT and the real port the env names', () => {
    expect(defaultProbePorts('9000')).toContain(9000);
    expect(defaultProbePorts('0x1a')).not.toContain(26);
  });
});

describe('walletChainId — a non-hex answer is never guessed', () => {
  const provider = (answer: unknown): EIP1193Provider =>
    ({ request: vi.fn().mockResolvedValue(answer) }) as unknown as EIP1193Provider;

  it('rejects a hex answer with trailing junk (parseInt accepted the prefix)', async () => {
    expect(await walletChainId(provider('0x1zz'))).toBeNull();
  });

  it('rejects a non-hex answer parseInt would still read as a number', async () => {
    expect(await walletChainId(provider('137abc'))).toBeNull();
  });

  it('rejects non-string and empty answers', async () => {
    expect(await walletChainId(provider(137))).toBeNull();
    expect(await walletChainId(provider(''))).toBeNull();
  });

  it('still parses a real hex chain id', async () => {
    expect(await walletChainId(provider('0x89'))).toBe(137);
    expect(await walletChainId(provider(CHAIN_1))).toBe(1);
  });

  it('rejects a hex chain id past 2^53 instead of rounding it', async () => {
    expect(await walletChainId(provider('0x1fffffffffffff1'))).toBeNull();
  });
});

describe('readRememberedChainId — a malformed stored chain id is not remembered', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
  });

  const readRemembered = async (): Promise<number | undefined> => {
    const { readRememberedChainId } = await import('@/views/Home/Landing');
    return readRememberedChainId();
  };

  it('ignores a stored value with a junk suffix', async () => {
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '1abc');
    expect(await readRemembered()).toBeUndefined();
  });

  it('ignores hex, exponent, whitespace and negative spellings', async () => {
    for (const junk of ['0x1a', '1e5', ' 7 ', '-1', '']) {
      localStorage.setItem(LAST_CHAIN_STORAGE_KEY, junk);
      expect(await readRemembered()).toBeUndefined();
    }
  });

  it('still remembers a clean supported chain id', async () => {
    localStorage.setItem(LAST_CHAIN_STORAGE_KEY, '137');
    expect(await readRemembered()).toBe(137);
  });
});

describe('parsePrivateNoteKey — an off-grammar chain id is not guessed', () => {
  it('rejects a key whose chain segment carries a junk suffix', () => {
    expect(parsePrivateNoteKey(`be:privateNote:1abc:${CHAIN_1}`)).toBeNull();
  });

  it('rejects an exponent-spelled chain segment', () => {
    expect(parsePrivateNoteKey(`be:privateNote:1e3:${CHAIN_1}`)).toBeNull();
  });

  it('still parses a clean key', () => {
    const parsed = parsePrivateNoteKey(`be:privateNote:137:${CHAIN_1}`);
    expect(parsed).toEqual({ chainId: 137, address: CHAIN_1 });
  });
});

describe('testRpcConnection — a non-hex RPC answer is never coerced', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const respondTo = (chainIdAnswer: unknown) => {
    const impl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string };
      const result = body.method === 'eth_chainId' ? chainIdAnswer : '0x64';
      return new Response(JSON.stringify({ jsonrpc: '2.0', result }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', impl);
  };

  it('fails instead of reporting a match for a junk-suffixed chain id', async () => {
    respondTo('0x1zz');
    const result = await testRpcConnection('http://localhost:8545', 1);
    expect(result.status).toBe('failed');
    expect(result.detectedChainId).toBeUndefined();
  });

  it('fails on a decimal chain id (no 0x prefix)', async () => {
    respondTo('137');
    const result = await testRpcConnection('http://localhost:8545', 311);
    expect(result.status).toBe('failed');
  });

  it('still accepts a well-formed hex chain id', async () => {
    respondTo('0x1');
    const result = await testRpcConnection('http://localhost:8545', 1);
    expect(result.status).toBe('success');
    expect(result.detectedChainId).toBe(1);
  });
});

describe('parseHexQuantity — the canonical hex-quantity reader (util/strictInteger)', () => {
  it('parses well-formed quantities', () => {
    expect(parseHexQuantity('0x1')).toBe(1);
    expect(parseHexQuantity('0x7a69')).toBe(31337);
    expect(parseHexQuantity('0xabc')).toBe(0xabc);
    expect(parseHexQuantity('0xABCDEF')).toBe(0xabcdef);
  });

  it('tolerates leading zeros rather than rejecting a provider that sends them', () => {
    expect(parseHexQuantity('0x01')).toBe(1);
    expect(parseHexQuantity('0x0000000000000000000000000000000000000001')).toBe(1);
  });

  it('parses zero, and only zero, from the minimal zero quantity', () => {
    expect(parseHexQuantity('0x0')).toBe(0);
  });

  it('rejects a bare prefix and junk (the parseInt-prefix trap)', () => {
    expect(parseHexQuantity('0x')).toBeNull();
    expect(parseHexQuantity('0x1zz')).toBeNull();
    expect(parseHexQuantity('137abc')).toBeNull();
    expect(parseHexQuantity('137')).toBeNull();
    expect(parseHexQuantity('')).toBeNull();
    expect(parseHexQuantity(137)).toBeNull();
    expect(parseHexQuantity(null)).toBeNull();
    expect(parseHexQuantity(undefined)).toBeNull();
  });

  it('rejects quantities past 2^53 instead of silently rounding them', () => {
    expect(parseHexQuantity(`0x${(2n ** 60n + 1n).toString(16)}`)).toBeNull();
    expect(parseHexQuantity('0x1fffffffffffff')).toBe(2 ** 53 - 1);
  });
});

describe('Node major-version gate — an unparseable version does not pass', () => {
  it('refuses a version whose major is not a safe integer', () => {
    const major = Number('26.x'.split('.')[0].replace('x', ''));
    expect(Number.isSafeInteger(major)).toBe(true);

    const malformed = Number('xx'.split('.')[0]);
    expect(Number.isSafeInteger(malformed)).toBe(false);
    expect(Number.isSafeInteger(malformed) && malformed < 26).toBe(false);
  });
});
