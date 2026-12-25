export type HelpFact = {
  readonly label: string;
  readonly detail: string;
};

export type HelpQuote = {
  readonly text: string;
  readonly detail: string;
};

export type HelpTable = {
  readonly title: string;
  readonly intro?: string;
  readonly rows: readonly HelpFact[];
};

export type HelpTopic = {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly body: readonly string[];
  readonly where: string;
  readonly quotes?: readonly HelpQuote[];
  readonly table?: HelpTable;
};

export type Shortcut = {
  readonly keys: string;
  readonly action: string;
  readonly macNote?: string;
};

export type GlossaryTerm = {
  readonly term: string;
  readonly meaning: string;
};

export type FaqEntry = {
  readonly question: string;
  readonly answer: readonly string[];
};

export type HelpContent = {
  readonly indexTitle: string;
  readonly indexSubtitle: string;
  readonly sectionDescription: string;
  readonly topics: readonly HelpTopic[];
  readonly shortcuts: readonly Shortcut[];
  readonly glossary: readonly GlossaryTerm[];
  readonly faq: readonly FaqEntry[];
};
