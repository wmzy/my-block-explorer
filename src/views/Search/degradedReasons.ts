const REASON_NOUNS: Record<string, string> = {
  'block-lookup-failed': 'block lookup',
  'transaction-lookup-failed': 'transaction lookup',
  'address-lookup-failed': 'address lookup',
  'search-failed': 'the search itself',
};

const humanizeReason = (reason: string): string =>
  REASON_NOUNS[reason] ?? reason.replaceAll('-', ' ');

export function degradedSearchMessage(reasons: string[] | null | undefined): string {
  const parts = (reasons ?? []).map(humanizeReason);
  const cause = parts.length > 0 ? ` (${parts.join(', ')})` : '';
  return `Search failed — a data source errored${cause}. The miss may not be final; try again.`;
}
