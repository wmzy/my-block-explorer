export const escapeCsvField = (field: string): string => {
  if (/[",\r\n]/.test(field)) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
};

export const csvTimestamp = (value: string | number | Date | null | undefined): string => {
  if (value === null || value === undefined || value === '') return '';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
};

export const csvAttachmentHeaders = (
  prefix: string,
  chainId: number,
  address: string,
): Record<string, string> => ({
  'Content-Type': 'text/csv; charset=utf-8',
  'Content-Disposition': `attachment; filename="${prefix}-${chainId}-${address}-${new Date()
    .toISOString()
    .replace(/[:.]/g, '-')}.csv"`,
  'Cache-Control': 'no-store',
});
