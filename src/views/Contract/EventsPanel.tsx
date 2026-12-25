import { useState, useCallback } from 'react';
import { css } from '@linaria/core';
import type { AbiEvent } from 'viem';
import IndexingRangeManager from '@/components/events/IndexingRangeManager';
import EventStatistics from '@/components/events/EventStatistics';
import EventTable from '@/components/events/EventTable';
import { t, useLocale } from '@/i18n';

const dataSourceCaptionStyle = css`
  display: block;
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--haze-color-text-secondary);
`;

export function EventsPanel({
  chainId,
  contractAddress,
  abiEvents,
  creationBlock,
  abi,
}: {
  chainId: number;
  contractAddress: `0x${string}`;
  abiEvents: unknown[];
  creationBlock?: number;
  abi?: unknown[];
}) {
  useLocale();
  const [refreshKey, setRefreshKey] = useState(0);

  const handleEventsUpdated = useCallback(() => {
    setRefreshKey(k => k + 1);
  }, []);

  return (
    <>
      <span className={dataSourceCaptionStyle}>{t('contractEvents.dataSourceCaption')}</span>
      <IndexingRangeManager
        chainId={chainId}
        contractAddress={contractAddress}
        creationBlock={creationBlock}
        abi={abi}
        onRefresh={handleEventsUpdated}
      />
      <EventStatistics
        chainId={chainId}
        contractAddress={contractAddress}
        onRefresh={handleEventsUpdated}
        onEventsUpdated={handleEventsUpdated}
      />
      <EventTable
        chainId={chainId}
        contractAddress={contractAddress}
        abiEvents={abiEvents as AbiEvent[]}
        enableDynamicFiltering={true}
        refreshKey={refreshKey}
      />
    </>
  );
}
