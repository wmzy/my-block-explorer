// Shared admin-console domain: the error notice used by the SQL console and Ops
// dashboard (rate-limit copy and the retry countdown sentence).
// English stays byte-identical to the pre-i18n rendering.

export const adminConsole = {
  'adminConsole.rateLimited': 'Rate limited — {rateCopy} {retry}',
  'adminConsole.retryIn': 'Retry in {seconds}s.',
} as const;

export type AdminConsoleMessages = typeof adminConsole;
