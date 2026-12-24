import { css } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { t, useLocale } from '@/i18n';

const container = css`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 400px;
  text-align: center;
`;

const content = css`
  max-width: 500px;
  width: 100%;
`;

const errorCode = css`
  font-size: 72px;
  font-weight: var(--haze-weight-bold);
  color: var(--haze-color-primary);
  margin: 0;
  line-height: 1;
`;

const title = css`
  font-size: var(--haze-text-2xl);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  margin: var(--haze-space-4) 0 var(--haze-space-2) 0;
`;

const description = css`
  color: var(--haze-color-text-secondary);
  margin: 0 0 var(--haze-space-8) 0;
  line-height: var(--haze-leading-relaxed);
`;

const actions = css`
  display: flex;
  gap: var(--haze-space-4);
  justify-content: center;
  flex-wrap: wrap;

  a {
    text-decoration: none;
  }
`;

export default function NotFound() {
  useLocale();
  return (
    <div className={container}>
      <Card className={content}>
        <CardContent>
          <div className={errorCode}>404</div>
          <h1 className={title}>{t('notFound.title')}</h1>
          <p className={description}>{t('notFound.description')}</p>

          <div className={actions}>
            <TypedLink to="/">
              <Button variant="primary">{t('notFound.goHome')}</Button>
            </TypedLink>
            <TypedLink to="/search">
              <Button variant="outline">{t('notFound.search')}</Button>
            </TypedLink>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
