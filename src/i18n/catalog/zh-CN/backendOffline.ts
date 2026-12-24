import type { BackendOfflineMessages } from '../en/backendOffline';

export const backendOffline: { [K in keyof BackendOfflineMessages]: string } = {
  'backendOffline.title': '后端离线——索引数据不可用。',
  'backendOffline.body':
    '合约源代码、ABI 和事件数据来自本浏览器的索引后端，而不是链上 RPC——即使没有后端，区块和交易页面仍可正常使用。请在终端中启动后端：',
  'backendOffline.pointAt':
    '若要让应用指向正在运行的后端，请打开页面顶部横幅中的设置面板（若已关闭横幅请刷新页面），或点击左下角的连接徽章。',
  'backendOffline.retrying': '正在重试…',
  'backendOffline.retryConnection': '重试连接',
};
