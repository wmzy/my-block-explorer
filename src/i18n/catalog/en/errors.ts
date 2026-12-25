// Error-code guidance strings the frontend owns (backend error codes themselves are
// never localized). `errors.adminTokenRequired` mirrors util/adminGate's pinned copy.

export const errors = {
  'errors.adminTokenRequired':
    'Requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.',
  'errors.adminTokenShortGuidance': 'Set it via ⚙️ RPC → Admin token (stored in this browser)',
  'errors.unknownErrorOccurred': 'Unknown error occurred',
  'errors.apiError': 'API error ({status}): {message}',
  'errors.networkError': 'Network error: {message}',
  'errors.contractFunctionReverted': 'ContractFunctionReverted: {name}({args})',
  'errors.unknownWalletError': 'Unknown wallet error',
  'errors.walletUnexpectedHash':
    'wallet returned an unexpected transaction hash: {value}',
  'errors.panic.generic': 'generic panic (reserved)',
  'errors.panic.assertFailed': 'assert failed',
  'errors.panic.overflow': 'arithmetic overflow/underflow',
  'errors.panic.divideByZero': 'division by zero',
  'errors.panic.invalidEnum': 'invalid enum value',
  'errors.panic.corruptStorage': 'corrupt storage byte array',
  'errors.panic.popEmpty': 'pop on empty array',
  'errors.panic.indexOutOfRange': 'array index out of range',
  'errors.panic.memoryOverflow': 'memory allocation overflow',
  'errors.panic.uninitializedPointer': 'uninitialized function pointer called',
  'errors.panic.unknown': 'unknown panic code',
} as const;

export type ErrorsMessages = typeof errors;
