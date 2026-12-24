export const routerError = {
  'routerError.notAContract.title': 'This address is not a contract',
  'routerError.notAContract.body':
    'It holds no on-chain code on {chain} — it is an externally owned account (or has none deployed). Open it as a regular address instead.',
  'routerError.notAContract.viewAsAddress': 'View as address →',
} as const;

export type RouterErrorMessages = typeof routerError;
