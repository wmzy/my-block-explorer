import { toast } from 'haze-ui';
import { t } from '@/i18n';

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied or the write lost focus — try the legacy path.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    let ok = false;
    try {
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      ok = document.execCommand('copy');
    } finally {
      textarea.remove();
    }
    return ok;
  } catch {
    return false;
  }
}

type ToastCopyOptions = {
  copied?: string;
  failed?: string;
  copiedKind?: 'success' | 'info';
};

export async function toastCopy(text: string, opts: ToastCopyOptions = {}): Promise<boolean> {
  const ok = await copyText(text);
  const duration = 2000;
  if (ok) {
    const copied = opts.copied ?? t('toast.copySuccess');
    if (opts.copiedKind === 'info') {
      toast.info(copied, { duration });
    } else {
      toast(copied, { variant: 'success', duration });
    }
  } else {
    toast(opts.failed ?? t('toast.copyFailure'), { variant: 'danger', duration });
  }
  return ok;
}
