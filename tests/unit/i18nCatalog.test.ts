import { describe, expect, it } from 'vitest';

import { enMessages, type MessageKey } from '@/i18n/catalog/en';
import { zhCNMessages } from '@/i18n/catalog/zh-CN';
import { formatMessage, pluralKey } from '@/i18n/locale';
import { getHelpContent } from '@/views/Help/helpContent';

const placeholderNames = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

describe('i18n catalogs', () => {
  const enKeys = Object.keys(enMessages).sort();
  const zhKeys = Object.keys(zhCNMessages).sort();

  it('zh-CN covers exactly the English key set', () => {
    expect(zhKeys).toEqual(enKeys);
  });

  it('has a non-empty, trimmed message for every key in both locales', () => {
    for (const key of enKeys as MessageKey[]) {
      expect(enMessages[key].trim().length, `en ${key}`).toBeGreaterThan(0);
      expect(enMessages[key], `en ${key} must not carry surrounding whitespace`).toBe(
        enMessages[key].trim(),
      );
      expect(zhCNMessages[key].trim().length, `zh-CN ${key}`).toBeGreaterThan(0);
      expect(zhCNMessages[key], `zh-CN ${key} must not carry surrounding whitespace`).toBe(
        zhCNMessages[key].trim(),
      );
    }
  });

  it('keeps the placeholder set identical in both locales', () => {
    for (const key of enKeys as MessageKey[]) {
      expect(placeholderNames(zhCNMessages[key]), key).toEqual(placeholderNames(enMessages[key]));
    }
  });

  it('pairs every plural .one key with an .other key in both catalogs', () => {
    const bases = new Set<string>();
    for (const key of enKeys) {
      if (key.endsWith('.one')) bases.add(key.slice(0, -'.one'.length));
      if (key.endsWith('.other')) bases.add(key.slice(0, -'.other'.length));
    }
    for (const base of bases) {
      expect(enKeys, `en ${base}.one`).toContain(`${base}.one`);
      expect(enKeys, `en ${base}.other`).toContain(`${base}.other`);
      expect(zhKeys, `zh-CN ${base}.one`).toContain(`${base}.one`);
      expect(zhKeys, `zh-CN ${base}.other`).toContain(`${base}.other`);
    }
  });
});

describe('long-form help content', () => {
  it('keeps every help topic non-empty in both locales', () => {
    const en = getHelpContent('en');
    const zh = getHelpContent('zh-CN');
    expect(zh.topics.map(topic => topic.slug)).toEqual(en.topics.map(topic => topic.slug));
    for (const content of [en, zh]) {
      expect(content.indexTitle.trim()).not.toBe('');
      expect(content.sectionDescription.trim()).not.toBe('');
      for (const topic of content.topics) {
        expect(topic.title.trim(), topic.slug).not.toBe('');
        expect(topic.summary.trim(), topic.slug).not.toBe('');
        expect(topic.where.trim(), topic.slug).not.toBe('');
        expect(topic.body.length, topic.slug).toBeGreaterThan(0);
        for (const paragraph of topic.body) {
          expect(paragraph.trim(), topic.slug).not.toBe('');
        }
      }
    }
  });
});

describe('formatMessage', () => {
  it('replaces named placeholders, including repeated ones', () => {
    expect(formatMessage('Block #{n} · {chain}', { n: 12, chain: 'Ethereum' })).toBe(
      'Block #12 · Ethereum',
    );
    expect(formatMessage('{a} then {a}', { a: 'x' })).toBe('x then x');
  });

  it('leaves unknown placeholders verbatim and tolerates no params', () => {
    expect(formatMessage('Block #{n}', undefined)).toBe('Block #{n}');
    expect(formatMessage('Block #{n}', { other: 'x' })).toBe('Block #{n}');
    expect(formatMessage('plain', {})).toBe('plain');
  });

  it('treats a present-but-empty param as a value (0 is a value too)', () => {
    expect(formatMessage('{count} blocks', { count: 0 })).toBe('0 blocks');
  });
});

describe('pluralKey', () => {
  it('picks .one for English singular and .other otherwise', () => {
    expect(pluralKey('blocks', 1, 'en')).toBe('blocks.one');
    expect(pluralKey('blocks', 0, 'en')).toBe('blocks.other');
    expect(pluralKey('blocks', 2, 'en')).toBe('blocks.other');
  });

  it('always picks .other for zh-CN', () => {
    expect(pluralKey('blocks', 1, 'zh-CN')).toBe('blocks.other');
  });
});
