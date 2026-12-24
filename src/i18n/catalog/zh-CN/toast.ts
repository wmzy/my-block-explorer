import type { ToastMessages } from '../en/toast';

export const toast: { [K in keyof ToastMessages]: string } = {
  'toast.copySuccess': '已复制到剪贴板！',
  'toast.copyFailure': '复制失败',
  'toast.updateReady': '重新加载以应用更新。',
  'toast.updateTitle': '有新版本可用。',
  'toast.reload': '重新加载',
};
