// Help domain: the Help index and topic-page shell. The long-form help content
// (topic bodies, shortcuts, glossary, FAQ) is localized in the W6 wave.
// English stays byte-identical to the pre-i18n rendering.

export const help = {
  'help.indexTitle': 'Help',
  'help.indexSubtitle':
    'How this explorer works, what its data means, and how to get the most out of it.',

  'help.topics.title': 'Topics',
  'help.topics.intro':
    'Each topic is its own page, so a specific answer can be linked on its own. Start at the one that matches the question you arrived with.',
  'help.topics.read': 'Read →',

  'help.shortcuts.title': 'Keyboard shortcuts',
  'help.shortcuts.note':
    'The command palette is hidden on narrow screens. The {tools} lists the same destinations as cards you can tap.',
  'help.shortcuts.toolsLink': 'Tools page',

  'help.glossary.title': 'Glossary',
  'help.faq.title': 'Frequently asked',

  'help.elsewhere.title': 'Two explainers that live elsewhere',
  'help.elsewhere.coverageTitle': 'Data coverage',
  'help.elsewhere.coverage':
    '{title} — what each coverage badge level means, and why a number here can be smaller than a full indexer’s.',
  'help.elsewhere.toolsTitle': 'Tools',
  'help.elsewhere.tools':
    '{title} — every tool in one page: chain pages, search, signatures, the SQL console, Ops and backup & restore.',
  'help.elsewhere.docs':
    'The full documentation (install, configuration, API reference, deployment) lives in the repository’s {docs} directory, linked from the README.',

  'help.page.where': 'Where to find it:',
  'help.page.symptoms': 'Symptoms, verbatim',
  'help.page.otherTopics': 'Other topics',
  'help.page.allTopics': '← All help topics',
} as const;

export type HelpMessages = typeof help;
