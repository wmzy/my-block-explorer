import { css } from '@linaria/core';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { Card, CardContent, CardTitle } from '@/components/ui/Card';
import {
  COVERAGE_GLYPHS,
  coverageWord,
  type CoverageLevel,
} from '@/components/ui/CoverageBadge';
import { t, useLocale } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';

type LevelLegend = {
  readonly level: CoverageLevel;
  readonly definitionKey: MessageKey;
  readonly exampleKey: MessageKey;
};

const LEVELS: readonly LevelLegend[] = [
  {
    level: 'live',
    definitionKey: 'coverage.legend.definition.live',
    exampleKey: 'coverage.legend.example.live',
  },
  {
    level: 'cached-immutable',
    definitionKey: 'coverage.legend.definition.cachedImmutable',
    exampleKey: 'coverage.legend.example.cachedImmutable',
  },
  {
    level: 'discovered',
    definitionKey: 'coverage.legend.definition.discovered',
    exampleKey: 'coverage.legend.example.discovered',
  },
  {
    level: 'sampled',
    definitionKey: 'coverage.legend.definition.sampled',
    exampleKey: 'coverage.legend.example.sampled',
  },
  {
    level: 'partial',
    definitionKey: 'coverage.legend.definition.partial',
    exampleKey: 'coverage.legend.example.partial',
  },
  {
    level: 'unavailable',
    definitionKey: 'coverage.legend.definition.unavailable',
    exampleKey: 'coverage.legend.example.unavailable',
  },
];

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

const sectionCardStyle = css`
  margin-bottom: var(--haze-space-6);
`;

const introStyle = css`
  margin: 0;
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);
`;

const levelListStyle = css`
  list-style: none;
  margin: var(--haze-space-5) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-5);
`;

const levelItemStyle = css`
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: var(--haze-space-3);
  align-items: start;

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--haze-space-1);
  }
`;

const levelTermStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
`;

const glyphStyle = css`
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  color: var(--haze-color-text-secondary);
`;

const definitionStyle = css`
  margin: 0;
  color: var(--haze-color-text);
  line-height: var(--haze-leading-relaxed);
`;

const exampleStyle = css`
  margin: var(--haze-space-1) 0 0;
  color: var(--haze-color-text-muted);
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
`;

const paragraphStyle = css`
  margin: var(--haze-space-3) 0 0;
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);

  &:first-of-type {
    margin-top: 0;
  }
`;

export default function CoverageLegend() {
  useLocale();
  return (
    <PageContainer narrow>
      <PageHeader
        title={t('coverage.legend.title')}
        chainInfo={t('coverage.legend.subtitle')}
      />

      <Card className={sectionCardStyle}>
        <CardContent>
          <CardTitle as="h2">{t('coverage.legend.sixLevels')}</CardTitle>
          <p className={introStyle}>{t('coverage.legend.intro')}</p>
          <ul className={levelListStyle}>
            {LEVELS.map(({ level, definitionKey, exampleKey }) => (
              <li key={level} className={levelItemStyle} data-level={level}>
                <div className={levelTermStyle}>
                  <span className={glyphStyle} aria-hidden="true">
                    {COVERAGE_GLYPHS[level]}
                  </span>
                  {capitalized(coverageWord(level))}
                </div>
                <div>
                  <p className={definitionStyle}>{t(definitionKey)}</p>
                  <p className={exampleStyle}>
                    {t('coverage.legend.examplePrefix', { example: t(exampleKey) })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className={sectionCardStyle}>
        <CardContent>
          <CardTitle as="h2">{t('coverage.legend.whyTitle')}</CardTitle>
          <p className={paragraphStyle}>{t('coverage.legend.why1')}</p>
          <p className={paragraphStyle}>{t('coverage.legend.why2')}</p>
          <p className={paragraphStyle}>{t('coverage.legend.why3')}</p>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
