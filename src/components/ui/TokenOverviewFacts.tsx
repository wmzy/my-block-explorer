import type { ReactNode } from 'react';

import { Badge } from '@/components/ui/Badge';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import type { TokenClassification } from '@/services/tokenClassification';
import { formatRawUnits } from '@/util/format';
import { t, useLocale } from '@/i18n';

export function TokenStandardBadge({
  isErc20,
  className,
}: {
  isErc20: boolean;
  className?: string;
}) {
  useLocale();
  return (
    <Badge
      variant={isErc20 ? 'success' : 'warning'}
      size="sm"
      {...(className === undefined ? {} : { className })}
    >
      {isErc20 ? 'ERC-20' : t('ui.token.standardUnknown')}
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
  useLocale();
  const { name, symbol, decimals, totalSupply } = classification;
  return (
    <InfoGrid>
      {name !== null && <InfoItem label={t('ui.token.name')}>{name}</InfoItem>}
      {symbol !== null && <InfoItem label={t('ui.token.symbol')}>{symbol}</InfoItem>}
      {decimals !== null && <InfoItem label={t('ui.token.decimals')}>{decimals}</InfoItem>}
      {children}
      {totalSupply !== null && (
        <InfoItem label={t('ui.token.totalSupply')}>
          {formatRawUnits(totalSupply, decimals)}
          {decimals === null &&
            (supplyNote ?? (
              <span> {t('ui.token.rawUnitsNote')}</span>
            ))}
        </InfoItem>
      )}
    </InfoGrid>
  );
}
