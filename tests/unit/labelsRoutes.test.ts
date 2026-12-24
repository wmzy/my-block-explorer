import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import { resetRateLimiterState } from '@/middleware/rate-limit';

type FakeLabelRow = {
  label: string | null;
  note: string | null;
  source: string | null;
  updatedAt?: Date | string | null;
};

const dbState = vi.hoisted(() => ({
  row: null as FakeLabelRow | null,
  listRows: [] as Array<Record<string, unknown>>,
  inserts: [] as Array<{ values: Record<string, unknown>; set: Record<string, unknown> }>,
  batchInserts: [] as Array<{ rows: Array<Record<string, unknown>>; set: Record<string, unknown> }>,
  deleted: false,
  transactions: 0,
  failInsert: false,
  selectError: false,
}));

vi.mock('@/database/drizzle', async () => {
  const { addressLabels } = await import('@/database/schema');
  const S = dbState;

  const dbMock: Record<string, unknown> = {
    select: () => {
      let sawWhere = false;
      const b: Record<string, unknown> = {
        from: (t: unknown) => {
          if (t !== addressLabels) throw new Error('unexpected select table');
          return b;
        },
        where: () => {
          sawWhere = true;
          return b;
        },
        orderBy: () => b,
        then: (res: unknown, rej: unknown) => {
          if (S.selectError) {
            return Promise.reject(new Error('db down')).then(res as never, rej as never);
          }
          return Promise.resolve(sawWhere ? (S.row === null ? [] : [S.row]) : S.listRows).then(
            res as never,
            rej as never,
          );
        },
      };
      return b;
    },
    insert: (t: unknown) => {
      if (t !== addressLabels) throw new Error('unexpected insert table');
      let kind: 'single' | 'batch' = 'single';
      const b: Record<string, unknown> = {
        values: (v: Record<string, unknown> | Array<Record<string, unknown>>) => {
          if (S.failInsert) throw new Error('insert failed');
          if (Array.isArray(v)) {
            kind = 'batch';
            S.batchInserts.push({ rows: v, set: {} });
          } else {
            kind = 'single';
            S.inserts.push({ values: v, set: {} });
          }
          return b;
        },
        onConflictDoUpdate: (conflict: { set: Record<string, unknown> }) => {
          if (kind === 'batch') {
            const entry = S.batchInserts[S.batchInserts.length - 1];
            if (entry !== undefined) entry.set = conflict.set;
          } else {
            const entry = S.inserts[S.inserts.length - 1];
            if (entry !== undefined) entry.set = conflict.set;
            S.row = {
              label: conflict.set.label as string,
              note: (conflict.set.note ?? null) as string | null,
              source: (conflict.set.source ?? null) as string | null,
            };
          }
          return b;
        },
        then: (res: unknown, rej: unknown) => Promise.resolve([]).then(res as never, rej as never),
      };
      return b;
    },
    delete: (t: unknown) => {
      if (t !== addressLabels) throw new Error('unexpected delete table');
      return {
        where: () => {
          S.deleted = true;
          S.row = null;
          return Promise.resolve([]);
        },
      };
    },
  };
  dbMock.transaction = async (cb: (tx: Record<string, unknown>) => Promise<unknown>) => {
    S.transactions += 1;
    return cb(dbMock);
  };

  return { db: dbMock };
});

import labelsRoutes from '@/routes/labels';

const LABEL_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

const app = new Hono();
app.route('/', labelsRoutes);

const request = (path: string, init?: RequestInit) => app.request(path, init);

beforeEach(() => {
  vi.clearAllMocks();
  dbState.row = null;
  dbState.listRows = [];
  dbState.inserts = [];
  dbState.batchInserts = [];
  dbState.deleted = false;
  dbState.transactions = 0;
  dbState.failInsert = false;
  dbState.selectError = false;
  resetRateLimiterState();
  delete process.env.ADMIN_TOKEN;
});

afterEach(() => {
  delete process.env.ADMIN_TOKEN;
});

describe('GET /chains/:chainId/labels/:address', () => {
  it('returns the stored label, note, user source and ISO updatedAt', async () => {
    dbState.row = {
      label: 'Cold wallet',
      note: 'hardware backup in safe',
      source: 'user',
      updatedAt: new Date('2026-12-01T02:03:04.567Z'),
    };
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: 'Cold wallet',
      note: 'hardware backup in safe',
      source: 'user',
      updatedAt: '2026-12-01T02:03:04.567Z',
    });
  });

  it('reports source builtin for a seeded row and updatedAt null when the row has no timestamp', async () => {
    dbState.row = { label: 'Uniswap V3: SwapRouter02', note: null, source: 'builtin' };
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      label: 'Uniswap V3: SwapRouter02',
      source: 'builtin',
      updatedAt: null,
    });
  });

  it('reports source pack for a row installed from the public-labels pack', async () => {
    dbState.row = { label: 'Binance: Hot Wallet', note: null, source: 'pack' };
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: 'Binance: Hot Wallet',
      note: null,
      source: 'pack',
      updatedAt: null,
    });
  });

  it('coerces a null source (storage is nullable) to user, never leaking null', async () => {
    dbState.row = { label: 'Legacy row', note: null, source: null };
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: 'Legacy row',
      note: null,
      source: 'user',
      updatedAt: null,
    });
  });

  it('returns 404 label_not_found when nothing is set', async () => {
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: 'label_not_found' });
  });

  it('rejects a malformed address with 400', async () => {
    const res = await request('/chains/1/labels/notanaddress');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('invalid_request');
  });

  it('rejects an unsupported chain with 400', async () => {
    const res = await request(`/chains/424242424242424/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(400);
  });
});

describe('GET /labels — list every label (backup/export feed)', () => {
  const ADDRESS_A = '0x1234567890abcdef1234567890abcdef12345678';
  const ADDRESS_B = '0xabcdef0123456789012345678901234567890123';

  it('serves all rows across chains with ISO timestamps and pinned sources', async () => {
    dbState.listRows = [
      {
        chainId: 1,
        address: ADDRESS_A,
        label: 'Cold wallet',
        note: 'hardware backup in safe',
        source: null,
        updatedAt: new Date('2026-09-24T10:30:00.000Z'),
      },
      {
        chainId: 137,
        address: ADDRESS_B,
        label: 'Binance 14',
        note: null,
        source: 'builtin',
        updatedAt: '2026-09-21 12:07:19.183',
      },
    ];
    const res = await request('/labels');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      labels: [
        {
          chainId: 1,
          address: ADDRESS_A,
          label: 'Cold wallet',
          note: 'hardware backup in safe',
          source: 'user',
          updatedAt: '2026-09-24T10:30:00.000Z',
        },
        {
          chainId: 137,
          address: ADDRESS_B,
          label: 'Binance 14',
          note: null,
          source: 'builtin',
          updatedAt: '2026-09-21T12:07:19.183Z',
        },
      ],
    });
  });

  it('normalizes pack rows to source pack, never user', async () => {
    dbState.listRows = [
      {
        chainId: 8453,
        address: ADDRESS_B,
        label: 'Base Bridge',
        note: null,
        source: 'pack',
        updatedAt: new Date('2026-12-20T00:00:00.000Z'),
      },
    ];
    const res = await request('/labels');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      labels: [
        {
          chainId: 8453,
          address: ADDRESS_B,
          label: 'Base Bridge',
          note: null,
          source: 'pack',
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    });
  });

  it('answers an empty table with an explicit empty list', async () => {
    const res = await request('/labels');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ labels: [] });
  });

  it('enforces the admin gate when ADMIN_TOKEN is configured', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const res = await request('/labels');
    expect(res.status).toBe(403);
  });

  it('passes the gate with the right token', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    dbState.listRows = [
      { chainId: 1, address: ADDRESS_A, label: 'One', note: null, source: 'user', updatedAt: null },
    ];
    const res = await request('/labels', { headers: { 'x-admin-token': 'secret' } });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ labels: [{ label: 'One' }] });
  });
});

describe('PUT /chains/:chainId/labels/:address — body validation', () => {
  const put = (body: unknown) =>
    request(`/chains/1/labels/${LABEL_ADDRESS}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it.each([
    ['no label and no note', {}],
    ['empty label and no note', { label: '' }],
    ['whitespace-only label', { label: '   ' }],
    ['label over 64 chars after trim', { label: 'x'.repeat(65) }],
    ['non-string label', { label: 42 }],
    ['note over 500 chars', { label: 'ok', note: 'n'.repeat(501) }],
    ['non-string note', { label: 'ok', note: 7 }],
    ['array body', ['ok']],
    ['string body', '"ok"'],
    ['invalid JSON', '{label:'],
  ])('rejects %s with 400 invalid_label', async (_name, body) => {
    const res = await put(body);
    expect(res.status).toBe(400);
    const parsed = await res.json();
    expect(parsed.error).toBe('invalid_label');
    expect(dbState.inserts).toHaveLength(0);
  });

  it('accepts a note-only annotation (label saved as null)', async () => {
    const res = await put({ note: '  treasury  ' });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: null,
      note: 'treasury',
      source: 'user',
    });
  });

  it('trims the label and normalizes empty note to null', async () => {
    const res = await put({ label: '  Cold wallet  ', note: '   ' });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: 'Cold wallet',
      note: null,
      source: 'user',
    });
  });

  it('omitted note clears an existing one (full replace)', async () => {
    dbState.row = { label: 'Old', note: 'stale note', source: 'user' };
    const res = await put({ label: 'New' });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ label: 'New', note: null, source: 'user' });
    expect(dbState.inserts[0]?.set.note).toBeNull();
  });

  it('upsert echoes the trimmed note', async () => {
    const res = await put({ label: 'Hot wallet', note: '  Metamask #3 ' });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: 'Hot wallet',
      note: 'Metamask #3',
      source: 'user',
    });
  });

  it('converts a builtin row to a user label (user intent wins over the seed)', async () => {
    dbState.row = { label: 'Binance 14', note: 'seeded', source: 'builtin' };
    const res = await put({ label: 'My Binance contact', note: 'renamed' });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ source: 'user' });
    expect(dbState.inserts[0]?.values.source).toBe('user');
    expect(dbState.inserts[0]?.values.updatedAt).toBeInstanceOf(Date);
    expect(dbState.inserts[0]?.set.source).toBe('user');
    expect(dbState.row?.source).toBe('user');
  });

  it('PUT → GET roundtrip serves the saved row', async () => {
    await put({ label: 'Roundtrip', note: 'persisted' });
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      label: 'Roundtrip',
      note: 'persisted',
      source: 'user',
      updatedAt: null,
    });
  });

  it('rejects a malformed address with 400 before touching the db', async () => {
    const res = await request('/chains/1/labels/0xzz', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'x' }),
    });
    expect(res.status).toBe(400);
    expect(dbState.inserts).toHaveLength(0);
  });
});

describe('admin gating on writes', () => {
  it('PUT with a wrong token is rejected 403 and persists nothing', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'wrong' },
      body: JSON.stringify({ label: 'x' }),
    });
    expect(res.status).toBe(403);
    expect(dbState.inserts).toHaveLength(0);
  });

  it('PUT with the right token passes', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-admin-token': 'secret' },
      body: JSON.stringify({ label: 'gated' }),
    });
    expect(res.status).toBe(200);
  });

  it('GET stays open with a token configured', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`);
    expect(res.status).toBe(404);
  });
});

describe('DELETE /chains/:chainId/labels/:address', () => {
  it('removes an existing label with 204 and an empty body', async () => {
    dbState.row = { label: 'Gone soon', note: null, source: 'user' };
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`, { method: 'DELETE' });
    expect(res.status).toBe(204);
    expect(dbState.deleted).toBe(true);
    expect(await res.text()).toBe('');
  });

  it('deletes a builtin row too — the user said remove it', async () => {
    dbState.row = { label: 'Binance 14', note: null, source: 'builtin' };
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`, { method: 'DELETE' });
    expect(res.status).toBe(204);
    expect(dbState.deleted).toBe(true);
  });

  it('returns 404 label_not_found when nothing is set', async () => {
    const res = await request(`/chains/1/labels/${LABEL_ADDRESS}`, { method: 'DELETE' });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: 'label_not_found' });
    expect(dbState.deleted).toBe(false);
  });
});

describe('GET /labels/export', () => {
  const ADDRESS_A = '0x1234567890abcdef1234567890abcdef12345678';
  const ADDRESS_B = '0xabcdef0123456789012345678901234567890123';

  it('serves a header plus RFC 4180 escaped rows as a no-store attachment', async () => {
    dbState.listRows = [
      {
        chainId: 1,
        address: ADDRESS_A,
        label: 'Wallet, "main"',
        note: 'line one\nline two',
        source: 'pack',
        updatedAt: new Date('2026-09-24T10:30:00.000Z'),
      },
      {
        chainId: 137,
        address: ADDRESS_B,
        label: null,
        note: null,
        source: 'builtin',
        updatedAt: '2026-09-21 12:07:19.183',
      },
    ];
    const res = await request('/labels/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="labels-[^"]+\.csv"$/,
    );
    const expected = [
      'chainId,address,label,note,source,updatedAt',
      `1,${ADDRESS_A},"Wallet, ""main""","line one\nline two",pack,2026-09-24T10:30:00.000Z`,
      `137,${ADDRESS_B},,,builtin,2026-09-21T12:07:19.183Z`,
      '',
    ].join('\n');
    expect(await res.text()).toBe(expected);
  });

  it('exports an empty table as header only', async () => {
    const res = await request('/labels/export');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('chainId,address,label,note,source,updatedAt\n');
  });

  it('enforces the admin gate when ADMIN_TOKEN is configured', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const denied = await request('/labels/export');
    expect(denied.status).toBe(403);
    const allowed = await request('/labels/export', { headers: { 'x-admin-token': 'secret' } });
    expect(allowed.status).toBe(200);
  });

  it('answers 500 internal_error when the db read fails', async () => {
    dbState.selectError = true;
    const res = await request('/labels/export');
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: 'internal_error' });
  });

  it('throttles the fourth rapid export with 429', async () => {
    for (let i = 0; i < 3; i++) {
      expect((await request('/labels/export')).status).toBe(200);
    }
    const fourth = await request('/labels/export');
    expect(fourth.status).toBe(429);
    await expect(fourth.json()).resolves.toMatchObject({ error: 'rate_limited' });
  });
});

describe('POST /labels/import', () => {
  const ADDRESS_A = '0x1234567890abcdef1234567890abcdef12345678';
  const ADDRESS_B = '0xabcdef0123456789012345678901234567890123';
  const ADDRESS_UPPER = '0x1234567890ABCDEF1234567890ABCDEF12345678';

  const postCsv = (body: string, headers: Record<string, string> = {}) =>
    request('/labels/import', {
      method: 'POST',
      headers: { 'content-type': 'text/csv', ...headers },
      body,
    });

  it('upserts valid rows as user labels in one transaction', async () => {
    const csv =
      'chainId,address,label,note,source,updatedAt\n' +
      `1,${ADDRESS_UPPER},  Cold wallet ,  hardware  ,builtin,2026-01-01T00:00:00Z\n` +
      `137,${ADDRESS_B},,only note,,`;
    const res = await postCsv(csv);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ imported: 2, invalid: 0, invalidRows: [] });
    expect(dbState.transactions).toBe(1);
    expect(dbState.inserts).toHaveLength(0);
    expect(dbState.batchInserts).toHaveLength(1);
    const batch = dbState.batchInserts[0];
    expect(batch?.rows).toEqual([
      expect.objectContaining({
        chainId: 1,
        address: ADDRESS_A,
        label: 'Cold wallet',
        note: 'hardware',
        source: 'user',
      }),
      expect.objectContaining({
        chainId: 137,
        address: ADDRESS_B,
        label: null,
        note: 'only note',
        source: 'user',
      }),
    ]);
    for (const row of batch?.rows ?? []) {
      // Explicit timestamps: the adapter's `default` rewrite cannot fill DB defaults.
      expect(row.createdAt).toBeInstanceOf(Date);
      expect(row.updatedAt).toBeInstanceOf(Date);
    }
    expect(batch?.set.source).toBe('user');
    expect(Object.keys(batch?.set ?? {}).sort()).toEqual(['label', 'note', 'source', 'updatedAt']);
    // label/note must come from the statement's excluded row so a chunk keeps per-row
    // values instead of overwriting every conflicting row with one constant.
    expect(typeof batch?.set.label).not.toBe('string');
    expect(typeof batch?.set.note).not.toBe('string');
  });

  it('matches headers case-insensitively and tolerates BOM, CRLF and padded cells', async () => {
    const csv = `\uFEFF ChainID , Address , Label , Note \r\n1,${ADDRESS_UPPER},  My Label  ,   \r\n\r\n`;
    const res = await postCsv(csv);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ imported: 1, invalid: 0, invalidRows: [] });
    expect(dbState.batchInserts[0]?.rows).toEqual([
      expect.objectContaining({
        chainId: 1,
        address: ADDRESS_A,
        label: 'My Label',
        note: null,
        source: 'user',
      }),
    ]);
  });

  it('keeps commas, quotes and embedded newlines inside quoted cells', async () => {
    const csv = `chainId,address,label,note\n1,${ADDRESS_A},"Wallet, ""main""","line one\nline two"\n`;
    const res = await postCsv(csv);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ imported: 1, invalid: 0, invalidRows: [] });
    expect(dbState.batchInserts[0]?.rows).toEqual([
      expect.objectContaining({
        chainId: 1,
        address: ADDRESS_A,
        label: 'Wallet, "main"',
        note: 'line one\nline two',
        source: 'user',
      }),
    ]);
  });

  it('chunks large imports at 500 rows per insert inside one transaction', async () => {
    const lines = ['chainId,address,label,note'];
    for (let i = 0; i < 1200; i++) {
      lines.push(`1,${ADDRESS_A},Label ${i},`);
    }
    const res = await postCsv(lines.join('\n'));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ imported: 1200, invalid: 0, invalidRows: [] });
    expect(dbState.transactions).toBe(1);
    expect(dbState.batchInserts.map(b => b.rows.length)).toEqual([500, 500, 200]);
  });

  it('reports invalid rows with line numbers and imports the valid ones', async () => {
    const longLabel = 'x'.repeat(65);
    const longNote = 'n'.repeat(501);
    const csv = [
      'chainId,address,label,note',
      `1,${ADDRESS_A},ok,`,
      `0,${ADDRESS_B},zero,`,
      `abc,${ADDRESS_B},abc,`,
      '1,0x1234,bad,',
      `1,${ADDRESS_B},${longLabel},`,
      `1,${ADDRESS_B},ok,${longNote}`,
      `1,${ADDRESS_B},ok`,
      `1,${ADDRESS_B},,`,
    ].join('\n');
    const res = await postCsv(csv);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      imported: number;
      invalid: number;
      invalidRows: Array<{ line: number; reason: string }>;
    };
    expect(body.imported).toBe(1);
    expect(body.invalid).toBe(7);
    expect(body.invalidRows.map(r => r.line)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(body.invalidRows[0]?.reason).toContain('chainId');
    expect(body.invalidRows[1]?.reason).toContain('chainId');
    expect(body.invalidRows[2]?.reason).toContain('address');
    expect(body.invalidRows[3]?.reason).toContain('label');
    expect(body.invalidRows[4]?.reason).toContain('note');
    expect(body.invalidRows[5]?.reason).toContain('cells');
    expect(body.invalidRows[6]?.reason).toContain('empty');
    expect(dbState.batchInserts).toHaveLength(1);
    expect(dbState.batchInserts[0]?.rows).toEqual([
      expect.objectContaining({
        chainId: 1,
        address: ADDRESS_A,
        label: 'ok',
        note: null,
        source: 'user',
      }),
    ]);
  });

  it('keeps only the first 20 invalid rows but counts them all', async () => {
    const lines = ['chainId,address,label'];
    for (let i = 0; i < 25; i++) {
      lines.push(`0,${ADDRESS_B},row${i}`);
    }
    const res = await postCsv(lines.join('\n'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      imported: number;
      invalid: number;
      invalidRows: Array<{ line: number; reason: string }>;
    };
    expect(body.imported).toBe(0);
    expect(body.invalid).toBe(25);
    expect(body.invalidRows).toHaveLength(20);
    expect(body.invalidRows[0]?.line).toBe(2);
    expect(body.invalidRows[19]?.line).toBe(21);
    expect(dbState.batchInserts).toHaveLength(0);
    expect(dbState.transactions).toBe(0);
  });

  it('rejects a header missing chainId or address with 400 invalid_csv', async () => {
    const noAddress = await postCsv('chainId,label\n1,x');
    expect(noAddress.status).toBe(400);
    await expect(noAddress.json()).resolves.toMatchObject({ error: 'invalid_csv' });

    resetRateLimiterState();
    const noChain = await postCsv('address,label\n0x1234,x');
    expect(noChain.status).toBe(400);
    await expect(noChain.json()).resolves.toMatchObject({ error: 'invalid_csv' });
  });

  it('rejects an empty body and an unterminated quote with 400 invalid_csv', async () => {
    const empty = await postCsv('');
    expect(empty.status).toBe(400);
    await expect(empty.json()).resolves.toMatchObject({ error: 'invalid_csv' });

    resetRateLimiterState();
    const unterminated = await postCsv(`chainId,address,label\n1,${ADDRESS_A},"oops`);
    expect(unterminated.status).toBe(400);
    await expect(unterminated.json()).resolves.toMatchObject({ error: 'invalid_csv' });
  });

  it('rejects more than 50,000 records with 400 too_many_rows', async () => {
    const res = await postCsv(`chainId,address,label\n${'x\n'.repeat(50_001)}`);
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: 'too_many_rows' });
    expect(dbState.transactions).toBe(0);
  });

  it('rejects an oversized body with 413 payload_too_large', async () => {
    const res = await postCsv(`chainId,address,label\n${'x'.repeat(2_000_001)}`);
    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toMatchObject({ error: 'payload_too_large' });
    expect(dbState.transactions).toBe(0);
  });

  it('rejects on an oversized declared content-length before reading the body', async () => {
    const res = await postCsv('chainId,address,label\n', { 'content-length': '2000001' });
    expect(res.status).toBe(413);
    await expect(res.json()).resolves.toMatchObject({ error: 'payload_too_large' });
  });

  it('enforces the admin gate when ADMIN_TOKEN is configured', async () => {
    process.env.ADMIN_TOKEN = 'secret';
    const csv = `chainId,address,label\n1,${ADDRESS_A},Gated\n`;
    const denied = await postCsv(csv);
    expect(denied.status).toBe(403);
    expect(dbState.transactions).toBe(0);
    const allowed = await postCsv(csv, { 'x-admin-token': 'secret' });
    expect(allowed.status).toBe(200);
    await expect(allowed.json()).resolves.toMatchObject({ imported: 1 });
  });

  it('answers 500 internal_error when the upsert fails', async () => {
    dbState.failInsert = true;
    const res = await postCsv(`chainId,address,label\n1,${ADDRESS_A},Boom\n`);
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: 'internal_error' });
    expect(dbState.transactions).toBe(1);
  });

  it('throttles the third rapid import with 429', async () => {
    const bad = 'chainId,label\n1,x';
    expect((await postCsv(bad)).status).toBe(400);
    expect((await postCsv(bad)).status).toBe(400);
    const third = await postCsv(bad);
    expect(third.status).toBe(429);
    await expect(third.json()).resolves.toMatchObject({ error: 'rate_limited' });
  });
});
