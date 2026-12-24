// English source strings for the top navigation links. Keep these byte-identical
// to what the views rendered before extraction — existing tests pin this copy.

export const nav = {
  'nav.blocks': 'Blocks',
  'nav.transactions': 'Transactions',
  'nav.pending': 'Pending',
  'nav.broadcast': 'Broadcast',
  'nav.dev': 'Dev',
  'nav.contracts': 'Contracts',
  'nav.tokens': 'Tokens',
  'nav.charts': 'Charts',
  'nav.tools': 'Tools',
  'nav.help': 'Help',
  'nav.sql': 'SQL',
  'nav.sqlAria': 'SQL console (admin)',
  'nav.ops': 'Ops',
  'nav.opsAria': 'Ops overview (admin)',
} as const;

export type NavMessages = typeof nav;
