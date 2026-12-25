import type { HelpContent } from '../types';
import { topicsA } from './topicsA';
import { topicsB } from './topicsB';
import {
  faq,
  glossary,
  indexSubtitle,
  indexTitle,
  sectionDescription,
  shortcuts,
} from './reference';

export const zhCNHelpContent: HelpContent = {
  indexTitle,
  indexSubtitle,
  sectionDescription,
  topics: [...topicsA, ...topicsB],
  shortcuts,
  glossary,
  faq,
};
