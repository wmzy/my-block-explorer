import { describe, expect, it } from 'vitest';

import {
  buildContractSourceMap,
  mapInstructionsToSources,
  parseCompilerSourceIds,
  parseContractSourceMap,
  parseSourceMap,
  resolveSourcePosition,
} from '@/util/sourceMap';

describe('parseSourceMap', () => {
  it('inherits empty fields from the preceding entry and keeps explicit negative ids', () => {
    expect(parseSourceMap('0:5:0:-;5:3;:4;;10:2:1')).toEqual([
      { start: 0, length: 5, fileId: 0 },
      { start: 5, length: 3, fileId: 0 },
      { start: 5, length: 4, fileId: 0 },
      { start: 5, length: 4, fileId: 0 },
      { start: 10, length: 2, fileId: 1 },
    ]);
    expect(parseSourceMap('10:2:-1;;')).toEqual([
      { start: 10, length: 2, fileId: -1 },
      { start: 10, length: 2, fileId: -1 },
      { start: 10, length: 2, fileId: -1 },
    ]);
  });

  it('returns no entries for an empty map and treats malformed fields as unmapped', () => {
    expect(parseSourceMap('')).toEqual([]);
    expect(parseSourceMap('1:x:0;2:3')).toEqual([
      { start: 1, length: -1, fileId: 0 },
      { start: 2, length: 3, fileId: 0 },
    ]);
  });
});

describe('source-id and stored-map parsing', () => {
  it('normalizes both Sourcify object ids and plain solc ids, dropping negative ids', () => {
    expect(
      parseCompilerSourceIds({
        'src/A.sol': { id: 0 },
        'src/B.sol': 1,
        'generated.sol': { id: -1 },
        'bad.sol': { id: '2' },
        '': { id: 3 },
      }),
    ).toEqual({ 'src/A.sol': 0, 'src/B.sol': 1 });
    expect(parseCompilerSourceIds(null)).toEqual({});
  });

  it('builds and validates ContractSourceMap objects', () => {
    const map = {
      runtime: '0:5:0:-:0',
      creation: '0:9:0:-:0',
      sourceIds: { 'A.sol': 0 },
    };
    expect(buildContractSourceMap('0:5:0:-:0', '0:9:0:-:0', { 'A.sol': 0 })).toEqual(map);
    expect(buildContractSourceMap('', '  ', { 'A.sol': 0 })).toBeUndefined();
    expect(buildContractSourceMap('0:5:0', undefined, {})).toBeUndefined();
    expect(parseContractSourceMap(map)).toEqual(map);
    expect(parseContractSourceMap(JSON.stringify(map))).toEqual(map);
    expect(parseContractSourceMap('{bad json')).toBeUndefined();
    expect(parseContractSourceMap({ runtime: '0:1:0', sourceIds: {} })).toBeUndefined();
  });
});

describe('resolveSourcePosition', () => {
  const source = 'contract C {\n  uint256 public value;\n  // 中文\n}\n';

  it('reports one-based line/column and the trimmed line text using UTF-8 byte offsets', () => {
    const declaration = source.indexOf('uint256');
    expect(resolveSourcePosition(source, declaration, 7)).toEqual({
      line: 2,
      column: 3,
      snippet: 'uint256 public value;',
    });
    const comment = Buffer.byteLength(source.slice(0, source.indexOf('中文')), 'utf8');
    expect(resolveSourcePosition(source, comment, 6)).toEqual({
      line: 3,
      column: 6,
      snippet: '// 中文',
    });
  });

  it('trims CRLF line ends and rejects invalid ranges', () => {
    expect(resolveSourcePosition('alpha\r\nbeta\r\n', 7, 4)).toEqual({
      line: 2,
      column: 1,
      snippet: 'beta',
    });
    expect(resolveSourcePosition('abc', -1, 1)).toBeNull();
    expect(resolveSourcePosition('abc', 0, -1)).toBeNull();
    expect(resolveSourcePosition('abc', 99, 1)).toBeNull();
  });
});

describe('mapInstructionsToSources', () => {
  const content = 'contract C {\n  uint256 public value;\n}\n';
  const secondLine = content.indexOf('uint256');
  const closing = content.indexOf('}');

  it('maps by instruction ordinal, skipping generated ids, missing ids and trailing instructions', () => {
    const instructions = [{ pc: 0 }, { pc: 2 }, { pc: 4 }, { pc: 6 }, { pc: 8 }];
    const sourceMap = [
      '0:12:0:-:0',
      '-1:-1:-1',
      `${secondLine}:7:0`,
      `${content.indexOf('}')}:1:9`,
    ].join(';');

    const mapped = mapInstructionsToSources(instructions, sourceMap, { 'src/C.sol': 0 }, {
      'src/C.sol': content,
    });

    expect(Array.from(mapped.keys())).toEqual([0, 4]);
    expect(mapped.get(0)).toEqual({
      file: 'src/C.sol',
      line: 1,
      column: 1,
      snippet: 'contract C {',
    });
    expect(mapped.get(4)).toEqual({
      file: 'src/C.sol',
      line: 2,
      column: 3,
      snippet: 'uint256 public value;',
    });
    expect(closing).toBeGreaterThan(secondLine);
  });

  it('skips source ids without source text and returns empty for an empty map', () => {
    const instructions = [{ pc: 0 }];
    expect(
      mapInstructionsToSources(instructions, '0:1:0', { 'src/C.sol': 0 }, {}).size,
    ).toBe(0);
    expect(
      mapInstructionsToSources(instructions, '', { 'src/C.sol': 0 }, { 'src/C.sol': content })
        .size,
    ).toBe(0);
  });
});
