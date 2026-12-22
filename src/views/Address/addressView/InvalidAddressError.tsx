import { TypedLink } from '@native-router/react';
import { checkAddressValidity } from '@/util/addressValidity';
import { ErrorState } from '@/components/ui/ErrorState';
import { linkStyle } from '@/components/ui/DataTable';
import { errorSecondary } from '@/views/Address/addressView/styles/pageShell';

export function InvalidAddressError({ address, chainId }: { address: string; chainId: number }) {
  const validity = checkAddressValidity(address);
  if (!validity.valid && validity.tier === 'format') {
    return (
      <ErrorState message="Not a valid address format — expected 0x followed by 40 hexadecimal characters." />
    );
  }
  return (
    <>
      <ErrorState message="This address has an invalid checksum — its mixed-case form disagrees with the EIP-55 checksum. Copy the address from a trusted source, or use the all-lowercase form below." />
      <div className={errorSecondary}>
        <TypedLink to={`/chain/${chainId}/address/${address.toLowerCase()}`} className={linkStyle}>
          Open the all-lowercase form →
        </TypedLink>
      </div>
    </>
  );
}
