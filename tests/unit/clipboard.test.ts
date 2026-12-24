import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'haze-ui';
import { copyText, toastCopy } from '@/util/clipboard';
import { setLocale } from '@/i18n/locale';

type ClipboardStub = { writeText: ReturnType<typeof vi.fn> } | undefined;

const originalClipboard = navigator.clipboard;
const originalExecCommand = document.execCommand;

function stubClipboard(writeText?: ReturnType<typeof vi.fn>): void {
  if (writeText === undefined) {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get() {
        return undefined;
      },
    });
  } else {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
  }
}

function restoreBrowserSurface(): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: originalClipboard,
  });
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: originalExecCommand,
  });
}

afterEach(restoreBrowserSurface);

describe('copyText', () => {
  it('uses the async Clipboard API when available and succeeds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    await expect(copyText('abc')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('abc');
  });

  it('falls back to execCommand when the Clipboard API rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    stubClipboard(writeText);
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    await expect(copyText('abc')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('falls back to execCommand when the Clipboard API is missing (non-secure context)', async () => {
    const clipboard: ClipboardStub = undefined;
    void clipboard;
    stubClipboard();
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    await expect(copyText('abc')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('reports false when both paths fail', async () => {
    stubClipboard();
    const execCommand = vi.fn(() => false);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    await expect(copyText('abc')).resolves.toBe(false);
  });

  it('reports false when execCommand throws', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => {
        throw new Error('unsupported');
      },
    });
    await expect(copyText('abc')).resolves.toBe(false);
  });

  it('copies the exact payload through the fallback textarea', async () => {
    stubClipboard();
    const values: string[] = [];
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => {
        const textarea = document.querySelector('textarea');
        if (textarea !== null) values.push(textarea.value);
        return true;
      },
    });
    await expect(copyText('0xdeadbeef')).resolves.toBe(true);
    expect(values).toEqual(['0xdeadbeef']);
    expect(document.querySelector('textarea')).toBeNull();
  });
});

describe('toastCopy', () => {
  beforeEach(() => {
    vi.mocked(toast).mockClear();
    vi.mocked(toast.info).mockClear();
  });

  it('copies and reports success with the shared default wording (2s success toast)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(toastCopy('0xabc')).resolves.toBe(true);

    expect(writeText).toHaveBeenCalledWith('0xabc');
    expect(toast).toHaveBeenCalledWith('Copied to clipboard!', {
      variant: 'success',
      duration: 2000,
    });
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('reports failure honestly with the shared default danger wording', async () => {
    stubClipboard();
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => false,
    });

    await expect(toastCopy('0xabc')).resolves.toBe(false);

    expect(toast).toHaveBeenCalledWith('Failed to copy', {
      variant: 'danger',
      duration: 2000,
    });
  });

  it('preserves per-site wording and the info success channel (the QR dialog contract)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(
      toastCopy('0x1234567890abcdef1234567890abcdef12345678', {
        copied: 'Address copied to clipboard!',
        failed: 'Failed to copy address',
        copiedKind: 'info',
      }),
    ).resolves.toBe(true);

    expect(toast.info).toHaveBeenCalledWith('Address copied to clipboard!', { duration: 2000 });
    expect(toast).not.toHaveBeenCalled();
  });

  it('localizes the shared default wording under zh-CN', async () => {
    setLocale('zh-CN');
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    await expect(toastCopy('0xabc')).resolves.toBe(true);

    expect(toast).toHaveBeenCalledWith('已复制到剪贴板！', {
      variant: 'success',
      duration: 2000,
    });
  });

  it('localizes the shared failure wording under zh-CN', async () => {
    setLocale('zh-CN');
    stubClipboard();
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => false,
    });

    await expect(toastCopy('0xabc')).resolves.toBe(false);

    expect(toast).toHaveBeenCalledWith('复制失败', { variant: 'danger', duration: 2000 });
  });
});
