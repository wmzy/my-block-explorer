// Generic toasts shared by utilities (clipboard copy feedback, PWA update prompt).

export const toast = {
  'toast.copySuccess': 'Copied to clipboard!',
  'toast.copyFailure': 'Failed to copy',
  'toast.updateReady': 'Reload to pick up the update.',
  'toast.updateTitle': 'A new version is available.',
  'toast.reload': 'Reload',
} as const;

export type ToastMessages = typeof toast;
