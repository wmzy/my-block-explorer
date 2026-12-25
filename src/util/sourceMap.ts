import type { ContractSourceMap } from '@/types/contractSource';
import { isRecord } from '@/util/isRecord';

/** One instruction's slice of the Solidity source map (`s:l:f:j:m`). */
export type SourceMapEntry = {
  start: number;
  length: number;
  fileId: number;
};

export type SourcePosition = {
  line: number;
  column: number;
  snippet: string;
};

export type FrameSourceLocation = SourcePosition & { file: string };

const INTEGER_RE = /^-?\d+$/;

const parseIntegerField = (field: string | undefined, previous: number): number => {
  if (field === undefined || field === '') return previous;
  if (!INTEGER_RE.test(field)) return -1;
  const value = Number(field);
  return Number.isSafeInteger(value) ? value : -1;
};

/**
 * Parse the semicolon-separated Solidity source map into one entry per instruction.
 * Empty fields inherit the preceding value; a malformed field marks that value
 * unmapped instead of throwing.
 */
export function parseSourceMap(raw: string): SourceMapEntry[] {
  if (raw === '') return [];
  const entries: SourceMapEntry[] = [];
  let start = -1;
  let length = -1;
  let fileId = -1;
  for (const item of raw.split(';')) {
    const fields = item.split(':');
    start = parseIntegerField(fields[0], start);
    length = parseIntegerField(fields[1], length);
    fileId = parseIntegerField(fields[2], fileId);
    entries.push({ start, length, fileId });
  }
  return entries;
}

/**
 * Normalize a compiler/Sourcify source-id map into `filename → id`. Accepts both
 * `{ file: { id } }` (Sourcify) and `{ file: id }` (solc output); negative ids are
 * generated sources and dropped.
 */
export function parseCompilerSourceIds(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  const collapsed: Record<string, number> = {};
  for (const [file, entry] of Object.entries(raw)) {
    if (file === '') continue;
    const id =
      typeof entry === 'number'
        ? entry
        : isRecord(entry) && typeof entry.id === 'number'
          ? entry.id
          : NaN;
    if (Number.isSafeInteger(id) && id >= 0) {
      collapsed[file] = id;
    }
  }
  return collapsed;
}

const cleanSourceMap = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

export function buildContractSourceMap(
  runtimeRaw: unknown,
  creationRaw: unknown,
  sourceIds: Record<string, number>,
): ContractSourceMap | undefined {
  const runtime = cleanSourceMap(runtimeRaw);
  const creation = cleanSourceMap(creationRaw);
  if (runtime === undefined && creation === undefined) return undefined;
  if (Object.keys(sourceIds).length === 0) return undefined;
  return {
    ...(runtime !== undefined ? { runtime } : {}),
    ...(creation !== undefined ? { creation } : {}),
    sourceIds,
  };
}

/** Validate a stored/parsed source map object (or JSON string). */
export function parseContractSourceMap(raw: unknown): ContractSourceMap | undefined {
  let candidate: unknown = raw;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return undefined;
    }
  }
  if (!isRecord(candidate)) return undefined;
  return buildContractSourceMap(
    candidate.runtime,
    candidate.creation,
    parseCompilerSourceIds(candidate.sourceIds),
  );
}

/**
 * Resolve a byte range in a Solidity source file to a one-based line/column and the
 * line's text. Offsets are UTF-8 byte offsets, matching solc's source map values.
 */
export function resolveSourcePosition(
  content: string,
  startByte: number,
  lengthBytes: number,
): SourcePosition | null {
  if (
    !Number.isInteger(startByte) ||
    !Number.isInteger(lengthBytes) ||
    startByte < 0 ||
    lengthBytes < 0
  ) {
    return null;
  }
  const bytes = new TextEncoder().encode(content);
  if (startByte > bytes.length) return null;
  let line = 1;
  let lineStart = 0;
  for (let index = 0; index < startByte; index += 1) {
    if (bytes[index] === 0x0a) {
      line += 1;
      lineStart = index + 1;
    }
  }
  let lineEnd = lineStart;
  while (lineEnd < bytes.length && bytes[lineEnd] !== 0x0a) lineEnd += 1;
  const decoder = new TextDecoder();
  const column = decoder.decode(bytes.subarray(lineStart, startByte)).length + 1;
  const lineText = decoder
    .decode(bytes.subarray(lineStart, lineEnd))
    .replace(/\r$/, '')
    .trim();
  return {
    line,
    column,
    snippet: lineText.length > 160 ? `${lineText.slice(0, 157)}…` : lineText,
  };
}

/**
 * Map each disassembled instruction's pc to its source location by instruction
 * ordinal (source maps are indexed by instruction, not by byte offset). Unmapped
 * generated code, unknown source ids and missing source content are skipped.
 */
export function mapInstructionsToSources(
  instructions: readonly { pc: number }[],
  sourceMap: string,
  sourceIds: Record<string, number>,
  sources: Record<string, string>,
): Map<number, FrameSourceLocation> {
  const locations = new Map<number, FrameSourceLocation>();
  const entries = parseSourceMap(sourceMap);
  if (entries.length === 0) return locations;
  const filesById = new Map<number, string>();
  for (const [file, id] of Object.entries(sourceIds)) {
    if (!filesById.has(id)) filesById.set(id, file);
  }
  const count = Math.min(instructions.length, entries.length);
  for (let index = 0; index < count; index += 1) {
    const entry = entries[index];
    if (entry.fileId < 0 || entry.start < 0 || entry.length < 0) continue;
    const file = filesById.get(entry.fileId);
    if (file === undefined) continue;
    const content = sources[file];
    if (typeof content !== 'string') continue;
    const position = resolveSourcePosition(content, entry.start, entry.length);
    if (position === null) continue;
    locations.set(instructions[index].pc, { file, ...position });
  }
  return locations;
}
