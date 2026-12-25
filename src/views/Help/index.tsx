import { css } from '@linaria/core';
import { TypedLink } from '@native-router/react';

import TopNavigation from '@/components/TopNavigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { useChainlessNav } from '@/views/chainNav';
import { getHelpContent } from './helpContent';
import { sectionCardStyle, proseParagraph, proseLink } from './helpStyles';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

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
  const locale = useLocale();
  const content = getHelpContent(locale);
  const { navChainId, handleNavChainChange } = useChainlessNav();

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader title={content.indexTitle} chainInfo={content.indexSubtitle} />

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">{t('help.topics.title')}</CardTitle>
            <p className={proseParagraph}>{t('help.topics.intro')}</p>
            <ul className={topicGrid}>
              {content.topics.map(topic => (
                <li key={topic.slug}>
                  <Card className={topicCard}>
                    <CardHeader>
                      <CardTitle>{topic.title}</CardTitle>
                    </CardHeader>
                    <CardContent className={topicBody}>
                      <p className={proseParagraph}>{topic.summary}</p>
                      <p className={proseParagraph}>
                        <TypedLink to={`/help/${topic.slug}`} className={topicLink}>
                          {t('help.topics.read')}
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
            <CardTitle as="h2">{t('help.shortcuts.title')}</CardTitle>
            <ul className={shortcutList}>
              {content.shortcuts.map(({ keys, action }) => (
                <li key={`${keys}-${action}`} className={shortcutItem}>
                  <span className={keysStyle}>{keys}</span>
                  <p className={meaningStyle}>{action}</p>
                </li>
              ))}
            </ul>
            <p className={proseParagraph}>
              {richMessage('help.shortcuts.note', {
                tools: (
                  <TypedLink to="/tools" className={proseLink}>
                    {t('help.shortcuts.toolsLink')}
                  </TypedLink>
                ),
              })}
            </p>
          </CardContent>
        </Card>

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">{t('help.glossary.title')}</CardTitle>
            <dl className={definitionList}>
              {content.glossary.map(({ term, meaning }) => (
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
            <CardTitle as="h2">{t('help.faq.title')}</CardTitle>
            <ul className={faqList}>
              {content.faq.map(({ question, answer }) => (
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
            <CardTitle as="h2">{t('help.elsewhere.title')}</CardTitle>
            <ul className={pointerList}>
              <li className={answerStyle}>
                {richMessage('help.elsewhere.coverage', {
                  title: (
                    <TypedLink to="/about/coverage" className={proseLink}>
                      {t('help.elsewhere.coverageTitle')}
                    </TypedLink>
                  ),
                })}
              </li>
              <li className={answerStyle}>
                {richMessage('help.elsewhere.tools', {
                  title: (
                    <TypedLink to="/tools" className={proseLink}>
                      {t('help.elsewhere.toolsTitle')}
                    </TypedLink>
                  ),
                })}
              </li>
              <li className={answerStyle}>
                {richMessage('help.elsewhere.docs', {
                  docs: <span>docs/</span>,
                })}
              </li>
            </ul>
          </CardContent>
        </Card>
      </PageContainer>
    </>
  );
}
