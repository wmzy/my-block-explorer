import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

import {
  DEFAULT_LOCALE,
  getLocale,
  initLocale,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  readStoredLocale,
  resolveInitialLocale,
  resolveLocale,
  setLocale,
  subscribeLocale,
  syncLocaleFromStorage,
  t,
  translate,
} from '@/i18n/locale';
import { useLocale } from '@/i18n';

function withNavigatorLanguages<T>(languages: readonly string[], run: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'languages');
  Object.defineProperty(navigator, 'languages', { value: languages, configurable: true });
  try {
    return run();
  } finally {
    if (descriptor !== undefined) {
      Object.defineProperty(navigator, 'languages', descriptor);
    } else {
      Reflect.deleteProperty(navigator, 'languages');
    }
  }
}

describe('resolveLocale', () => {
  it('prefers an explicit stored choice over the browser preference', () => {
    expect(resolveLocale('en', ['zh-CN', 'zh'])).toBe('en');
    expect(resolveLocale('zh-CN', ['en-US', 'en'])).toBe('zh-CN');
  });

  it('auto-detects a first preferred language starting with zh', () => {
    expect(resolveLocale(null, ['zh-CN', 'en'])).toBe('zh-CN');
    expect(resolveLocale(null, ['zh'])).toBe('zh-CN');
    expect(resolveLocale(null, ['zh-TW'])).toBe('zh-CN');
    expect(resolveLocale(null, ['zh_CN'])).toBe('zh-CN');
  });

  it('falls back to English for non-zh first languages, invalid stored values and empty lists', () => {
    expect(resolveLocale(null, ['en-US', 'zh-CN'])).toBe('en');
    expect(resolveLocale(null, ['ja-JP'])).toBe('en');
    expect(resolveLocale(null, [])).toBe('en');
    expect(resolveLocale('fr-FR', ['zh-CN'])).toBe('zh-CN');
    expect(resolveLocale(undefined, ['en'])).toBe('en');
  });

  it('normalizes only the supported locales', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('zh-CN')).toBe('zh-CN');
    expect(normalizeLocale('zh-cn')).toBeNull();
    expect(normalizeLocale('')).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
  });
});

describe('setLocale / getLocale / storage', () => {
  it('starts in English by default', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(getLocale()).toBe('en');
    expect(t('settings.language.label')).toBe('Language');
  });

  it('persists the choice, sets <html lang> and notifies subscribers once', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLocale(listener);

    setLocale('zh-CN');

    expect(getLocale()).toBe('zh-CN');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(readStoredLocale()).toBe('zh-CN');
    expect(t('settings.language.label')).toBe('语言');
    expect(listener).toHaveBeenCalledTimes(1);

    setLocale('zh-CN');
    expect(listener).toHaveBeenCalledTimes(1);

    setLocale('en');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(document.documentElement.lang).toBe('en');
    unsubscribe();
  });

  it('syncs from storage without rewriting it (backup restore path)', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'zh-CN');

    const result = syncLocaleFromStorage();

    expect(result).toBe('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN');

    localStorage.removeItem(LOCALE_STORAGE_KEY);
    expect(syncLocaleFromStorage()).toBe('en');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it('keeps working in memory when storage writes throw', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    try {
      setLocale('zh-CN');
      expect(getLocale()).toBe('zh-CN');
      expect(document.documentElement.lang).toBe('zh-CN');
      expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('leaves unknown keys as the key itself', () => {
    expect(translate('nav.doesNotExist' as never)).toBe('nav.doesNotExist');
  });
});

describe('initLocale / resolveInitialLocale', () => {
  it('auto-detects from the browser language without persisting it', () => {
    const locale = withNavigatorLanguages(['zh-CN', 'en'], () => initLocale());

    expect(locale).toBe('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
  });

  it('honours a stored explicit choice over a Chinese browser language', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en');

    const locale = withNavigatorLanguages(['zh-CN'], () => initLocale());

    expect(locale).toBe('en');
    expect(getLocale()).toBe('en');
  });

  it('resolves an English browser to English', () => {
    const locale = withNavigatorLanguages(['en-GB', 'en'], () => resolveInitialLocale());
    expect(locale).toBe('en');
  });
});

describe('useLocale / t without a provider', () => {
  function Child() {
    return <span data-testid="child-label">{t('nav.blocks')}</span>;
  }

  function Harness() {
    const locale = useLocale();
    return (
      <div data-testid="harness" data-locale={locale}>
        <Child />
      </div>
    );
  }

  it('re-renders t()-using descendants when the root subscribes with useLocale', () => {
    render(<Harness />);
    expect(screen.getByTestId('harness')).toHaveAttribute('data-locale', 'en');
    expect(screen.getByTestId('child-label')).toHaveTextContent('Blocks');

    act(() => {
      setLocale('zh-CN');
    });

    expect(screen.getByTestId('harness')).toHaveAttribute('data-locale', 'zh-CN');
    expect(screen.getByTestId('child-label')).toHaveTextContent('区块');

    act(() => {
      setLocale('en');
    });
    expect(screen.getByTestId('child-label')).toHaveTextContent('Blocks');
  });

  it('renders t() components directly with no provider and no hooks', () => {
    setLocale('zh-CN');
    render(<Child />);
    expect(screen.getByTestId('child-label')).toHaveTextContent('区块');
    setLocale('en');
  });
});

describe('zh-CN catalog lookups for the W0 shell keys', () => {
  it('localizes the navigation and settings language keys', () => {
    setLocale('zh-CN');
    expect(t('nav.blocks')).toBe('区块');
    expect(t('nav.transactions')).toBe('交易');
    expect(t('nav.sqlAria')).toBe('SQL 控制台（管理员）');
    expect(t('settings.language.label')).toBe('语言');
    expect(t('settings.language.selectLabel')).toBe('显示语言');
    expect(t('settings.language.en')).toBe('English');
    expect(t('settings.language.zhCN')).toBe('简体中文');
    setLocale('en');
  });
});
