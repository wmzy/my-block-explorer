// A small RFC 4180 CSV parser (quoted fields, doubled quotes, embedded commas and
// newlines, CRLF/LF/CR line endings, optional UTF-8 BOM, blank lines skipped). Used by
// the metadata pack parsers and the labels CSV import. No dependencies — browser-safe.

export type CsvRecord = {
  /** 1-based physical line on which this record starts. */
  line: number;
  cells: string[];
};

export type ParsedCsv = {
  header: string[];
  records: CsvRecord[];
};

export class CsvParseError extends Error {
  readonly line: number;

  constructor(message: string, line: number) {
    super(`${message} (line ${line})`);
    this.name = 'CsvParseError';
    this.line = line;
  }
}

export function parseCsv(input: string): ParsedCsv {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: CsvRecord[] = [];

  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldWasQuoted = false;
  let atFieldStart = true;
  let line = 1;
  let recordStartLine = 1;
  let recordHasContent = false;

  const endRecord = (): void => {
    if (!recordHasContent && cells.length === 0 && field === '' && !fieldWasQuoted) {
      // Blank physical line — skip it.
      cells = [];
      return;
    }
    cells.push(field);
    records.push({ line: recordStartLine, cells });
    cells = [];
    field = '';
    fieldWasQuoted = false;
    atFieldStart = true;
    recordHasContent = false;
  };

  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];

    if (inQuotes) {
      if (ch === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
        continue;
      }
      if (ch === '\r') {
        // Normalize CRLF and lone CR inside quoted fields to LF.
        if (text[index + 1] === '\n') index += 1;
        field += '\n';
        line += 1;
        continue;
      }
      if (ch === '\n') line += 1;
      field += ch;
      continue;
    }

    if (ch === '"' && atFieldStart && !fieldWasQuoted) {
      inQuotes = true;
      fieldWasQuoted = true;
      atFieldStart = false;
      recordHasContent = true;
      continue;
    }

    if (ch === ',') {
      cells.push(field);
      field = '';
      atFieldStart = true;
      fieldWasQuoted = false;
      recordHasContent = true;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[index + 1] === '\n') index += 1;
      endRecord();
      line += 1;
      recordStartLine = line;
      continue;
    }

    field += ch;
    atFieldStart = false;
    recordHasContent = true;
  }

  if (inQuotes) {
    throw new CsvParseError('Unterminated quoted field', recordStartLine);
  }

  // Flush the final record when the file does not end with a newline.
  if (recordHasContent || cells.length > 0 || field !== '' || fieldWasQuoted) {
    endRecord();
  }

  if (records.length === 0) return { header: [], records: [] };
  const [headerRecord, ...dataRecords] = records;
  return { header: headerRecord.cells, records: dataRecords };
}
