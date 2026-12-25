import { expect, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import * as matchers from '@testing-library/jest-dom/matchers';
import { setApiBase } from '@/util/apiBase';
import { LOCALE_STORAGE_KEY } from '@/util/storageKeys';
import { preloadLocale, syncLocaleFromStorage } from '@/i18n/locale';
import { isControl } from 'react-use-control';
import React from 'react';
import { readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Per-worker temp DuckDB: suites that import the DB graph without a mock would otherwise
// open the dev database concurrently (single-writer; concurrent writers trash the journal).
const workerDbPath = join(tmpdir(), `be-vitest-${process.pid}.db`);
process.env.DATABASE_URL ??= `duckdb://${workerDbPath}`;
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

// haze-ui's useControl props treat a plain value as INITIAL only; the mocks model that
// (a Dialog opens only when given a live Control) so tests cannot pass on a broken prop.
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

vi.mock('haze-ui', () => ({
  __esModule: true,
  lightTheme: {},
  spacing: {},
  typography: {},
  LocaleProvider: ({ children }: { children?: React.ReactNode }) => children ?? null,
  enUS: {},
  zhCN: {},
  ToastContainer: () => null,
  toast: sharedToastMock,
  Input: (props: MockProps) => {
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

afterEach(() => {
  cleanup();
});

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

class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
global.ResizeObserver = MockResizeObserver;

global.IntersectionObserver = vi.fn().mockImplementation(() => ({
  observe: vi.fn(),
  unobserve: vi.fn(),
  disconnect: vi.fn(),
}));

window.scrollTo = vi.fn();

beforeAll(async () => {
  setApiBase('http://localhost:8201');
  // The zh-CN catalog is a lazy chunk in the app; preload it so synchronous setLocale()
  // calls in tests resolve without awaiting the chunk.
  await preloadLocale('zh-CN');
});

global.fetch = vi.fn();

const originalConsole = { ...console };
beforeEach(() => {
  console.warn = vi.fn();
  console.error = vi.fn();
  // Default every test to English without leaving a be:locale entry in storage
  // (mirrors the browser default; zh-CN tests call setLocale explicitly).
  localStorage.removeItem(LOCALE_STORAGE_KEY);
  syncLocaleFromStorage();
});

afterEach(() => {
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
});
