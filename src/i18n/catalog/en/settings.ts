// English source strings for the settings modal (language section introduced with
// the i18n infrastructure; the rest of the modal is extracted in a later wave).

export const settings = {
  'settings.language.label': 'Language',
  'settings.language.selectLabel': 'Display language',
  'settings.language.description':
    'Stored in this browser only; the interface re-renders immediately when switched.',
  'settings.language.en': 'English',
  'settings.language.zhCN': '简体中文',
  'settings.language.loadFailed':
    'Could not load the 简体中文 catalog — staying in English.',
} as const;

export type SettingsMessages = typeof settings;
