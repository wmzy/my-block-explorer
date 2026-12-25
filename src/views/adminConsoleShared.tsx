import { css } from '@linaria/core';
import type { ReactNode } from 'react';
import { Alert } from 'haze-ui';

import { Card } from '@/components/ui/Card';
import { BackendOfflineState } from '@/components/ui/ErrorState';
import { rateLimitWaitSeconds } from '@/util/adminGate';
import { ApiError } from '@/util/apiError';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { t, useLocale } from '@/i18n';

const gateCard = css`
  max-width: 640px;
`;

const gateBody = css`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--haze-space-2);
`;

export const gateText = css`
  margin: 0;
  line-height: var(--haze-leading-relaxed);
`;

export function AdminGateCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className={gateCard}>
      <Alert variant="warning">
        <div className={gateBody}>
          <strong>{title}</strong>
          {children}
        </div>
      </Alert>
    </Card>
  );
}

export function AdminErrorNotice({
  error,
  onRetryConnection,
  retryConnectionPending,
  rateCopy,
  fallbackCopy,
}: {
  error: unknown;
  onRetryConnection: () => void;
  retryConnectionPending: boolean;
  rateCopy: string;
  fallbackCopy: string;
}) {
  useLocale();
  if (isBackendUnreachable(error)) {
    return (
      <BackendOfflineState
        onRetryConnection={onRetryConnection}
        retryConnectionPending={retryConnectionPending}
      />
    );
  }
  if (error instanceof ApiError && error.status === 429) {
    const wait = rateLimitWaitSeconds(error);
    return (
      <Alert variant="warning">
        {t('adminConsole.rateLimited', {
          rateCopy,
          retry: wait !== null ? t('adminConsole.retryIn', { seconds: wait }) : error.message,
        })}
      </Alert>
    );
  }
  return <Alert variant="danger">{errorMessage(error, fallbackCopy)}</Alert>;
}
