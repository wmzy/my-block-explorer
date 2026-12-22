import type React from 'react';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { isAddressShape } from '@/util/address';
import { truncateMiddle } from '@/util/format';

export function isAddress(value: unknown): boolean {
  return typeof value === 'string' && isAddressShape(value);
}

// address, address[] or a fixed-size address[N] (N >= 1, no leading zero).
export function isAddressType(type: string): boolean {
  return type === 'address' || type === 'address[]' || /^address\[[1-9]\d*\]$/.test(type);
}

type FormatOptions = {
  chainId: number;
  outputs: ReadonlyArray<{ name: string; type: string }>;
  truncateLength?: number;
};

function getAddressHref(chainId: number, address: string): string {
  return `/chain/${chainId}/address/${address}`;
}

function renderAddressList(
  chainId: number,
  values: readonly unknown[],
  truncateLength: number,
): React.ReactNode {
  return (
    <span>
      [
      {values.map((item, idx) => {
        const value = typeof item === 'bigint' ? item.toString() : String(item);
        const truncated = truncateMiddle(value, truncateLength, truncateLength);
        return (
          <span key={idx}>
            {idx > 0 && ', '}
            <CopyableHash
              value={value}
              truncated={truncated}
              href={getAddressHref(chainId, value)}
            />
          </span>
        );
      })}
      ]
    </span>
  );
}

export function formatResultWithLinks(result: unknown, options: FormatOptions): React.ReactNode {
  const { chainId, outputs, truncateLength = 8 } = options;

  if (result === null || result === undefined) {
    return String(result);
  }

  if (typeof result === 'bigint') {
    return result.toString();
  }

  if (typeof result === 'string' && isAddress(result)) {
    const truncated = truncateMiddle(result, truncateLength, truncateLength);
    const href = getAddressHref(chainId, result);
    return <CopyableHash value={result} truncated={truncated} href={href} />;
  }

  if (Array.isArray(result)) {
    if (result.length > 0 && typeof result[0] === 'string' && isAddress(result[0])) {
      return renderAddressList(chainId, result, truncateLength);
    }
    return String(result);
  }

  if (typeof result === 'object' && result !== null) {
    const formattedFields: React.ReactNode[] = [];
    const entries = Object.entries(result);

    for (const [key, value] of entries) {
      const outputDef = outputs.find(o => o.name === key);
      const valueAsString = typeof value === 'bigint' ? value.toString() : String(value);

      if (
        outputDef &&
        isAddressType(outputDef.type) &&
        typeof value === 'string' &&
        isAddress(value)
      ) {
        const truncated = truncateMiddle(value, truncateLength, truncateLength);
        const href = getAddressHref(chainId, value);
        formattedFields.push(
          <span key={key}>
            {key}: <CopyableHash value={value} truncated={truncated} href={href} />
          </span>,
        );
      } else if (outputDef && isAddressType(outputDef.type) && Array.isArray(value)) {
        formattedFields.push(
          <span key={key}>
            {key}: {renderAddressList(chainId, value, truncateLength)}
          </span>,
        );
      } else {
        formattedFields.push(<span key={key}>{valueAsString}</span>);
      }
    }

    return <>{formattedFields}</>;
  }

  return String(result);
}
