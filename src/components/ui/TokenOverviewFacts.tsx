// Shared Token Overview rendering: the standard badge and the facts rows
// used by BOTH the address page's compact card and the token lens page.
// The classification itself lives in services/tokenClassification.ts; this
// component only decides how the established facts are presented.
//
// Honest by construction: lines appear exactly when their probe responded;
// "ERC-20" is the classification's own claim; supply formats with the
// TOKEN's decimals, raw base units when decimals is unknown. Site-specific
// rows (holders on the address card, DefiLlama prices on the token page)
// arrive as children so the shared order (name, symbol, decimals, site
// rows, supply) is identical everywhere.
import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/Badge';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import type { TokenClassification } from '@/services/tokenClassification';
import { formatRawUnits } from '@/utils/format';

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
  /** Site-specific rows rendered between Decimals and Total Supply. */
  children?: ReactNode;
  /** Site-styled "(raw base units — decimals unknown)" note. */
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
