// Contract storage domain: the Storage tab and the storage layout explorer.
// English stays byte-identical to the pre-i18n rendering.

export const contractStorage = {
  'contractStorage.title': 'Storage Layout',
  'contractStorage.loading': 'Loading storage layout...',
  'contractStorage.unavailable': 'Storage layout not available for this contract.',
  'contractStorage.inferredNote': 'Inferred from bytecode (unverified contract)',
  'contractStorage.emptyLayout': 'No storage members reported by this layout source',
  'contractStorage.proxyFootnote': 'Values read from {address} (proxy) — layout from {layoutAddress}',
  'contractStorage.valuesToggleTitle': 'Toggle live slot-value reads',
  'contractStorage.valuesOn': 'Values: on',
  'contractStorage.valuesOff': 'Values: off',
  'contractStorage.loadingSlots': 'Loading {count} slots…',
  'contractStorage.refreshAllTitle': 'Re-read every slot this explorer has touched',
  'contractStorage.refresh': '⟳ Refresh',

  'contractStorage.column.slotLabel': 'slot: {slot}',
  'contractStorage.column.slotDecimalLabel': 'slot {slot}',
  'contractStorage.column.viemTitle':
    'Copy a runnable viem snippet reading this column\'s base slot',
  'contractStorage.column.castTitle':
    'Copy the foundry-cast command reading this column\'s base slot',
  'contractStorage.column.refreshAria': 'Refresh {label} values',
  'contractStorage.column.refreshTitle': 'Re-read this column\'s displayed slots',
  'contractStorage.column.closeAria': 'Close {label} column',
  'contractStorage.column.closeTitle': 'Close this column and everything to its right',
  'contractStorage.column.lengthUnknown': 'length unknown',
  'contractStorage.column.length': 'length: {length}',
  'contractStorage.column.lengthHuge': 'length: {length} (huge — first {count} addressable)',
  'contractStorage.column.lengthReadFailed': 'length read failed',
  'contractStorage.column.lengthLoading': 'length: …',
  'contractStorage.column.unknownElementType': 'unknown element type',
  'contractStorage.column.emptyArray': 'Empty array',
  'contractStorage.column.prev': '◂ Prev',
  'contractStorage.column.next': 'Next ▸',
  'contractStorage.column.rangeStartAria': 'Range start index',
  'contractStorage.column.rangeEndAria': 'Range end index (exclusive)',

  'contractStorage.leaf.error': 'error',
  'contractStorage.leaf.emptyWordTitle': 'empty storage word',
  'contractStorage.leaf.readFailed': 'data read failed — use Refresh',
  'contractStorage.leaf.firstBytes': '(first {window} of {total} bytes)',
  'contractStorage.leaf.showLess': 'Show less',
  'contractStorage.leaf.showAll': 'Show all',

  'contractStorage.member.viemTitle':
    'Copy a runnable viem snippet reading {label} (slot {slot})',
  'contractStorage.member.unknownType': 'unknown type',
  'contractStorage.member.open': 'Open ▸',
  'contractStorage.member.unknownValueType': 'unknown value type',
  'contractStorage.mapping.keyPlaceholder': '{keyLabel} key',
  'contractStorage.mapping.keyAria': 'Mapping key for {label}',
  'contractStorage.mapping.error.empty': 'Empty key',
  'contractStorage.mapping.error.notNumber': 'Not a number',
  'contractStorage.mapping.error.negativeUnsigned': 'Negative value not allowed for unsigned key',
  'contractStorage.mapping.error.expectedBool': 'Expected true/false',
  'contractStorage.mapping.error.invalidAddress': 'Invalid address',
  'contractStorage.mapping.error.invalidHex': 'Invalid hex',
  'contractStorage.mapping.error.expectedBytes': 'Expected {count} bytes',
  'contractStorage.mapping.error.unsupportedType': 'Unsupported key type: {type}',

  'contractStorage.error.memberRequiresStruct': 'Member segment requires a struct column',
  'contractStorage.error.unknownMember': 'Unknown member: {label}',
  'contractStorage.error.unknownTypeForMember':
    'Unknown type for {label} — the layout carries no type information',
  'contractStorage.error.noSlotExpression': 'No slot expression for {label}',
  'contractStorage.error.cannotDrillInto':
    'Cannot drill into {label}: {type} is a value, not a container',
  'contractStorage.error.keyNotApplicable': 'This key does not apply to this column',
  'contractStorage.error.noMappingForKey': 'No mapping in this column to unlock with a key',
  'contractStorage.error.keySeveralMappings':
    'This key could unlock several mappings here — open one mapping row first',
  'contractStorage.error.noOpenableMapping': 'This column holds no openable mapping',
  'contractStorage.error.unknownMappingValueType': 'Unknown value type for mapping {label}',
  'contractStorage.error.noMappingSlotExpression': 'No slot expression for mapping {label}',
  'contractStorage.error.indexRequiresArray': 'Index segment requires an array column',
  'contractStorage.error.invalidArrayIndex': 'Invalid array index: {index}',
  'contractStorage.error.unknownElementType':
    'Unknown element type — the layout carries no type information',
  'contractStorage.error.invalidElementByteSize': 'Invalid element byte size: {bytes}',
  'contractStorage.error.rangeRequiresArray': 'Range segment requires an array column',
  'contractStorage.error.invalidRange': 'Invalid range {from}-{to}',
} as const;

export type ContractStorageMessages = typeof contractStorage;
