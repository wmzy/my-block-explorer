import { css } from '@linaria/core';
import { NotFoundError } from '@native-router/core';
import { TypedLink, useMatched, useRouter } from '@native-router/react';

import TopNavigation from '@/components/TopNavigation';
import { Card, CardContent, CardTitle } from '@/components/ui/Card';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { useChainlessNav } from '@/views/chainNav';
import { findHelpTopic, relatedHelpTopics } from './helpContent';
import { sectionCardStyle, proseParagraph, proseLink } from './helpStyles';
import { t, useLocale } from '@/i18n';

const whereStyle = css`
  margin: var(--haze-space-3) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
`;

const factList = css`
  margin: var(--haze-space-5) 0 0;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-4);
`;

const factItem = css`
  display: grid;
  grid-template-columns: 230px minmax(0, 1fr);
  gap: var(--haze-space-3);
  align-items: start;

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--haze-space-1);
  }
`;

const factLabelStyle = css`
  margin: 0;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  word-break: break-word;
`;

const factDetailStyle = css`
  margin: 0;
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);
`;

const topicList = css`
  margin: var(--haze-space-5) 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
`;

const topicItem = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
`;

const topicTitleStyle = css`
  font-weight: var(--haze-weight-semibold);
  font-size: var(--haze-text-sm);
`;

const topicSummaryStyle = css`
  margin: 0;
  color: var(--haze-color-text-secondary);
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
`;

export default function HelpPage() {
  const locale = useLocale();
  const router = useRouter();
  const match = useMatched();
  const topic = findHelpTopic(match.params.topic, locale);

  const { navChainId, handleNavChainChange } = useChainlessNav();

  if (topic === undefined) {
    throw new NotFoundError(router.history.location.pathname);
  }

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer narrow>
        <PageHeader title={topic.title} chainInfo={topic.summary} />

        <Card className={sectionCardStyle}>
          <CardContent>
            {topic.body.map(paragraph => (
              <p key={paragraph.slice(0, 32)} className={proseParagraph}>
                {paragraph}
              </p>
            ))}
            <p className={whereStyle}>
              <strong>{t('help.page.where')}</strong> {topic.where}
            </p>
          </CardContent>
        </Card>

        {topic.quotes !== undefined && (
          <Card className={sectionCardStyle}>
            <CardContent>
              <CardTitle as="h2">{t('help.page.symptoms')}</CardTitle>
              <dl className={factList}>
                {topic.quotes.map(({ text, detail }) => (
                  <div key={text} className={factItem}>
                    <dt className={factLabelStyle}>{text}</dt>
                    <dd className={factDetailStyle}>{detail}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        )}

        {topic.table !== undefined && (
          <Card className={sectionCardStyle}>
            <CardContent>
              <CardTitle as="h2">{topic.table.title}</CardTitle>
              {topic.table.intro !== undefined && (
                <p className={proseParagraph}>{topic.table.intro}</p>
              )}
              <dl className={factList}>
                {topic.table.rows.map(({ label, detail }) => (
                  <div key={label} className={factItem}>
                    <dt className={factLabelStyle}>{label}</dt>
                    <dd className={factDetailStyle}>{detail}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        )}

        <Card className={sectionCardStyle}>
          <CardContent>
            <CardTitle as="h2">{t('help.page.otherTopics')}</CardTitle>
            <ul className={topicList}>
              {relatedHelpTopics(topic.slug, locale).map(other => (
                <li key={other.slug} className={topicItem}>
                  <TypedLink to={`/help/${other.slug}`} className={proseLink}>
                    <span className={topicTitleStyle}>{other.title}</span>
                  </TypedLink>
                  <p className={topicSummaryStyle}>{other.summary}</p>
                </li>
              ))}
            </ul>
            <p className={whereStyle}>
              <TypedLink to="/help" className={proseLink}>
                {t('help.page.allTopics')}
              </TypedLink>
            </p>
          </CardContent>
        </Card>
      </PageContainer>
    </>
  );
}
