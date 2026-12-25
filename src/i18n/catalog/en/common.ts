// Shared generic labels used across the state layer. English stays byte-identical
// to the pre-i18n rendering so existing assertions keep pinning the same copy.

export const common = {
  'common.loading': 'Loading...',
  'common.retry': 'Retry',
  'common.noData': 'No data found',
  'common.copy': 'Copy',
  'common.copied': 'Copied ✓',
  'common.copyFailed': 'Copy failed',
  'common.somethingWentWrong': 'Something went wrong',
  'common.unexpectedError': 'An unexpected error occurred.',
  'common.unknownError': 'Unknown error',
  'common.tryAgain': 'Try again',
  'common.backToChain': 'Back to {chain}',
  'common.chainPageInfo': '{chain} • Chain ID: {id}',
} as const;

export type CommonMessages = typeof common;
