import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, View, createRoutes } from '@native-router/react';

import Help from '@/views/Help';
import HelpPage from '@/views/Help/HelpPage';
import { getHelpContent } from '@/views/Help/helpContent';
import { deriveDocumentTitle, deriveMetaDescription } from '@/views';
import { setLocale } from '@/i18n/locale';

vi.mock('@/components/TopNavigation', () => ({
  default: () => <nav data-testid="top-nav" />,
}));

const NotFoundStub = () => <div data-testid="not-found">404</div>;
const Stub = () => <div data-testid="stub" />;

const routes = createRoutes([
  { path: '/help', component: () => Help },
  { path: '/help/:topic', component: () => HelpPage },
  { path: '/about/coverage', component: () => Stub },
  { path: '/tools', component: () => Stub },
]);

const renderAt = async (path: string) => {
  const result = render(
    <MemoryRouter routes={routes} initialEntries={[path]} notFound={() => <NotFoundStub />}>
      <View />
    </MemoryRouter>,
  );
  await waitFor(() => expect(result.container.textContent?.trim()).not.toBe(''));
  return result;
};

describe('i18n W6 help content', () => {
  it('has a complete, translated zh-CN copy mirroring the English structure', () => {
    const en = getHelpContent('en');
    const zh = getHelpContent('zh-CN');

    expect(zh.indexTitle.trim()).not.toBe('');
    expect(zh.indexSubtitle.trim()).not.toBe('');
    expect(zh.sectionDescription.trim()).not.toBe('');
    expect(zh.topics.map(topic => topic.slug)).toEqual(en.topics.map(topic => topic.slug));
    expect(zh.shortcuts).toHaveLength(en.shortcuts.length);
    expect(zh.glossary).toHaveLength(en.glossary.length);
    expect(zh.faq).toHaveLength(en.faq.length);

    for (const [index, topic] of zh.topics.entries()) {
      const source = en.topics[index];
      expect(topic.title.trim(), topic.slug).not.toBe('');
      expect(topic.summary.trim(), topic.slug).not.toBe('');
      expect(topic.where.trim(), topic.slug).not.toBe('');
      expect(topic.title, topic.slug).not.toBe(source.title);
      expect(topic.body, topic.slug).toHaveLength(source.body.length);
      for (const paragraph of topic.body) {
        expect(paragraph.trim(), topic.slug).not.toBe('');
      }
      expect(new Set(topic.body.map(paragraph => paragraph.slice(0, 24))).size).toBe(
        topic.body.length,
      );
      expect(topic.quotes?.length ?? 0, topic.slug).toBe(source.quotes?.length ?? 0);
      for (const quote of topic.quotes ?? []) {
        expect(quote.text.trim()).not.toBe('');
        expect(quote.detail.trim()).not.toBe('');
      }
      expect(topic.table !== undefined, topic.slug).toBe(source.table !== undefined);
      if (topic.table !== undefined && source.table !== undefined) {
        expect(topic.table.title.trim()).not.toBe('');
        expect(topic.table.rows).toHaveLength(source.table.rows.length);
        for (const row of topic.table.rows) {
          expect(row.label.trim()).not.toBe('');
          expect(row.detail.trim()).not.toBe('');
        }
      }
    }

    for (const shortcut of zh.shortcuts) {
      expect(shortcut.action.trim()).not.toBe('');
    }
    for (const entry of zh.glossary) {
      expect(entry.term.trim()).not.toBe('');
      expect(entry.meaning.trim()).not.toBe('');
    }
    for (const entry of zh.faq) {
      expect(entry.question.trim()).not.toBe('');
      expect(entry.answer.length).toBeGreaterThan(0);
      for (const paragraph of entry.answer) expect(paragraph.trim()).not.toBe('');
    }
  });

  it('renders the Help index in Chinese and switches live', async () => {
    await renderAt('/help');

    expect(await screen.findByRole('heading', { level: 1, name: 'Help' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Troubleshooting' })).toBeInTheDocument();
    expect(screen.getByText('Open the command palette')).toBeInTheDocument();
    expect(screen.getByText('Do I need the backend?')).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { level: 1, name: '帮助' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '故障排查' })).toBeInTheDocument();
    expect(screen.getByText('打开命令面板')).toBeInTheDocument();
    expect(screen.getByText('后端（Backend）')).toBeInTheDocument();
    expect(screen.getByText('我需要后端吗？')).toBeInTheDocument();
    expect(screen.queryByText('Open the command palette')).not.toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByRole('heading', { level: 1, name: 'Help' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Troubleshooting' })).toBeInTheDocument();
  });

  it('renders a Help topic page in Chinese and switches live', async () => {
    setLocale('zh-CN');
    await renderAt('/help/troubleshooting');

    expect(
      screen.getByRole('heading', { level: 1, name: '故障排查' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/以下症状是本浏览器错误路径会暴露的那些/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '症状原文' })).toBeInTheDocument();
    expect(
      screen.getByText('block range too large / results exceed limit'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '/api/health 的应答字段' }),
    ).toBeInTheDocument();
    expect(screen.getByText('在哪里找到它：')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '其他主题' })).toBeInTheDocument();
    expect(screen.getByText('快速入门')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(
      screen.getByRole('heading', { level: 1, name: 'Troubleshooting' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Symptoms, verbatim' })).toBeInTheDocument();
  });

  it('localizes the topic page from an English start and derives help meta', async () => {
    await renderAt('/help/contracts');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Contracts & interacting' }),
    ).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(
      screen.getByRole('heading', { level: 1, name: '合约与交互' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/合约页面有五个标签页/)).toBeInTheDocument();

    const zhContent = getHelpContent('zh-CN');
    const contracts = zhContent.topics.find(topic => topic.slug === 'contracts');
    expect(deriveDocumentTitle('/help/contracts', '', 'zh-CN')).toBe(
      '合约与交互 — My Block Explorer',
    );
    expect(deriveMetaDescription('/help/contracts', '', 'zh-CN')).toBe(contracts?.summary);
    expect(deriveMetaDescription('/help', '', 'zh-CN')).toBe(zhContent.sectionDescription);
    expect(deriveMetaDescription('/help/nope', '', 'zh-CN')).toBe(
      zhContent.sectionDescription,
    );
  });
});
