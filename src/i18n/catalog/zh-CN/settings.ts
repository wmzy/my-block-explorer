import type { SettingsMessages } from '../en/settings';

export const settings: { [K in keyof SettingsMessages]: string } = {
  'settings.language.label': '语言',
  'settings.language.selectLabel': '显示语言',
  'settings.language.description': '仅保存在此浏览器，切换后立即生效。',
  'settings.language.en': 'English',
  'settings.language.zhCN': '简体中文',
  'settings.language.loadFailed': '无法加载简体中文语言包——继续使用英文。',
};
