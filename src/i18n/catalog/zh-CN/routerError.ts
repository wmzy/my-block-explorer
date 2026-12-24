import type { RouterErrorMessages } from '../en/routerError';

export const routerError: { [K in keyof RouterErrorMessages]: string } = {
  'routerError.notAContract.title': '此地址不是合约',
  'routerError.notAContract.body':
    '它在 {chain} 上没有链上代码——它是一个外部账户（EOA），或尚未部署合约。请改为按普通地址打开。',
  'routerError.notAContract.viewAsAddress': '作为地址查看 →',
};
