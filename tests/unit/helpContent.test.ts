import { describe, it, expect } from 'vitest';

import {
  FAQ,
  GLOSSARY,
  HELP_INDEX_TITLE,
  HELP_SECTION_DESCRIPTION,
  HELP_TOPICS,
  KEYBOARD_SHORTCUTS,
  findHelpTopic,
  relatedHelpTopics,
} from '@/views/Help/helpContent';

const OVERCLAIMING_PHRASES = [
  'all data',
  'every transaction ever',
  'always complete',
  'fully complete',
  'guaranteed',
  '100% accurate',
];

const topicSlugs = HELP_TOPICS.map(topic => topic.slug);

describe('help content model', () => {
  it('exposes the slugs the /help/:topic route is documented against', () => {
    expect(topicSlugs).toEqual([
      'troubleshooting',
      'getting-started',
      'navigation',
      'addresses',
      'contracts',
      'tokens',
      'storage',
      'rpc-settings',
    ]);
  });

  it('resolves every topic by its own slug and nothing else', () => {
    for (const topic of HELP_TOPICS) {
      expect(findHelpTopic(topic.slug)).toBe(topic);
    }
    expect(findHelpTopic('nope')).toBeUndefined();
    expect(findHelpTopic('')).toBeUndefined();
    expect(findHelpTopic(undefined)).toBeUndefined();
    expect(findHelpTopic('Troubleshooting')).toBeUndefined();
  });

  it('keeps slugs url-safe and unique', () => {
    for (const slug of topicSlugs) {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
    expect(new Set(topicSlugs).size).toBe(HELP_TOPICS.length);
  });

  it('gives every topic a title, a summary and at least one body paragraph', () => {
    for (const topic of HELP_TOPICS) {
      expect(topic.title.trim(), topic.slug).not.toBe('');
      expect(topic.summary.trim(), topic.slug).not.toBe('');
      expect(topic.where.trim(), topic.slug).not.toBe('');
      expect(topic.body.length, topic.slug).toBeGreaterThan(0);
      for (const paragraph of topic.body) {
        expect(paragraph.trim(), topic.slug).not.toBe('');
      }
    }
  });

  it('never repeats a paragraph inside one topic (duplicates read as bugs)', () => {
    for (const topic of HELP_TOPICS) {
      const keys = topic.body.map(paragraph => paragraph.slice(0, 32));
      expect(new Set(keys).size, topic.slug).toBe(keys.length);
    }
  });

  it('names troubleshooting first — it is the topic people arrive with a symptom for', () => {
    expect(HELP_TOPICS[0]?.slug).toBe('troubleshooting');
  });

  it('carries the provider symptoms and the health fields on the troubleshooting topic', () => {
    const topic = findHelpTopic('troubleshooting');
    const quotes = (topic?.quotes ?? []).map(quote => `${quote.text} ${quote.detail}`);
    for (const expected of [
      /block range too large/,
      /results exceed limit/,
      /historical state/,
      /missing trie node/,
      /unsupported card/,
      /debug_traceTransaction/,
      /HTTP 429/,
      /Retry-After/,
    ]) {
      expect(quotes.some(quote => expected.test(quote)), expected.source).toBe(true);
    }
    for (const quote of topic?.quotes ?? []) {
      expect(quote.text.trim(), 'a symptom needs a label').not.toBe('');
      expect(quote.detail.trim()).not.toBe('');
    }

    const fields = topic?.table?.rows.map(row => row.label) ?? [];
    expect(fields).toEqual([
      'status',
      'adminTokenConfigured',
      'debugApiEnabled',
      'version',
      'timestamp',
    ]);
  });

  it('offers every other topic from a topic page and keeps the section complete', () => {
    for (const topic of HELP_TOPICS) {
      const related = relatedHelpTopics(topic.slug);
      expect(related.map(other => other.slug), topic.slug).toEqual(
        topicSlugs.filter(slug => slug !== topic.slug),
      );
      expect(related.find(other => other.slug === topic.slug)).toBeUndefined();
    }
  });

  it('keeps the section identity constants worded once', () => {
    expect(HELP_INDEX_TITLE).toBe('Help');
    expect(HELP_SECTION_DESCRIPTION).toContain('this explorer works');
  });

  it('describes the palette shortcut as Ctrl+K / ⌘K and the real keys', () => {
    const keys = KEYBOARD_SHORTCUTS.map(shortcut => shortcut.keys);
    expect(keys.some(key => key.includes('Ctrl+K') && key.includes('⌘K'))).toBe(true);
    expect(keys).toContain('↑ / ↓');
    expect(keys).toContain('Enter');
    expect(keys).toContain('Esc');
    for (const shortcut of KEYBOARD_SHORTCUTS) {
      expect(shortcut.action.trim()).not.toBe('');
    }
  });

  it('defines each glossary term exactly once, with a real definition', () => {
    const terms = GLOSSARY.map(entry => entry.term);
    expect(new Set(terms).size).toBe(terms.length);
    for (const entry of GLOSSARY) {
      expect(entry.meaning.trim(), entry.term).not.toBe('');
      expect(entry.meaning.length, entry.term).toBeGreaterThan(30);
    }
  });

  it('answers every FAQ question with at least one paragraph', () => {
    const questions = FAQ.map(entry => entry.question);
    expect(new Set(questions).size).toBe(questions.length);
    for (const entry of FAQ) {
      expect(entry.question.trim().endsWith('?'), entry.question).toBe(true);
      expect(entry.answer.length, entry.question).toBeGreaterThan(0);
      for (const paragraph of entry.answer) {
        expect(paragraph.trim(), entry.question).not.toBe('');
      }
    }
  });

  it('never overclaims completeness anywhere in the help copy', () => {
    const everything = JSON.stringify({ HELP_TOPICS, GLOSSARY, FAQ, KEYBOARD_SHORTCUTS });
    for (const phrase of OVERCLAIMING_PHRASES) {
      const pattern = new RegExp(`\\b${phrase}\\b`, 'i');
      expect(pattern.test(everything), `help copy must not claim "${phrase}"`).toBe(false);
    }
  });
});
