import { describe, expect, it } from 'vitest';
import { CsvParseError, parseCsv } from '@/util/csvParse';

describe('parseCsv', () => {
  it('splits a header and plain rows with 1-based record start lines', () => {
    const parsed = parseCsv('address,chainId,label\n0xabc,1,First\n0xdef,1,Second\n');
    expect(parsed.header).toEqual(['address', 'chainId', 'label']);
    expect(parsed.records).toEqual([
      { line: 2, cells: ['0xabc', '1', 'First'] },
      { line: 3, cells: ['0xdef', '1', 'Second'] },
    ]);
  });

  it('returns an empty header and no records for empty input', () => {
    expect(parseCsv('')).toEqual({ header: [], records: [] });
  });

  it('treats a header-only file as header with an empty record list', () => {
    expect(parseCsv('a,b\n')).toEqual({ header: ['a', 'b'], records: [] });
    expect(parseCsv('a,b')).toEqual({ header: ['a', 'b'], records: [] });
  });

  it('parses a final record without a trailing newline', () => {
    const parsed = parseCsv('a,b\n1,2');
    expect(parsed.records).toEqual([{ line: 2, cells: ['1', '2'] }]);
  });

  it('accepts quoted fields containing commas', () => {
    const parsed = parseCsv('label,note\n"Binance, hot wallet",ok\n');
    expect(parsed.records).toEqual([{ line: 2, cells: ['Binance, hot wallet', 'ok'] }]);
  });

  it('unescapes doubled quotes inside quoted fields', () => {
    const parsed = parseCsv('label\n"the ""real"" name"\n""""\n');
    expect(parsed.records).toEqual([
      { line: 2, cells: ['the "real" name'] },
      { line: 3, cells: ['"'] },
    ]);
  });

  it('keeps embedded LF newlines inside quoted fields and advances physical lines', () => {
    const parsed = parseCsv('label,note\n"line one\nline two",after\nnext,row\n');
    expect(parsed.records).toEqual([
      { line: 2, cells: ['line one\nline two', 'after'] },
      { line: 4, cells: ['next', 'row'] },
    ]);
  });

  it('normalizes CRLF and lone CR inside quoted fields to LF and counts each as one line', () => {
    const parsed = parseCsv('label,note\n"a\r\nb\rc",d\r\ne,f\r\n');
    expect(parsed.records).toEqual([
      { line: 2, cells: ['a\nb\nc', 'd'] },
      { line: 5, cells: ['e', 'f'] },
    ]);
  });

  it('handles CRLF record endings', () => {
    const parsed = parseCsv('a,b\r\n1,2\r\n3,4\r\n');
    expect(parsed.header).toEqual(['a', 'b']);
    expect(parsed.records).toEqual([
      { line: 2, cells: ['1', '2'] },
      { line: 3, cells: ['3', '4'] },
    ]);
  });

  it('handles CR-only record endings', () => {
    const parsed = parseCsv('a,b\r1,2\r3,4\r');
    expect(parsed.header).toEqual(['a', 'b']);
    expect(parsed.records).toEqual([
      { line: 2, cells: ['1', '2'] },
      { line: 3, cells: ['3', '4'] },
    ]);
  });

  it('strips a leading UTF-8 BOM from the first header cell', () => {
    const parsed = parseCsv('\uFEFFaddress,label\n0xabc,First\n');
    expect(parsed.header).toEqual(['address', 'label']);
    expect(parsed.records).toEqual([{ line: 2, cells: ['0xabc', 'First'] }]);
  });

  it('skips blank lines but keeps physical line numbers for following records', () => {
    const parsed = parseCsv('a,b\n\n1,2\n\r\n3,4\n');
    // Line 2 is a bare LF blank line, line 4 is a CRLF blank line (one physical line).
    expect(parsed.records).toEqual([
      { line: 3, cells: ['1', '2'] },
      { line: 5, cells: ['3', '4'] },
    ]);
  });

  it('keeps empty cells from leading, trailing and repeated commas', () => {
    const parsed = parseCsv(',a,,b,\n');
    expect(parsed.header).toEqual(['', 'a', '', 'b', '']);
    expect(parseCsv('a,b,c\n,,\n').records).toEqual([{ line: 2, cells: ['', '', ''] }]);
  });

  it('preserves an explicitly quoted empty field and whitespace-only fields', () => {
    const parsed = parseCsv('a,b\n"",  \n');
    expect(parsed.records).toEqual([{ line: 2, cells: ['', '  '] }]);
  });

  it('only treats a quote at field start as an opening quote', () => {
    const parsed = parseCsv('a,b\nx"y,z\n');
    expect(parsed.records).toEqual([{ line: 2, cells: ['x"y', 'z'] }]);
  });

  it('keeps characters after a closing quote appended to the field', () => {
    const parsed = parseCsv('a,b\n"x"tail,y\n');
    expect(parsed.records).toEqual([{ line: 2, cells: ['xtail', 'y'] }]);
  });

  it('throws CsvParseError with the record start line on an unterminated quote', () => {
    let caught: unknown;
    try {
      parseCsv('a,b\n1,2\n"broken,3\n4,5\n');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CsvParseError);
    expect((caught as CsvParseError).name).toBe('CsvParseError');
    expect((caught as CsvParseError).line).toBe(3);
    expect((caught as CsvParseError).message).toBe('Unterminated quoted field (line 3)');
  });

  it('reports the header line when an unterminated quote starts in the first record', () => {
    expect(() => parseCsv('"a,b\n1,2\n')).toThrowError(CsvParseError);
    try {
      parseCsv('"a,b\n1,2\n');
    } catch (error) {
      expect((error as CsvParseError).line).toBe(1);
    }
  });

  it('reports the physical record start line after an embedded-newline record', () => {
    // Record 1 spans lines 2-3; the unterminated record starts on line 4.
    const input = 'a,b\n"x\ny",1\n"open,2\n';
    try {
      parseCsv(input);
      throw new Error('expected CsvParseError');
    } catch (error) {
      expect(error).toBeInstanceOf(CsvParseError);
      expect((error as CsvParseError).line).toBe(4);
    }
  });
});
