import { expect, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import * as matchers from '@testing-library/jest-dom/matchers';
import { setApiBase } from '@/util/apiBase';
import { isControl } from 'react-use-control';
import React from 'react';
import { readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Test isolation for the DuckDB default path: any suite that (transitively)
// imports the database graph WITHOUT mocking '@/database/drizzle' or
// '@/database/init' used to instantiate the real adapter on
// data/blockchain.db — the dev database. With --maxWorkers>1, two such
// suites in different workers are concurrent writers, and concurrent
// migration/journal writes trash drizzle.__drizzle_migrations (non-
// contiguous ids; every later read fails cause-less). Setup files run
// before test-file imports, so defaulting DATABASE_URL here (only when
// unset — explicit stubs and CI-provided values win) redirects those
// suites to a per-worker temp file. Suites that mock the adapter are
// unaffected; per-file isolation is unchanged.
// The per-worker file is removed when the worker exits (it used to stay in
// the system tmp dir: one database pair per worker, per run).
const workerDbPath = join(tmpdir(), `be-vitest-${process.pid}.db`);
process.env.DATABASE_URL ??= `duckdb://${workerDbPath}`;
// Sweep databases of EARLIER runs whose worker died without running its exit
// handler (a killed worker leaves its pair behind; each run starts clean).
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};
for (const entry of readdirSync(tmpdir())) {
  const match = /^be-vitest-(\d+)\.db(\.wal)?$/.exec(entry);
  if (!match) continue;
  const owner = Number(match[1]);
  if (owner !== process.pid && !isAlive(owner)) {
    try {
      unlinkSync(join(tmpdir(), entry));
    } catch {
      // another worker's sweep got there first
    }
  }
}
process.on('exit', () => {
  for (const suffix of ['', '.wal']) {
    try {
      unlinkSync(workerDbPath + suffix);
    } catch {
      // never created, or already gone
    }
  }
});

expect.extend(matchers);

type MockProps = Record<string, unknown> & { children?: React.ReactNode };

const mockComponent = (tag: string, props: MockProps, extraProps?: Record<string, unknown>) => {
  const { children, ...rest } = props;
  return React.createElement(tag, { ...rest, ...extraProps }, children);
};

// Shared callable-with-sugar toast mock: the module-level toast() export
// AND useToast()'s return value (haze-ui's real contract — its docs say
// the toast() options are "the same call shape useToast() takes"). The
// previous useToast stub returned a non-callable {addToast}, so any view
// under test that fired a toast crashed inside its handler — surfacing
// as state that never commits, not as a toast error.
const sharedToastMock = vi.hoisted(() =>
  Object.assign(vi.fn(), {
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    danger: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
    update: vi.fn(),
    promise: vi.fn(),
  }),
);

// Mock haze-ui to avoid babel-runtime-jsx-plus/classnames import error
vi.mock('haze-ui', () => ({
  __esModule: true,
  lightTheme: {},
  spacing: {},
  typography: {},
  ToastContainer: () => null,
  // Module-level toast(): observable in tests without a mounted
  // ToastContainer — the same instance components import (the factory's
  // result is cached per test file). Sugar methods cover every variant
  // the app calls (info/success/danger; pwa.ts uses info).
  toast: sharedToastMock,
  Input: (props: MockProps) => {
    // Faithful to the real Input (useControl(value, '') + InputCore): a
    // plain `value` prop is the INITIAL value only — useControl seeds a
    // useState from it once, later prop changes are ignored — while a
    // Control prop carries the live state (control.state = [value,
    // setter]). The old mock spread `value` straight onto the native
    // <input> (fully controlled), so value-driven Inputs passed every
    // test while the real UI ignored programmatic updates (a Search
    // example click ran with an empty box; the Watchlist form never
    // cleared). Same incident class as the Dialog mock below. Detection
    // uses the library's own brand predicate; event order mirrors
    // InputCore (state setter first, then the consumer's onChange — the
    // real component's `onNativeChange`).
    const { value, onChange, ...rest } = props;
    const controlState = isControl(value)
      ? (value as unknown as { state?: [unknown, (next: unknown) => void] }).state
      : undefined;
    const [ownValue, setOwnValue] = React.useState(value === undefined ? '' : (value as string));
    return React.createElement('input', {
      'data-testid': 'search-input',
      ...rest,
      'value': (controlState ? controlState[0] : ownValue) as string,
      'onChange': (e: React.ChangeEvent<HTMLInputElement>) => {
        if (controlState) controlState[1](e.target.value);
        else setOwnValue(e.target.value);
        (onChange as ((e: React.ChangeEvent<HTMLInputElement>) => void) | undefined)?.(e);
      },
    });
  },
  Button: (props: MockProps) =>
    React.createElement('button', {
      'data-testid': 'search-button',
      ...props,
    }),
  // Control-aware Dialog mock: the REAL haze-ui Dialog drives its open
  // state through react-use-control's useControl(open, false), which
  // treats a plain VALUE prop as the initial value only (later flips are
  // ignored) and a Control prop as live state (control.state = [value,
  // setter]). Reading the current value either way keeps this mock's
  // open/close contract faithful to the real component — a plain
  // `props.open` truthiness check rendered Control-driven dialogs as
  // always-open (a Control object is always truthy) and masked the exact
  // value-prop bug the AddressQr regression test pins.
  Dialog: (props: MockProps) => {
    const openProp = props.open as { state?: [unknown, unknown] } | boolean | undefined;
    const isOpen =
      typeof openProp === 'object' && openProp !== null && Array.isArray(openProp.state)
        ? Boolean(openProp.state[0])
        : Boolean(openProp);
    return isOpen
      ? React.createElement(
          'div',
          { 'data-testid': 'dialog', 'role': 'dialog', 'aria-modal': 'true', 'data-state': 'open' },
          [
            React.createElement(
              'div',
              { 'data-testid': 'dialog-title' },
              props.title as React.ReactNode,
            ),
            React.createElement(
              'button',
              { 'data-testid': 'dialog-close', 'onClick': props.onClose },
              '×',
            ),
            props.children,
          ],
        )
      : null;
  },
  Skeleton: (props: MockProps) => mockComponent('div', props, { 'data-testid': 'skeleton' }),
  Badge: (props: MockProps) =>
    mockComponent('span', props, { 'data-testid': 'badge', 'data-variant': props.variant }),
  Tag: (props: MockProps) => mockComponent('span', props, { 'data-testid': 'tag' }),
  Card: (props: MockProps) => mockComponent('div', props, { 'data-testid': 'card' }),
  Alert: (props: MockProps) =>
    mockComponent('div', props, { 'data-testid': 'alert', 'data-type': props.type }),
  Tooltip: (props: MockProps) =>
    mockComponent('div', props, { 'data-testid': 'tooltip', 'title': props.content }),
  Dropdown: (props: MockProps) =>
    React.createElement('div', { 'data-testid': 'dropdown' }, [
      React.createElement(
        'div',
        { 'data-testid': 'dropdown-trigger' },
        props.trigger as React.ReactNode,
      ),
      props.children,
    ]),
  Select: (props: MockProps) =>
    React.createElement(
      'select',
      { 'data-testid': 'select', ...props },
      (props.placeholder &&
        React.createElement(
          'option',
          { value: '' },
          props.placeholder as React.ReactNode,
        )) as React.ReactNode,
      props.children,
    ),
  Option: (props: MockProps) =>
    React.createElement('option', { value: props.value as string, ...props }, props.children),
  Table: (props: MockProps) => mockComponent('table', props, { 'data-testid': 'table' }),
  TableHeader: (props: MockProps) =>
    mockComponent('thead', props, { 'data-testid': 'table-header' }),
  TableBody: (props: MockProps) => mockComponent('tbody', props, { 'data-testid': 'table-body' }),
  TableRow: (props: MockProps) => mockComponent('tr', props, { 'data-testid': 'table-row' }),
  TableCell: (props: MockProps) => mockComponent('td', props, { 'data-testid': 'table-cell' }),
  Pagination: (props: MockProps) => {
    const currentPage = props.currentPage as number;
    const totalPages = props.totalPages as number;
    return React.createElement(
      'div',
      {
        'data-testid': 'pagination',
        'data-page': currentPage,
        'data-total': totalPages,
        ...props,
      },
      [
        React.createElement(
          'button',
          {
            'data-testid': 'prev-page',
            'onClick': () => (props.onChange as (page: number) => void)?.(currentPage - 1),
            'disabled': currentPage <= 1,
          },
          'Previous',
        ),
        React.createElement(
          'span',
          { 'data-testid': 'page-info' },
          `Page ${currentPage} of ${totalPages}`,
        ),
        React.createElement(
          'button',
          {
            'data-testid': 'next-page',
            'onClick': () => (props.onChange as (page: number) => void)?.(currentPage + 1),
            'disabled': currentPage >= totalPages,
          },
          'Next',
        ),
      ],
    );
  },
  Spin: (props: MockProps) => mockComponent('div', props, { 'data-testid': 'spin' }),
  Divider: (props: MockProps) => mockComponent('hr', props, { 'data-testid': 'divider' }),
  Text: (props: MockProps) => React.createElement('span', props, props.children),
  useToast: () => sharedToastMock,
}));

// Cleanup after each test
afterEach(() => {
  cleanup();
});

// Mock window.matchMedia for responsive design tests
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Mock ResizeObserver. Constructible on purpose: components instantiate it
// with `new ResizeObserver(cb)`, which an arrow-function mockImplementation
// cannot serve ("is not a constructor").
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
global.ResizeObserver = MockResizeObserver;

// Mock IntersectionObserver
global.IntersectionObserver = vi.fn().mockImplementation(() => ({
  observe: vi.fn(),
  unobserve: vi.fn(),
  disconnect: vi.fn(),
}));

// Mock scrollTo
window.scrollTo = vi.fn();

// The http layer fail-fasts while no API base is set (degraded RPC-only
// mode); unit tests exercise the request chain, so give every file a
// connected base. Tests that verify degraded behavior manage the base
// themselves (see tests/unit/http.test.ts).
beforeAll(() => {
  setApiBase('http://localhost:8201');
});

// Mock fetch for API tests
global.fetch = vi.fn();

// Mock console methods to reduce test noise
const originalConsole = { ...console };
beforeEach(() => {
  console.warn = vi.fn();
  console.error = vi.fn();
});

afterEach(() => {
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
});
