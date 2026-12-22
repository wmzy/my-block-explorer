import { css } from '@linaria/core';
import { TypedLink } from '@native-router/react';

import TopNavigation from '@/components/TopNavigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { useChainlessNav } from '@/views/chainNav';
import {
  FAQ,
  GLOSSARY,
  HELP_INDEX_SUBTITLE,
  HELP_INDEX_TITLE,
  HELP_TOPICS,
  KEYBOARD_SHORTCUTS,
} from './helpContent';
import { sectionCardStyle, proseParagraph, proseLink } from './helpStyles';

const topicGrid = css`
  list-style: none;
  margin: var(--haze-space-5) 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
  gap: var(--haze-space-4);
  align-items: stretch;
`;

const topicCard = css`
  display: flex;
  flex-direction: column;
  height: 100%;
`;

const topicBody = css`
  flex: 1;
`;

const topicLink = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-primary);
  text-decoration: none;
`;

const definitionList = css`
  margin: var(--haze-space-5) 0 0;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-4);
`;

const definitionItem = css`
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  gap: var(--haze-space-3);
  align-items: start;

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--haze-space-1);
  }
`;

const termStyle = css`
  margin: 0;
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-word;
`;

const meaningStyle = css`
  margin: 0;
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);
`;

const shortcutList = css`
  margin: var(--haze-space-5) 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
`;

const shortcutItem = css`
  display: grid;
  grid-template-columns: 190px minmax(0, 1fr);
  gap: var(--haze-space-3);
  align-items: start;

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--haze-space-1);
  }
`;

const keysStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
`;

const faqList = css`
  margin: var(--haze-space-5) 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-5);
`;

const questionStyle = css`
  margin: 0 0 var(--haze-space-1) 0;
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
`;

const answerStyle = css`
  margin: 0;
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);

  & + & {
    margin-top: var(--haze-space-2);
  }
`;

const pointerList = css`
  margin: var(--haze-space-5) 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
`;

export default function Help() {
  const { navChainId, handleNavChainChange } = useChainlessNav();

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader title={HELP_INDEX_TITLE} chainInfo={HELP_INDEX_SUBTITLE} />

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">Topics</CardTitle>
            <p className={proseParagraph}>
              Each topic is its own page, so a specific answer can be linked on its own. Start at the
              one that matches the question you arrived with.
            </p>
            <ul className={topicGrid}>
              {HELP_TOPICS.map(topic => (
                <li key={topic.slug}>
                  <Card className={topicCard}>
                    <CardHeader>
                      <CardTitle>{topic.title}</CardTitle>
                    </CardHeader>
                    <CardContent className={topicBody}>
                      <p className={proseParagraph}>{topic.summary}</p>
                      <p className={proseParagraph}>
                        <TypedLink to={`/help/${topic.slug}`} className={topicLink}>
                          Read &rarr;
                        </TypedLink>
                      </p>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">Keyboard shortcuts</CardTitle>
            <ul className={shortcutList}>
              {KEYBOARD_SHORTCUTS.map(({ keys, action }) => (
                <li key={`${keys}-${action}`} className={shortcutItem}>
                  <span className={keysStyle}>{keys}</span>
                  <p className={meaningStyle}>{action}</p>
                </li>
              ))}
            </ul>
            <p className={proseParagraph}>
              The command palette is hidden on narrow screens. The{' '}
              <TypedLink to="/tools" className={proseLink}>
                Tools page
              </TypedLink>{' '}
              lists the same destinations as cards you can tap.
            </p>
          </CardContent>
        </Card>

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">Glossary</CardTitle>
            <dl className={definitionList}>
              {GLOSSARY.map(({ term, meaning }) => (
                <div key={term} className={definitionItem}>
                  <dt className={termStyle}>{term}</dt>
                  <dd className={meaningStyle}>{meaning}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">Frequently asked</CardTitle>
            <ul className={faqList}>
              {FAQ.map(({ question, answer }) => (
                <li key={question}>
                  <h3 className={questionStyle}>{question}</h3>
                  {answer.map(paragraph => (
                    <p key={paragraph} className={answerStyle}>
                      {paragraph}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">Two explainers that live elsewhere</CardTitle>
            <ul className={pointerList}>
              <li className={answerStyle}>
                <TypedLink to="/about/coverage" className={proseLink}>
                  Data coverage
                </TypedLink>{' '}
                &mdash; what each coverage badge level means, and why a number here can be smaller
                than a full indexer&rsquo;s.
              </li>
              <li className={answerStyle}>
                <TypedLink to="/tools" className={proseLink}>
                  Tools
                </TypedLink>{' '}
                &mdash; every tool in one page: chain pages, search, signatures, the SQL console, Ops
                and backup &amp; restore.
              </li>
              <li className={answerStyle}>
                The full documentation (install, configuration, API reference, deployment) lives in
                the repository&rsquo;s <span>docs/</span> directory, linked from the README.
              </li>
            </ul>
          </CardContent>
        </Card>
      </PageContainer>
    </>
  );
}
