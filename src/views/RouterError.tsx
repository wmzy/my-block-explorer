import { css } from '@linaria/core';
import { Title } from 'haze-ui';
import { TypedLink, useMatched } from '@native-router/react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { BackendOfflineState } from '@/components/ui/ErrorState';
import { useReconnectRefetch } from '@/util/useReconnectRefetch';
import { ApiError } from '@/util/apiError';
import { isBackendUnreachable } from '@/util/http';
import { errorMessage } from '@/util/errorHandler';
import { getChainInfo, isChainSupported } from '@/config/chains';
import { readRememberedChainId } from '@/views/Home/Landing';
import { t, useLocale } from '@/i18n';

const page = css`
  max-width: 640px;
  margin: 10vh auto;
  padding: 0 16px;
`;

const message = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  word-break: break-all;
`;

function parseChainIdFromPath(pathname: string): number | undefined {
  const match = /\/chain\/(\d+)/.exec(pathname);
  const parsed = match !== null ? Number.parseInt(match[1], 10) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parseContractAddressFromPath(pathname: string): string | undefined {
  const match = /\/chain\/\d+\/contract\/(0x[a-fA-F0-9]{40})/.exec(pathname);
  return match?.[1];
}

function isNotAContractError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 404 && error.code === 'not_a_contract';
}

export default function RouterError({ error }: { error: unknown }) {
  useLocale();
  const text = errorMessage(error);

  const { handleRetryConnection, retryingConnection } = useReconnectRefetch(() =>
    window.location.reload(),
  );

  const matched: ReturnType<typeof useMatched> | undefined = useMatched();
  const crashedPath = matched?.location.pathname ?? window.location.pathname;
  const crashedChainId = parseChainIdFromPath(crashedPath);
  const targetChainId =
    (crashedChainId !== undefined && isChainSupported(crashedChainId)
      ? crashedChainId
      : undefined) ??
      readRememberedChainId() ??
      1;
  const targetChainName = getChainInfo(targetChainId)?.name ?? 'Ethereum';

  if (isNotAContractError(error)) {
    const address = parseContractAddressFromPath(crashedPath);
    return (
      <div className={page}>
        <Card variant="outlined">
          <CardContent>
            <Title level={3}>{t('routerError.notAContract.title')}</Title>
            <p className={message}>{text}</p>
            <p>{t('routerError.notAContract.body', { chain: targetChainName })}</p>
            {address !== undefined && (
              <p>
                <TypedLink to={`/chain/${targetChainId}/address/${address}`}>
                  {t('routerError.notAContract.viewAsAddress')}
                </TypedLink>
              </p>
            )}
            <p>
              <TypedLink to={`/chain/${targetChainId}`}>
                {t('common.backToChain', { chain: targetChainName })}
              </TypedLink>
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isBackendUnreachable(error)) {
    return (
      <div className={page}>
        <Card variant="outlined">
          <CardContent>
            <BackendOfflineState
              onRetryConnection={() => void handleRetryConnection()}
              retryConnectionPending={retryingConnection}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={page}>
      <Card variant="outlined">
        <CardContent>
          <Title level={3}>{t('common.somethingWentWrong')}</Title>
          <p className={message}>{text}</p>
          <p>
            <Button onClick={() => window.location.reload()}>{t('common.tryAgain')}</Button>
          </p>
          <p>
            <TypedLink to={`/chain/${targetChainId}`}>
              {t('common.backToChain', { chain: targetChainName })}
            </TypedLink>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
