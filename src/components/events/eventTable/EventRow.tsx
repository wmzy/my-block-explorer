import React from 'react';
import { cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { monoStyle } from '@/components/ui/DataTable';
import { formatDateTime } from '@/util/format';
import { CopyButton } from '@/components/ui/CopyButton';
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

// The raw-log disclosure body rendered inside a row's expandable detail row.
// Every field comes straight from the indexed contract_events row and is
// nullable: a row whose raw fields are all absent (written before raw-log
// storage, or supplied via initialEvents) degrades to the honest "not
// stored" note — never an error and never a fabricated value.
function RawLogDisclosure({
  event,
  chainId,
  emitterFallback,
}: {
  event: EventData;
  chainId: number;
  // The table's own contract: the emitting address fallback for rows that
  // do not carry their own contractAddress field.
  emitterFallback: string;
}) {
  const topics = [event.topic0, event.topic1, event.topic2, event.topic3].flatMap((value, index) =>
    typeof value === 'string' && value !== '' ? [{ label: `topic${index}`, value }] : [],
  );
  const data = typeof event.data === 'string' && event.data !== '' ? event.data : null;
  // The indexer records 'Unknown' when a log did not decode against the ABI —
  // exactly the rows whose topic0 benefits from a signature lookup.
  const eventName = typeof event.eventName === 'string' ? event.eventName : '';
  const decodedNameKnown = eventName !== '' && eventName !== 'Unknown';
  const emitter =
    typeof event.contractAddress === 'string' && event.contractAddress !== ''
      ? event.contractAddress
      : emitterFallback;

  if (topics.length === 0 && data === null) {
    return <p className={rawLogNote}>Raw log not stored for this row</p>;
  }

  return (
    <div className={rawLogDisclosure} data-testid="raw-log-disclosure">
      <div className={rawLogMetaRow}>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>Block</span>{' '}
          <TypedLink to={`/chain/${chainId}/block/${event.blockNumber}`} className={rawLogLink}>
            {String(event.blockNumber)}
          </TypedLink>
        </span>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>Tx</span>{' '}
          <TypedLink
            to={`/chain/${chainId}/tx/${event.transactionHash}`}
            className={rawLogLink}
            title={event.transactionHash}
          >
            {formatTransactionHash(event.transactionHash)}
          </TypedLink>
        </span>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>Log index</span>{' '}
          {typeof event.logIndex === 'number' ? (
            event.logIndex
          ) : (
            <span className={notStoredValue}>not stored</span>
          )}
        </span>
        <span className={rawLogMetaItem}>
          <span className={rawLogMetaLabel}>Address</span>{' '}
          <span className={rawLogHexValue}>{emitter}</span>
          <CopyButton text={emitter} label="Copy address" className={rawLogCopyButton} />
        </span>
      </div>

      <div>
        <div className={rawLogSectionLabel}>Topics</div>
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
                    title={`Look up signature for ${topic.value}`}
                  >
                    Look up topic0
                  </TypedLink>
                ))}
            </div>
          ))
        ) : (
          <span className={notStoredValue}>not stored</span>
        )}
      </div>

      <div>
        <div className={rawLogSectionLabel}>Data</div>
        {data !== null ? (
          <div className={rawLogDataRow}>
            <pre className={rawLogPre} data-testid="raw-log-data">
              {data}
            </pre>
            <CopyButton text={data} label="Copy data" className={rawLogCopyButton} />
          </div>
        ) : (
          <span className={notStoredValue}>not stored</span>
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
  const toggleLabel = `Raw log for block ${event.blockNumber}${
    typeof event.logIndex === 'number' ? `, log index ${event.logIndex}` : ''
  }`;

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
            <svg
              className={cx(rawLogChevron, isExpanded && rawLogChevronExpanded)}
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </td>
        <td className={tableCell}>{event.blockNumber}</td>
        <td className={cx(tableCell, timestampCell)}>
          {formatDateTime(event.blockTimestamp)}
        </td>
        <td className={cx(tableCell, eventNameCell)}>
          {event.eventName}
          {event.isFinalized === false && <span className={unfinalizedBadge}>unfinalized</span>}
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
      {/* Lazy disclosure: the detail row only mounts while the
          row is expanded. */}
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
