import { TypedLink } from '@native-router/react';
import { checkAddressValidity } from '@/util/addressValidity';
import { ErrorState } from '@/components/ui/ErrorState';
import { linkStyle } from '@/components/ui/DataTable';
import { errorSecondary } from '@/views/Address/addressView/styles/pageShell';

// The two-tier invalid-address guidance card, rendered page-level for any
// address the local validity check rejects (see @/util/addressValidity). The
// tier comes from the address string itself, so the card is query-error
// agnostic — the queries' 400s are a symptom of the same verdict, not
// additional information worth surfacing.
export function InvalidAddressError({ address, chainId }: { address: string; chainId: number }) {
  const validity = checkAddressValidity(address);
  // Shape tier: no checksum exists to retry in lowercase, so checksum
  // advice (and a lowercase link) would be misleading.
  if (!validity.valid && validity.tier === 'format') {
    return (
      <ErrorState message="Not a valid address format — expected 0x followed by 40 hexadecimal characters." />
    );
  }
  // Checksum tier: the mixed-case form disagrees with its EIP-55
  // checksum. The all-lowercase form is valid everywhere (the
  // checksum-less convention), so recovery is one click away.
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
