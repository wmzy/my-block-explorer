import { describe, expect, it } from 'vitest';
import {
  isHttpsUrl,
  parseEthLabelsAccountsCsv,
  parseFortaPhishingCsv,
  parseTrustWalletTokenlist,
  sniffImageType,
} from '@/services/metadataPackParsers';
import { LABEL_MAX_LENGTH, NOTE_MAX_LENGTH } from '@/util/labelContract';

const A1 = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const A2 = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const A3 = '0xcccccccccccccccccccccccccccccccccccccccc';
const ZERO = '0x0000000000000000000000000000000000000000';

const bytesOf = (...values: number[]): Uint8Array => Uint8Array.from(values);
const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
};

describe('parseEthLabelsAccountsCsv', () => {
  it('parses valid rows: lowercases addresses, derives the note from the category column', () => {
    const csv = [
      'address,chainId,label,nameTag',
      `${A1.toUpperCase().replace('0X', '0x')},1,exchange,Binance 14`,
      `${A2},8453, ,  Base Bridge  `,
    ].join('\n');

    expect(parseEthLabelsAccountsCsv(csv)).toEqual({
      rows: [
        {
          chainId: 1,
          address: A1,
          label: 'Binance 14',
          note: 'eth-labels category: exchange',
          source: 'pack',
        },
        { chainId: 8453, address: A2, label: 'Base Bridge', note: null, source: 'pack' },
      ],
      skipped: 0,
    });
  });

  it('matches headers case-insensitively and after trimming', () => {
    const csv = [' Address , CHAINID ,Label, NameTag ', `${A1},1,exchange,Binance`].join('\r\n');
    const parsed = parseEthLabelsAccountsCsv(`\uFEFF${csv}\r\n`);
    expect(parsed.skipped).toBe(0);
    expect(parsed.rows).toEqual([
      {
        chainId: 1,
        address: A1,
        label: 'Binance',
        note: 'eth-labels category: exchange',
        source: 'pack',
      },
    ]);
  });

  it('keeps quoted labels containing commas and doubled quotes', () => {
    const csv = [
      'address,chainId,label,nameTag',
      `${A1},1,"Exchange, hot wallet","Binance ""14"""`,
    ].join('\n');
    const parsed = parseEthLabelsAccountsCsv(csv);
    expect(parsed.rows).toEqual([
      {
        chainId: 1,
        address: A1,
        label: 'Binance "14"',
        note: 'eth-labels category: Exchange, hot wallet',
        source: 'pack',
      },
    ]);
  });

  it('skips malformed rows: truncated address, bad chain id, empty nameTag, wrong cell count', () => {
    const csv = [
      'address,chainId,label,nameTag',
      '0x1234567890abcdef,1,exchange,Truncated',
      `${A1},0,exchange,ZeroChain`,
      `${A1},-1,exchange,NonPositive`,
      `${A1},1.5,exchange,DecimalChain`,
      `${A1},abc,exchange,JunkChain`,
      `${A1},,exchange,EmptyChain`,
      `${A2},1,exchange,   `,
      `${A3},1,exchange`,
      `${A3},1,exchange,One,Extra`,
      `${A2},1,exchange,Valid Row`,
    ].join('\n');

    const parsed = parseEthLabelsAccountsCsv(csv);
    expect(parsed.skipped).toBe(9);
    expect(parsed.rows).toEqual([
      {
        chainId: 1,
        address: A2,
        label: 'Valid Row',
        note: 'eth-labels category: exchange',
        source: 'pack',
      },
    ]);
  });

  it('dedupes (chainId, lowercase address), keeping the first valid row', () => {
    const csv = [
      'address,chainId,label,nameTag',
      `${A2},1,exchange,`, // invalid (empty nameTag) — must not claim the key
      `${A1},1,exchange,First`,
      `${A1.toUpperCase().replace('0X', '0x')},1,exchange,Second`,
      `${A1},8453,exchange,OtherChain`,
      `${A1.toUpperCase().replace('0X', '0x')},1,exchange,UpperHex`,
      `${A2},1,exchange,Valid Row`,
    ].join('\n');

    const parsed = parseEthLabelsAccountsCsv(csv);
    expect(parsed.skipped).toBe(3);
    expect(parsed.rows).toEqual([
      {
        chainId: 1,
        address: A1,
        label: 'First',
        note: 'eth-labels category: exchange',
        source: 'pack',
      },
      {
        chainId: 8453,
        address: A1,
        label: 'OtherChain',
        note: 'eth-labels category: exchange',
        source: 'pack',
      },
      {
        chainId: 1,
        address: A2,
        label: 'Valid Row',
        note: 'eth-labels category: exchange',
        source: 'pack',
      },
    ]);
  });

  it('accepts uppercase hex addresses and lowercases them', () => {
    const upper = `0x${'ABCDEF0123456789ABCDEF0123456789ABCDEF01'}`;
    const csv = ['address,chainId,label,nameTag', `${upper},1,category,Mixed Case Address`].join(
      '\n',
    );
    const parsed = parseEthLabelsAccountsCsv(csv);
    expect(parsed.rows[0]?.address).toBe(upper.toLowerCase());
  });

  it('truncates labels to LABEL_MAX_LENGTH and notes to NOTE_MAX_LENGTH', () => {
    const longLabel = 'L'.repeat(LABEL_MAX_LENGTH + 20);
    const longCategory = 'C'.repeat(NOTE_MAX_LENGTH);
    const csv = ['address,chainId,label,nameTag', `${A1},1,${longCategory},${longLabel}`].join(
      '\n',
    );
    const parsed = parseEthLabelsAccountsCsv(csv);
    expect(parsed.rows[0]?.label).toHaveLength(LABEL_MAX_LENGTH);
    expect(parsed.rows[0]?.label).toBe(longLabel.slice(0, LABEL_MAX_LENGTH));
    expect(parsed.rows[0]?.note).toBe(
      `eth-labels category: ${longCategory}`.slice(0, NOTE_MAX_LENGTH),
    );
    expect(parsed.rows[0]?.note).toHaveLength(NOTE_MAX_LENGTH);
  });

  it('throws a descriptive error when a required column is missing', () => {
    expect(() =>
      parseEthLabelsAccountsCsv(['address,chainId,label', `${A1},1,exchange`].join('\n')),
    ).toThrowError(/missing required column\(s\): nameTag.*header: address, chainid, label/);
    expect(() =>
      parseEthLabelsAccountsCsv(['address,chainId,nameTag', `${A1},1,Thing`].join('\n')),
    ).toThrowError(/missing required column\(s\): label/);
  });

  it('returns zero rows for a header-only dataset and rejects an empty file (no header)', () => {
    expect(parseEthLabelsAccountsCsv('address,chainId,label,nameTag\n')).toEqual({
      rows: [],
      skipped: 0,
    });
    expect(() => parseEthLabelsAccountsCsv('')).toThrowError(/missing required column/);
  });
});

describe('parseTrustWalletTokenlist', () => {
  const token = (overrides: Record<string, unknown> = {}) => ({
    address: A1,
    name: 'Token',
    symbol: 'TKN',
    decimals: 18,
    logoURI: `https://assets-cdn.trustwallet.com/blockchains/ethereum/assets/${A1}/logo.png`,
    ...overrides,
  });

  it('parses entries, uses entry chainId when valid and the dataset chainId otherwise', () => {
    const parsed = parseTrustWalletTokenlist(
      {
        name: 'Ethereum',
        logoURI: 'https://assets-cdn.trustwallet.com/ethereum.png',
        tokens: [
          token({ address: A1, chainId: 1 }),
          token({ address: A2 }), // per-chain files sometimes omit chainId
          token({ address: A3, chainId: 0 }), // non-positive → fallback
        ],
      },
      137,
    );

    expect(parsed.skipped).toBe(0);
    expect(parsed.rows).toEqual([
      { chainId: 1, address: A1, logoUri: token().logoURI },
      { chainId: 137, address: A2, logoUri: token().logoURI },
      { chainId: 137, address: A3, logoUri: token().logoURI },
    ]);
  });

  it('lowercases addresses and skips the zero address (zksync tokenlist quirk)', () => {
    const mixed = `0x${'AbCdEf0123456789'.repeat(2)}AbCdEf01`;
    const parsed = parseTrustWalletTokenlist(
      {
        tokens: [
          token({ address: ZERO }),
          token({ address: '0x0000000000000000000000000000000000000000' }),
          token({ address: mixed }),
        ],
      },
      324,
    );
    expect(parsed.skipped).toBe(2);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.address).toBe(mixed.toLowerCase());
    expect(parsed.rows[0]?.chainId).toBe(324);
  });

  it('skips invalid addresses and non-https / malformed logoURI values', () => {
    const parsed = parseTrustWalletTokenlist(
      {
        tokens: [
          token({ address: '0x1234' }),
          token({ address: 42 }),
          token({ address: A1, logoURI: 'http://assets-cdn.trustwallet.com/logo.png' }),
          token({ address: A2, logoURI: 'ipfs://Qmhash' }),
          token({ address: A2, logoURI: '/relative/logo.png' }),
          token({ address: A2, logoURI: 'not a url' }),
          token({ address: A2, logoURI: '' }),
          token({ address: A2, logoURI: undefined }),
          token({ address: A2, logoURI: 7 }),
          token({ address: A2, logoURI: 'https://' }),
          null,
          'string-entry',
          [A3],
          token({ address: A3 }),
        ],
      },
      1,
    );

    expect(parsed.skipped).toBe(13);
    expect(parsed.rows).toEqual([{ chainId: 1, address: A3, logoUri: token().logoURI }]);
  });

  it('dedupes by (chainId, lowercase address), keeping the first valid entry', () => {
    const parsed = parseTrustWalletTokenlist(
      {
        tokens: [
          token({ address: A1, chainId: 1 }),
          token({
            address: `0x${'A'.repeat(40)}`,
            chainId: 1,
            logoURI: 'https://example.com/second.png',
          }),
          token({ address: A1, chainId: 56, logoURI: 'https://example.com/other-chain.png' }),
        ],
      },
      1,
    );
    expect(parsed.skipped).toBe(1);
    expect(parsed.rows).toEqual([
      { chainId: 1, address: A1, logoUri: token().logoURI },
      { chainId: 56, address: A1, logoUri: 'https://example.com/other-chain.png' },
    ]);
  });

  it('accepts an empty tokens array as zero rows', () => {
    expect(parseTrustWalletTokenlist({ tokens: [] }, 1)).toEqual({ rows: [], skipped: 0 });
  });

  it('throws when the JSON is not an object or lacks a tokens array', () => {
    expect(() => parseTrustWalletTokenlist(null, 1)).toThrowError(/must be a JSON object/);
    expect(() => parseTrustWalletTokenlist([], 1)).toThrowError(/must be a JSON object/);
    expect(() => parseTrustWalletTokenlist('json', 1)).toThrowError(/must be a JSON object/);
    expect(() => parseTrustWalletTokenlist({ name: 'x' }, 1)).toThrowError(
      /missing the tokens array/,
    );
    expect(() => parseTrustWalletTokenlist({ tokens: {} }, 1)).toThrowError(
      /missing the tokens array/,
    );
  });

  it('throws for a non-positive dataset chainId when a fallback is needed', () => {
    expect(() => parseTrustWalletTokenlist({ tokens: [] }, 0)).toThrowError(/datasetChainId/);
  });
});

describe('parseFortaPhishingCsv', () => {
  const HEADER = 'address,etherscan_tag,etherscan_labels,is_contract';

  it('parses rows, ignores is_contract, lowercases addresses and keeps empty tags', () => {
    const csv = [
      HEADER,
      `${A1.toUpperCase().replace('0X', '0x')},Fake_Phishing3901,phish-hack,true`,
      `${A2},,phish-hack,false`,
      `${A3},  Fake_Phishing2  ,  scam  ,false`,
    ].join('\n');

    const parsed = parseFortaPhishingCsv(csv, 1);
    expect(parsed.skipped).toBe(0);
    expect(parsed.rows).toEqual([
      { address: A1, chainId: 1, tag: 'Fake_Phishing3901', labels: 'phish-hack' },
      { address: A2, chainId: 1, tag: '', labels: 'phish-hack' },
      { address: A3, chainId: 1, tag: 'Fake_Phishing2', labels: 'scam' },
    ]);
  });

  it('skips malformed rows and dedupes addresses (first wins)', () => {
    const csv = [
      HEADER,
      '0x1234,tag,labels,false',
      `${A1},Duplicate,first,false`,
      `${A1.toUpperCase().replace('0X', '0x')},Duplicate,second,false`,
      `${A2},only,three`,
      `${A2},Cols,here,false,extra`,
      `${A3},kept,labels,false`,
    ].join('\n');
    const parsed = parseFortaPhishingCsv(csv, 1);
    expect(parsed.skipped).toBe(4);
    expect(parsed.rows).toEqual([
      { address: A1, chainId: 1, tag: 'Duplicate', labels: 'first' },
      { address: A3, chainId: 1, tag: 'kept', labels: 'labels' },
    ]);
  });

  it('truncates tag to 128 chars and labels to 64 chars', () => {
    const longTag = 't'.repeat(200);
    const longLabels = 'l'.repeat(100);
    const csv = [HEADER, `${A1},${longTag},${longLabels},false`].join('\n');
    const [row] = parseFortaPhishingCsv(csv, 1).rows;
    expect(row?.tag).toHaveLength(128);
    expect(row?.labels).toHaveLength(64);
  });

  it('uses the chainId argument for every row', () => {
    const csv = [HEADER, `${A1},tag,labels,false`].join('\n');
    expect(parseFortaPhishingCsv(csv, 56).rows[0]?.chainId).toBe(56);
  });

  it('throws on missing columns or a non-positive chainId', () => {
    expect(() =>
      parseFortaPhishingCsv(['address,etherscan_tag', `${A1},tag`].join('\n'), 1),
    ).toThrowError(/missing required column\(s\): etherscan_labels/);
    expect(() => parseFortaPhishingCsv(`${HEADER}\n${A1},tag,labels,false`, 0)).toThrowError(
      /chainId/,
    );
  });
});

describe('sniffImageType', () => {
  it('recognizes PNG by its 8-byte signature', () => {
    const png = concat(bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), ascii('rest'));
    expect(sniffImageType(png)).toEqual({ contentType: 'image/png', ext: 'png' });
  });

  it('recognizes JPEG', () => {
    expect(sniffImageType(bytesOf(0xff, 0xd8, 0xff, 0xe0, 0x00))).toEqual({
      contentType: 'image/jpeg',
      ext: 'jpg',
    });
  });

  it('recognizes GIF87a and GIF89a', () => {
    expect(sniffImageType(ascii('GIF87a...'))).toEqual({ contentType: 'image/gif', ext: 'gif' });
    expect(sniffImageType(ascii('GIF89a...'))).toEqual({ contentType: 'image/gif', ext: 'gif' });
  });

  it('recognizes WebP (RIFF....WEBP)', () => {
    const webp = concat(
      ascii('RIFF'),
      bytesOf(0x24, 0x00, 0x00, 0x00),
      ascii('WEBP'),
      ascii('VP8 '),
    );
    expect(sniffImageType(webp)).toEqual({ contentType: 'image/webp', ext: 'webp' });
  });

  it('rejects SVG, HTML, text, empty and truncated magic prefixes', () => {
    expect(sniffImageType(ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImageType(ascii('<!DOCTYPE html><html></html>'))).toBeNull();
    expect(sniffImageType(ascii('plain text'))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
    expect(sniffImageType(bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a))).toBeNull();
    expect(sniffImageType(bytesOf(0xff, 0xd8))).toBeNull();
    expect(sniffImageType(concat(ascii('RIFF'), bytesOf(0, 0, 0, 0), ascii('AVI ')))).toBeNull();
    expect(sniffImageType(ascii('RIFF....WEB'))).toBeNull();
  });
});

describe('isHttpsUrl', () => {
  it('accepts only parseable https URLs with a host', () => {
    expect(isHttpsUrl('https://assets-cdn.trustwallet.com/logo.png')).toBe(true);
    expect(isHttpsUrl('HTTPS://EXAMPLE.COM/x.png')).toBe(true);
    expect(isHttpsUrl('http://example.com/x.png')).toBe(false);
    expect(isHttpsUrl('https://')).toBe(false);
    expect(isHttpsUrl('')).toBe(false);
    expect(isHttpsUrl('data:image/png;base64,AAAA')).toBe(false);
    expect(isHttpsUrl('not a url')).toBe(false);
  });
});
