import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/Badge';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import type { TokenClassification } from '@/services/tokenClassification';
import { formatRawUnits } from '@/util/format';

export function TokenStandardBadge({
  isErc20,
  className,
}: {
  isErc20: boolean;
  className?: string;
}) {
  return (
    <Badge
      variant={isErc20 ? 'success' : 'warning'}
      size="sm"
      {...(className === undefined ? {} : { className })}
    >
      {isErc20 ? 'ERC-20' : 'Token (standard unknown — possibly ERC-721)'}
    </Badge>
  );
}

export function TokenFactsRows({
  classification,
  children,
  supplyNote,
}: {
  classification: TokenClassification;
  children?: ReactNode;
  supplyNote?: ReactNode;
}) {
  const { name, symbol, decimals, totalSupply } = classification;
  return (
    <InfoGrid>
      {name !== null && <InfoItem label="Name">{name}</InfoItem>}
      {symbol !== null && <InfoItem label="Symbol">{symbol}</InfoItem>}
      {decimals !== null && <InfoItem label="Decimals">{decimals}</InfoItem>}
      {children}
      {totalSupply !== null && (
        <InfoItem label="Total Supply">
          {formatRawUnits(totalSupply, decimals)}
          {decimals === null &&
            (supplyNote ?? <span> (raw base units — decimals unknown)</span>)}
        </InfoItem>
      )}
    </InfoGrid>
  );
}
