import type {
  StorageLayout,
  StorageMember,
  StorageStruct,
  StorageType,
  TypesMap,
} from '@/types/storage';
import {
  arrayElementPlacement,
  dynamicArrayDataSlot,
  encodeMappingKey,
  keyTypeFamily,
  mappingValueSlot,
  normalizeSlot,
  parseSlotNumber,
  slotAdd,
} from '@/util/storageSlots';
import { exprAdd, exprKeccakConcat, exprPad, type SlotExpr } from '@/util/storageSlotCode';
import { toHex, type Hex } from 'viem';
import { t } from '@/i18n';

export type Segment =
  | { t: 'm'; label: string }
  | { t: 'k'; key: string }
  | { t: 'i'; index: number }
  | { t: 'a'; from: number; to: number };

export const MAX_COLUMN_SPAN = 64;
export const DEFAULT_COLUMN_SPAN = 8;

const ROOT_LABEL = 'Storage';
const FIXED_ARRAY_LABEL_PATTERN = /\[(\d+)\]$/;

export function clampRange(from: number, to: number, length: number): { from: number; to: number } {
  const len = Number.isFinite(length) ? Math.floor(length) : 0;
  if (len <= 0) return { from: 0, to: 0 };
  const start = Math.max(0, Math.min(Math.floor(from), len - 1));
  const end = Math.min(Math.max(start + 1, Math.min(Math.floor(to), len)), start + MAX_COLUMN_SPAN);
  return { from: start, to: end };
}

export function shortSlot(slot: Hex): string {
  return slot.length <= 14 ? slot : `${slot.slice(0, 8)}…${slot.slice(-4)}`;
}

export type StructRow = {
  label: string;
  slot: Hex;
  expr: SlotExpr | null;
  offset: number;
  type: StorageType | null;
  expand: 'struct' | 'array' | 'mapping' | 'leaf' | 'unknown';
};

export type ColumnNode =
  | { kind: 'struct'; typeLabel: string; rows: StructRow[] }
  | {
    kind: 'array';
    elementType: StorageType | null;
    dataSlot: Hex;
    dataExpr: SlotExpr;
    fixedLength: number | null;
    baseLabel: string;
  }
  | { kind: 'leaf'; type: StorageType; slot: Hex; expr: SlotExpr };

export type ResolvedColumn = {
  segments: Segment[];
  pathLabel: string;
  slot: Hex | null;
  expr: SlotExpr | null;
  node: ColumnNode;
  error?: string;
};

function slotLiteralExpr(slot: string, label: string): SlotExpr {
  return `/* ${label}< */${parseSlotNumber(slot)}n/* >*/`;
}

function expandOf(type: StorageType | null): StructRow['expand'] {
  if (type === null) return 'unknown';
  switch (type.encoding) {
    case 'mapping':
      return 'mapping';
    case 'dynamic_array':
      return 'array';
    case 'bytes':
      return 'leaf';
    case 'inplace':
      if (FIXED_ARRAY_LABEL_PATTERN.test(type.label)) return 'array';
      if (type.label.startsWith('struct ')) {
        return 'members' in type && Array.isArray(type.members) && type.members.length > 0
          ? 'struct'
          : 'unknown';
      }
      return 'leaf';
  }
}

function structRows(
  members: StorageMember[],
  types: TypesMap | null,
  baseSlot: Hex | null,
  baseExpr: SlotExpr | null,
): StructRow[] {
  return members.map(member => {
    const type = types?.[member.type] ?? null;
    return {
      label: member.label,
      slot:
        baseSlot === null
          ? normalizeSlot(member.slot)
          : slotAdd(baseSlot, parseSlotNumber(member.slot)),
      expr:
        baseExpr === null
          ? slotLiteralExpr(member.slot, member.label)
          : exprAdd(baseExpr, parseSlotNumber(member.slot), member.label),
      offset: member.offset,
      type,
      expand: expandOf(type),
    };
  });
}

function fixedArrayLength(label: string): number | null {
  const match = FIXED_ARRAY_LABEL_PATTERN.exec(label);
  return match === null ? null : Number(match[1]);
}

function isStructType(type: StorageType): type is StorageStruct {
  return (
    type.encoding === 'inplace' &&
    !FIXED_ARRAY_LABEL_PATTERN.test(type.label) &&
    type.label.startsWith('struct ') &&
    'members' in type &&
    Array.isArray(type.members) &&
    type.members.length > 0
  );
}

function isFixedArrayType(type: StorageType): boolean {
  return type.encoding === 'inplace' && FIXED_ARRAY_LABEL_PATTERN.test(type.label);
}

function arrayNode(
  type: StorageType,
  slot: Hex,
  expr: SlotExpr,
  types: TypesMap | null,
): ColumnNode {
  const dynamic = type.encoding === 'dynamic_array';
  const base = dynamic ? type.base : (type as { base: string }).base;
  const elementType = types?.[base] ?? null;
  return {
    kind: 'array',
    elementType,
    dataSlot: dynamic ? dynamicArrayDataSlot(slot) : slot,
    dataExpr: dynamic ? `keccak256(${exprPad(expr)})` : expr,
    fixedLength: dynamic ? null : fixedArrayLength(type.label),
    baseLabel: elementType?.label ?? base,
  };
}

function valueNodeFor(
  type: StorageType,
  slot: Hex,
  expr: SlotExpr,
  types: TypesMap | null,
): ColumnNode {
  if (isStructType(type)) {
    return {
      kind: 'struct',
      typeLabel: type.label,
      rows: structRows(type.members, types, slot, expr),
    };
  }
  if (isFixedArrayType(type) || type.encoding === 'dynamic_array') {
    return arrayNode(type, slot, expr, types);
  }
  if (type.encoding === 'mapping') {
    return {
      kind: 'struct',
      typeLabel: type.label,
      rows: [{ label: type.label, slot, expr, offset: 0, type, expand: 'mapping' }],
    };
  }
  return { kind: 'leaf', type, slot, expr };
}

function keyExprFor(key: string, keyTypeLabel: string): SlotExpr {
  const trimmed = key.trim();
  switch (keyTypeFamily(keyTypeLabel)) {
    case 'uint':
      return `pad(toHex(BigInt(/* key< */'${trimmed}'/* >*/)), { size: 32 })`;
    case 'int':
      return `pad(toHex(BigInt.asUintN(256n, BigInt(/* key< */'${trimmed}'/* >*/))), { size: 32 })`;
    case 'bool':
      return `pad(toHex(/* key< */${trimmed.toLowerCase() === 'true'}/* >*/), { size: 32 })`;
    case 'address':
      return `pad(/* key< */'${trimmed.toLowerCase()}'/* >*/ as \`0x\${string}\`, { size: 32 })`;
    case 'string':
      return `keccak256(toHex(/* key< */'${escapeJsString(key)}'/* >*/))`;
    case 'bytes': {
      const normalized = trimmed.toLowerCase();
      if (keyTypeLabel.trim() === 'bytes') {
        return `keccak256(/* key< */'${normalized}'/* >*/ as \`0x\${string}\`)`;
      }
      return `pad(/* key< */'${normalized}'/* >*/ as \`0x\${string}\`, { size: 32, dir: 'right' })`;
    }
    default:
      throw new Error(`unsupported key type for expression: ${keyTypeLabel}`);
  }
}

function escapeJsString(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll('\'', '\\\'')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r');
}

function appendPathLabel(base: string, seg: Segment): string {
  switch (seg.t) {
    case 'm':
      return `${base}.${seg.label}`;
    case 'k':
      return `${base}[${seg.key}]`;
    case 'i':
      return `${base}[${seg.index}]`;
    case 'a':
      return base;
  }
}

function errorColumn(prev: ResolvedColumn, seg: Segment, message: string): ResolvedColumn {
  return {
    segments: [...prev.segments, seg],
    pathLabel: appendPathLabel(prev.pathLabel, seg),
    slot: null,
    expr: null,
    node: { kind: 'struct', typeLabel: '', rows: [] },
    error: message,
  };
}

function resolveSegment(prev: ResolvedColumn, seg: Segment, layout: StorageLayout): ResolvedColumn {
  if (seg.t === 'm') {
    if (prev.node.kind !== 'struct') {
      return errorColumn(prev, seg, t('contractStorage.error.memberRequiresStruct'));
    }
    const row = prev.node.rows.find(candidate => candidate.label === seg.label);
    if (row === undefined) {
      return errorColumn(prev, seg, t('contractStorage.error.unknownMember', { label: seg.label }));
    }
    if (row.type === null) {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.unknownTypeForMember', { label: seg.label }),
      );
    }
    if (row.expr === null) {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.noSlotExpression', { label: seg.label }),
      );
    }
    if (row.expand === 'mapping') {
      return {
        segments: [...prev.segments, seg],
        pathLabel: appendPathLabel(prev.pathLabel, seg),
        slot: row.slot,
        expr: row.expr,
        node: { kind: 'struct', typeLabel: row.type.label, rows: [row] },
      };
    }
    if (row.expand === 'leaf' || row.expand === 'unknown') {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.cannotDrillInto', {
          label: seg.label,
          type: row.type.label,
        }),
      );
    }
    const node = valueNodeFor(row.type, row.slot, row.expr, layout.types);
    const isArray = node.kind === 'array';
    return {
      segments: [...prev.segments, seg],
      pathLabel: appendPathLabel(prev.pathLabel, seg),
      slot: isArray ? node.dataSlot : row.slot,
      expr: isArray ? node.dataExpr : row.expr,
      node,
    };
  }

  if (seg.t === 'k') {
    if (prev.node.kind !== 'struct') {
      return errorColumn(prev, seg, t('contractStorage.error.keyNotApplicable'));
    }
    const mappingRows = prev.node.rows.filter(candidate => candidate.expand === 'mapping');
    if (mappingRows.length === 0) {
      return errorColumn(prev, seg, t('contractStorage.error.noMappingForKey'));
    }
    if (mappingRows.length > 1) {
      return errorColumn(prev, seg, t('contractStorage.error.keySeveralMappings'));
    }
    const row = mappingRows[0];
    if (row.type?.encoding !== 'mapping') {
      return errorColumn(prev, seg, t('contractStorage.error.noOpenableMapping'));
    }
    const keyTypeLabel = layout.types?.[row.type.key]?.label ?? row.type.key;
    const encoded = encodeMappingKey(seg.key, keyTypeLabel);
    if ('error' in encoded) {
      return errorColumn(prev, seg, encoded.error);
    }
    const valueType = layout.types?.[row.type.value] ?? null;
    if (valueType === null) {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.unknownMappingValueType', { label: row.type.label }),
      );
    }
    if (row.expr === null) {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.noMappingSlotExpression', { label: row.type.label }),
      );
    }
    const valueSlot = mappingValueSlot(encoded.encoded, row.slot);
    const valueExpr = exprKeccakConcat(keyExprFor(seg.key, keyTypeLabel), exprPad(row.expr));
    const node = valueNodeFor(valueType, valueSlot, valueExpr, layout.types);
    const isArray = node.kind === 'array';
    return {
      segments: [...prev.segments, seg],
      pathLabel: appendPathLabel(prev.pathLabel, seg),
      slot: isArray ? node.dataSlot : valueSlot,
      expr: isArray ? node.dataExpr : valueExpr,
      node,
    };
  }

  if (seg.t === 'i') {
    if (prev.node.kind !== 'array') {
      return errorColumn(prev, seg, t('contractStorage.error.indexRequiresArray'));
    }
    if (!Number.isInteger(seg.index) || seg.index < 0) {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.invalidArrayIndex', { index: String(seg.index) }),
      );
    }
    const elementType = prev.node.elementType;
    if (elementType === null) {
      return errorColumn(prev, seg, t('contractStorage.error.unknownElementType'));
    }
    const elementBytes = Number(elementType.numberOfBytes);
    if (!Number.isInteger(elementBytes) || elementBytes < 1) {
      return errorColumn(
        prev,
        seg,
        t('contractStorage.error.invalidElementByteSize', { bytes: elementType.numberOfBytes }),
      );
    }
    const { slotDelta } = arrayElementPlacement(seg.index, elementBytes);
    const slot = slotAdd(prev.node.dataSlot, BigInt(slotDelta));
    const expr = exprAdd(prev.node.dataExpr, slotDelta, `index ${seg.index}`);
    const node = valueNodeFor(elementType, slot, expr, layout.types);
    const isArray = node.kind === 'array';
    return {
      segments: [...prev.segments, seg],
      pathLabel: appendPathLabel(prev.pathLabel, seg),
      slot: isArray ? node.dataSlot : slot,
      expr: isArray ? node.dataExpr : expr,
      node,
    };
  }

  if (prev.node.kind !== 'array') {
    return errorColumn(prev, seg, t('contractStorage.error.rangeRequiresArray'));
  }
  if (seg.from < 0 || seg.to <= seg.from || seg.to - seg.from > MAX_COLUMN_SPAN) {
    return errorColumn(
      prev,
      seg,
      t('contractStorage.error.invalidRange', { from: seg.from, to: seg.to }),
    );
  }
  return {
    segments: [...prev.segments, seg],
    pathLabel: prev.pathLabel,
    slot: prev.slot,
    expr: prev.expr,
    node: { ...prev.node },
  };
}

export function resolveColumns(layout: StorageLayout, segments: Segment[]): ResolvedColumn[] {
  const columns: ResolvedColumn[] = [
    {
      segments: [],
      pathLabel: ROOT_LABEL,
      slot: toHex(0n, { size: 32 }),
      expr: '0n',
      node: {
        kind: 'struct',
        typeLabel: ROOT_LABEL,
        rows: structRows(layout.storage, layout.types, null, null),
      },
    },
  ];
  for (const seg of segments) {
    const prev = columns[columns.length - 1];
    if (prev === undefined || prev.error !== undefined) break;
    columns.push(resolveSegment(prev, seg, layout));
  }
  return columns;
}

export function encodeStoragePath(segments: Segment[]): string | undefined {
  if (segments.length === 0) return undefined;
  return segments
    .map(seg => {
      switch (seg.t) {
        case 'm':
          return `m.${seg.label}`;
        case 'k':
          return `k.${encodeURIComponent(seg.key)}`;
        case 'i':
          return `i.${seg.index}`;
        case 'a':
          return `a.${seg.from}-${seg.to}`;
      }
    })
    .join('/');
}

export function decodeStoragePath(raw: string | undefined): Segment[] | null {
  if (raw === undefined) return [];
  const segments: Segment[] = [];
  for (const part of raw.split('/')) {
    const dot = part.indexOf('.');
    if (dot < 1) return null;
    const kind = part.slice(0, dot);
    const rest = part.slice(dot + 1);
    if (kind === 'm') {
      if (rest === '') return null;
      segments.push({ t: 'm', label: rest });
    } else if (kind === 'k') {
      if (rest === '') return null;
      try {
        segments.push({ t: 'k', key: decodeURIComponent(rest) });
      } catch {
        return null;
      }
    } else if (kind === 'i') {
      if (!/^\d+$/.test(rest)) return null;
      segments.push({ t: 'i', index: Number(rest) });
    } else if (kind === 'a') {
      const match = /^(\d+)-(\d+)$/.exec(rest);
      if (match === null) return null;
      const from = Number(match[1]);
      const to = Number(match[2]);
      if (to <= from || to - from > MAX_COLUMN_SPAN) return null;
      segments.push({ t: 'a', from, to });
    } else {
      return null;
    }
  }
  return segments;
}

function labelByteSize(label: string): number {
  const t = label.trim();
  if (t === 'address' || t.startsWith('contract ')) return 20;
  if (t === 'bool' || t.startsWith('enum ')) return 1;
  const width = /^(?:u?int)(\d+)$/.exec(t);
  if (width !== null) return Math.max(1, Math.ceil(Number(width[1]) / 8));
  const bytesN = /^bytes(\d+)$/.exec(t);
  if (bytesN !== null) return Number(bytesN[1]);
  return 32;
}

function splitTopLevelArrow(s: string): [string, string] | null {
  let depth = 0;
  for (let i = 0; i < s.length - 1; i++) {
    const c = s[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0 && c === '=' && s[i + 1] === '>') {
      const left = s.slice(0, i).trim();
      const right = s.slice(i + 2).trim();
      if (left === '' || right === '') return null;
      return [left, right];
    }
  }
  return null;
}

const MAPPING_LABEL_PATTERN = /^mapping\((.+)\)$/;
const DYNAMIC_ARRAY_LABEL_PATTERN = /^(.+)\[\]$/;
const FIXED_ARRAY_LABEL_WITH_BASE_PATTERN = /^(.+)\[(\d+)\]$/;

function entryFromLabel(
  label: string,
  keyFor: (label: string) => string,
): (Partial<StorageType> & { encoding: StorageType['encoding'] }) | null {
  const t = label.trim();
  if (t === 'string' || t === 'bytes') {
    return { encoding: 'bytes', label: t, numberOfBytes: '32' };
  }
  const mapping = MAPPING_LABEL_PATTERN.exec(t);
  if (mapping !== null) {
    const split = splitTopLevelArrow(mapping[1]);
    if (split === null) return null;
    return {
      encoding: 'mapping',
      label: t,
      numberOfBytes: '32',
      key: keyFor(split[0]),
      value: keyFor(split[1]),
    };
  }
  const dynamic = DYNAMIC_ARRAY_LABEL_PATTERN.exec(t);
  if (dynamic !== null && !dynamic[1].includes('[')) {
    return {
      encoding: 'dynamic_array',
      label: t,
      numberOfBytes: '32',
      base: keyFor(dynamic[1]),
    } as Partial<StorageType> & { encoding: StorageType['encoding'] };
  }
  const fixed = FIXED_ARRAY_LABEL_WITH_BASE_PATTERN.exec(t);
  if (fixed !== null && !fixed[1].endsWith(']')) {
    return {
      encoding: 'inplace',
      label: t,
      numberOfBytes: String(Number(fixed[2]) * labelByteSize(fixed[1])),
      base: keyFor(fixed[1]),
    } as Partial<StorageType> & { encoding: StorageType['encoding'] };
  }
  return null;
}

export function augmentLayoutTypes(layout: StorageLayout): StorageLayout {
  if (layout.types === null) return layout;
  const types: TypesMap = { ...layout.types };
  const keyFor = (label: string): string => {
    const existing = Object.keys(types).find(k => types[k].label === label);
    if (existing !== undefined) return existing;
    const synthesized = entryFromLabel(label, keyFor);
    types[label] = (synthesized ?? {
      encoding: 'inplace',
      label,
      numberOfBytes: String(labelByteSize(label)),
    }) as StorageType;
    return label;
  };
  for (const [key, entry] of Object.entries(layout.types)) {
    if (entry.encoding !== 'inplace') continue;
    const canonical = entryFromLabel(entry.label, keyFor);
    if (canonical !== null) types[key] = canonical as StorageType;
  }
  const ensureMemberType = (typeKey: string): void => {
    if (!(typeKey in types)) keyFor(typeKey);
  };
  for (const m of layout.storage) ensureMemberType(m.type);
  for (const entry of Object.values(types)) {
    if (entry.encoding === 'inplace' && 'members' in entry && Array.isArray(entry.members)) {
      for (const m of entry.members) ensureMemberType(m.type);
    }
  }
  return { storage: layout.storage, types };
}
