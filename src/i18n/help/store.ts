import type { HelpContent } from './types';

let zhHelpContent: HelpContent | null = null;

export function setLoadedHelpContent(content: HelpContent): void {
  zhHelpContent = content;
}

export function getLoadedHelpContent(): HelpContent | null {
  return zhHelpContent;
}
