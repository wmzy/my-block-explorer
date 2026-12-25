import React from 'react';
import { ChevronIcon } from '@/components/ui/ChevronIcon';
import { cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { monoStyle } from '@/components/ui/DataTable';
import { formatDateTime } from '@/util/format';
import { CopyButton } from '@/components/ui/CopyButton';
import { t, useLocale } from '@/i18n';
import {
  eventNameCell,
  tableCell,
  timestampCell,
  unfinalizedBadge,
  valueCell,
} from './styles/tableChrome';
import {
  notStoredValue,
  rawLogChevron,
  rawLogChevronExpanded,
  rawLogChip,
  rawLogCopyButton,
  rawLogDataRow,
  rawLogDisclosure,
  rawLogHexValue,
  rawLogLink,
  rawLogLookupChip,
  rawLogMetaItem,
  rawLogMetaLabel,
  rawLogMetaRow,
  rawLogNote,
  rawLogPre,
  rawLogRowCell,
  rawLogSectionLabel,
  rawLogToggleCell,
  rawLogToggleButton,
  rawLogTopicLabel,
  rawLogTopicRow,
} from './styles/rawLog';
import { formatAddressCell, formatEthCell, formatTransactionHash } from './cellFormatters';
import type { EventData, EventRowProps } from './types';

function RawLogDisclosure({
  event,
  chainId,
  emitterFallback,
}: {
  event: EventData;
  chainId: number;
  emitterFallback: string;
}) {
  useLocale();
  const topics = [event.topic0, event.topic1, event.topic2, event.topic3].flatMap((value, index) =>
    typeof value === 'string' && value !== '' ? [{ label: `topic${index}`, value }] : [],
  );
  const data = typeof event.data === 'string' && event.data !== '' ? event.data : null;
  const eventName = typeof event.eventName === 'string' ? event.eventName : '';
  const decodedNameKnown = eventName !== '' && eventName !== 'Unknown';
  const emitter =
    typeof event.contractAddress === 'string' && event.contractAddress !== ''
      ? event.contractAddress
      : emitterFallback;

  if (topics.length === 0 && data === null) {
    return <p className={rawLogNote}>{t('contractEvents.row.rawLogNotStored')}</p>;
  }

  return (
    <div className={rawLogDisclosure} data-testid="raw-log-disclosure">
      <div className={rawLogMetaRow}>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>{t('contractEvents.row.block')}</span>{' '}
          <TypedLink to={`/chain/${chainId}/block/${event.blockNumber}`} className={rawLogLink}>
            {String(event.blockNumber)}
          </TypedLink>
        </span>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>{t('contractEvents.row.tx')}</span>{' '}
          <TypedLink
            to={`/chain/${chainId}/tx/${event.transactionHash}`}
            className={rawLogLink}
            title={event.transactionHash}
          >
            {formatTransactionHash(event.transactionHash)}
          </TypedLink>
        </span>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>{t('contractEvents.row.logIndex')}</span>{' '}
          {typeof event.logIndex === 'number' ? (
            event.logIndex
          ) : (
            <span className={notStoredValue}>{t('contractEvents.row.notStored')}</span>
          )}
        </span>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>{t('contractEvents.row.address')}</span>{' '}
          <span className={rawLogHexValue}>{emitter}</span>
          <CopyButton
            text={emitter}
            label={t('contractEvents.row.copyAddress')}
            className={rawLogCopyButton}
          />
        </span>
      </div>

      <div>
        <div className={rawLogSectionLabel}>{t('contractEvents.row.topics')}</div>
        {topics.length > 0 ? (
          topics.map(topic => (
            <div key={topic.label} className={rawLogTopicRow}>
              <span className={rawLogTopicLabel}>{topic.label}</span>
              <span className={rawLogHexValue}>{topic.value}</span>
              {topic.label === 'topic0' &&
                (decodedNameKnown ? (
                  <span className={rawLogChip}>{eventName}</span>
                ) : (
                  <TypedLink
                    to="/signatures"
                    search={{ q: topic.value }}
                    className={rawLogLookupChip}
                    title={t('contractEvents.row.lookupSignatureTitle', {
                      topic: topic.value,
                    })}
                  >
                    {t('contractEvents.row.lookupTopic0')}
                  </TypedLink>
                ))}
            </div>
          ))
        ) : (
          <span className={notStoredValue}>{t('contractEvents.row.notStored')}</span>
        )}
      </div>

      <div>
        <div className={rawLogSectionLabel}>{t('contractEvents.row.data')}</div>
        {data !== null ? (
          <div className={rawLogDataRow}>
            <pre className={rawLogPre} data-testid="raw-log-data">
              {data}
            </pre>
            <CopyButton
              text={data}
              label={t('contractEvents.row.copyData')}
              className={rawLogCopyButton}
            />
          </div>
        ) : (
          <span className={notStoredValue}>{t('contractEvents.row.notStored')}</span>
        )}
      </div>
    </div>
  );
}

export const EventRow = React.memo(({
  event,
  rowKey,
  chainId,
  emitterFallback,
  isExpanded,
  onToggle,
}: EventRowProps) => {
  useLocale();
  const toggleLabel =
    typeof event.logIndex === 'number'
      ? t('contractEvents.row.toggleLabelWithLogIndex', {
          block: event.blockNumber,
          logIndex: event.logIndex,
        })
      : t('contractEvents.row.toggleLabel', { block: event.blockNumber });

  return (
    <React.Fragment>
      <tr>
        <td className={rawLogToggleCell}>
          <button
            type="button"
            className={rawLogToggleButton}
            aria-expanded={isExpanded}
            aria-label={toggleLabel}
            title={toggleLabel}
            onClick={() => onToggle(rowKey)}
          >
            <ChevronIcon className={cx(rawLogChevron, isExpanded && rawLogChevronExpanded)} />
          </button>
        </td>
        <td className={tableCell}>{event.blockNumber}</td>
        <td className={cx(tableCell, timestampCell)}>
          {formatDateTime(event.blockTimestamp)}
        </td>
        <td className={cx(tableCell, eventNameCell)}>
          {event.eventName}
          {event.isFinalized === false && (
            <span className={unfinalizedBadge}>{t('contractEvents.row.unfinalized')}</span>
          )}
        </td>
        <td className={cx(tableCell, monoStyle)}>
          {event.from ? (
            <a
              href={`/chain/${chainId}/address/${event.from}`}
              style={{ color: 'var(--haze-color-primary)', textDecoration: 'none' }}
            >
              {formatAddressCell(event.from)}
            </a>
          ) : (
            'N/A'
          )}
        </td>
        <td className={cx(tableCell, monoStyle)}>
          {event.to ? (
            <a
              href={`/chain/${chainId}/address/${event.to}`}
              style={{ color: 'var(--haze-color-primary)', textDecoration: 'none' }}
            >
              {formatAddressCell(event.to)}
            </a>
          ) : (
            'N/A'
          )}
        </td>
        <td className={cx(tableCell, valueCell)}>{formatEthCell(event.value)}</td>
        <td className={cx(tableCell, monoStyle)}>
          <a
            href={`/chain/${chainId}/tx/${event.transactionHash}`}
            style={{ color: 'var(--haze-color-primary)', textDecoration: 'none' }}
          >
            {formatTransactionHash(event.transactionHash)}
          </a>
        </td>
      </tr>
      {isExpanded && (
        <tr>
          <td colSpan={8} className={rawLogRowCell}>
            <RawLogDisclosure event={event} chainId={chainId} emitterFallback={emitterFallback} />
          </td>
        </tr>
      )}
    </React.Fragment>
  );
});
