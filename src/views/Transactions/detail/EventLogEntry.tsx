import type { Abi } from 'viem';

import { CopyableHash } from '@/components/ui/CopyableHash';
import { linkStyle } from '@/components/ui/DataTable';

import type { SignatureOutcome } from '@/services/signatures';
import type { RpcLogEntry } from '@/util/blockRpcData';

import { ResolvedSignatureName } from './ResolvedSignatureName';
import { decodeLogSignature } from './logSignature';
import { logEntryStyle, logHeaderStyle, logRawStyle, topicLinkArrowStyle } from './styles';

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
