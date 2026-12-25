import { describe, expect, it, vi } from 'vitest';

describe('lazy zh-CN catalog', () => {
  it('starts unloaded, loads on demand, then switches synchronously', async () => {
    vi.resetModules();
    const locale = await import('@/i18n/locale');
    expect(locale.isLocaleCatalogLoaded('en')).toBe(true);
    expect(locale.isLocaleCatalogLoaded('zh-CN')).toBe(false);
    expect(locale.getLocale()).toBe('en');

    const switching = locale.requestLocale('zh-CN');
    // The switch is applied once the chunk resolves, not before.
    expect(locale.getLocale()).toBe('en');
    await switching;
    expect(locale.getLocale()).toBe('zh-CN');
    expect(locale.isLocaleCatalogLoaded('zh-CN')).toBe(true);
    expect(locale.t('settings.language.label')).toBe('语言');

    vi.resetModules();
  });

  it('stays in English and rejects when the zh-CN chunk fails to load', async () => {
    vi.resetModules();
    vi.doMock('@/i18n/catalog/zh-CN', () => ({
      get zhCNMessages(): Record<string, string> {
        throw new Error('chunk failed');
      },
    }));
    try {
      const locale = await import('@/i18n/locale');
      await expect(locale.requestLocale('zh-CN')).rejects.toThrow('chunk failed');
      expect(locale.getLocale()).toBe('en');
      expect(locale.isLocaleCatalogLoaded('zh-CN')).toBe(false);
      expect(localStorage.getItem(locale.LOCALE_STORAGE_KEY)).toBeNull();
      expect(locale.t('settings.language.label')).toBe('Language');
    } finally {
      vi.doUnmock('@/i18n/catalog/zh-CN');
      vi.resetModules();
    }
  });
});
