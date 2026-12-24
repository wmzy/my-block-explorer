import { TypedLink } from '@native-router/react';
import { checkAddressValidity } from '@/util/addressValidity';
import { t, useLocale } from '@/i18n';
import { ErrorState } from '@/components/ui/ErrorState';
import { linkStyle } from '@/components/ui/DataTable';
import { errorSecondary } from '@/views/Address/addressView/styles/pageShell';

export function InvalidAddressError({ address, chainId }: { address: string; chainId: number }) {
  useLocale();
  const validity = checkAddressValidity(address);
  if (!validity.valid && validity.tier === 'format') {
    return <ErrorState message={t('address.invalid.format')} />;
  }
  return (
    <>
      <ErrorState message={t('address.invalid.checksum')} />
      <div className={errorSecondary}>
        <TypedLink to={`/chain/${chainId}/address/${address.toLowerCase()}`} className={linkStyle}>
          {t('address.invalid.openLowercase')}
        </TypedLink>
      </div>
    </>
  );
}
