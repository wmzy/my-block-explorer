import type { AdminConsoleMessages } from '../en/adminConsole';

export const adminConsole: { [K in keyof AdminConsoleMessages]: string } = {
  'adminConsole.rateLimited': '已触发速率限制——{rateCopy}{retry}',
  'adminConsole.retryIn': '请在 {seconds} 秒后重试。',
};
