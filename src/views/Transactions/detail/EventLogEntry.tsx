import type { Abi } from 'viem';

import { CopyableHash } from '@/components/ui/CopyableHash';
import { linkStyle } from '@/components/ui/DataTable';

import type { SignatureOutcome } from '@/services/signatures';
import type { RpcLogEntry } from '@/util/blockRpcData';

import { ResolvedSignatureName } from './ResolvedSignatureName';
import { decodeLogSignature } from './logSignature';
import { logEntryStyle, logHeaderStyle, logRawStyle, topicLinkArrowStyle } from './styles';

// One receipt log: numbered entry, emitter address link, and either the
// ABI-decoded event signature (when the emitter is the called contract and
// its ABI is known) or the raw topics + data fallback. A log emitter is by
// definition a contract, so the address targets the contract view; the raw
// fallback links topic0 to the openchain signature database — the standard
// lookup for an unknown event selector — and may lead with the signature
// name the backend's openchain cache resolved for that topic0.
export function EventLogEntry({
  log,
  index,
  chainId,
  toAddress,
  abi,
  resolvedEvent,
}: {
  log: RpcLogEntry;
  index: number;
  chainId: number;
  toAddress: string;
  abi: Abi | null;
  /** Openchain outcome for this log's topic0; undefined while loading. */
  resolvedEvent: SignatureOutcome | undefined;
}) {
  const decoded = decodeLogSignature(log, abi, toAddress);

  return (
    <div className={logEntryStyle}>
      <div className={logHeaderStyle}>
        <span>
          Log #{index + 1}
          {log.logIndex !== undefined ? ` (index ${log.logIndex})` : ''}
        </span>
        <CopyableHash value={log.address} href={`/chain/${chainId}/contract/${log.address}`} />
      </div>
      {decoded !== null ? (
        <div className={logRawStyle}>{decoded}</div>
      ) : (
        <div className={logRawStyle}>
          {log.topics.length > 0 && (
            <>
              <ResolvedSignatureName outcome={resolvedEvent} />
              {'\n'}
              <a
                className={linkStyle}
                href={`https://openchain.xyz/signatures?query=${log.topics[0]}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {log.topics[0]}
                <span className={topicLinkArrowStyle}>↗</span>
              </a>
            </>
          )}
          {log.topics.length > 1 ? `\n${log.topics.slice(1).join('\n')}` : ''}
          {`\n${log.data}`}
        </div>
      )}
    </div>
  );
}
