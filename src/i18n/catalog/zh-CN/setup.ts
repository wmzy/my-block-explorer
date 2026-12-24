import type { SetupMessages } from '../en/setup';

export const setup: { [K in keyof SetupMessages]: string } = {
  'setup.backToExplorer': '← 返回浏览器',
  'setup.title': '区块浏览器设置',
  'setup.description': '未检测到本地 API 服务。请启动本地服务，或连接到远程端点。',
  'setup.httpsNotice':
    '此页面通过 HTTPS 提供，因此浏览器可能拦截对本地端口的自动扫描（因浏览器而异；Safari 会拦截）。在 API URL 字段中输入 {url} 通常可在 Chrome 和 Firefox 中生效。在 Safari 上，请改为在本地运行前端（{dev}）。',
  'setup.install.title': '安装本地服务',
  'setup.install.recommended': '推荐',
  'setup.install.description': '运行你自己的 API 服务，以获得最佳性能与数据隐私。',
  'setup.install.step1': '运行命令以启动服务',
  'setup.install.step2': '页面会自动检测该服务',
  'setup.install.refresh': '刷新',
  'setup.divider': '或',
  'setup.remote.title': '连接远程 API',
  'setup.remote.description': '连接到外部托管的 API 服务。',
  'setup.remote.apiUrl': 'API URL',
  'setup.remote.connect': '连接',
};
