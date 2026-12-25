import type { ErrorsMessages } from '../en/errors';

export const errors: { [K in keyof ErrorsMessages]: string } = {
  'errors.adminTokenRequired':
    '需要管理员令牌——请在 ⚙️ RPC 面板的“管理员令牌”中设置。服务器必须配置 ADMIN_TOKEN。',
  'errors.adminTokenShortGuidance': '请在 ⚙️ RPC 面板的“管理员令牌”中设置（保存在本浏览器）',
  'errors.unknownErrorOccurred': '发生未知错误',
  'errors.apiError': 'API 错误（{status}）：{message}',
  'errors.networkError': '网络错误：{message}',
  'errors.contractFunctionReverted': '合约函数回滚：{name}({args})',
  'errors.unknownWalletError': '未知钱包错误',
  'errors.walletUnexpectedHash': '钱包返回了意外的交易哈希：{value}',
  'errors.panic.generic': '通用 panic（保留）',
  'errors.panic.assertFailed': 'assert 失败',
  'errors.panic.overflow': '算术溢出/下溢',
  'errors.panic.divideByZero': '除以零',
  'errors.panic.invalidEnum': '无效的枚举值',
  'errors.panic.corruptStorage': '损坏的存储字节数组',
  'errors.panic.popEmpty': '对空数组执行 pop',
  'errors.panic.indexOutOfRange': '数组索引越界',
  'errors.panic.memoryOverflow': '内存分配溢出',
  'errors.panic.uninitializedPointer': '调用了未初始化的函数指针',
  'errors.panic.unknown': '未知 panic 码',
};
