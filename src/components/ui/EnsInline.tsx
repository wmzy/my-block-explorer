import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';

import { linkStyle } from '@/components/ui/DataTable';
import { useEnsName } from '@/services/ens';
import { checksumAddress } from '@/util/address';
import { cellText } from '@/util/format';

export function shortAddress(address: string): string {
  return cellText(address);
}

const nameStyle = css`
  display: inline-block;
  max-width: 14rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
`;

type EnsInlineProps = {
  address: string;
  chainId: number | undefined;
  enabled?: boolean;
};

function ResolvedEnsName({ address, chainId }: { address: string; chainId: number }) {
  const { data: name } = useEnsName(address, chainId);
  return <>{name ?? shortAddress(address)}</>;
}

export function EnsInline({ address, chainId, enabled = true }: EnsInlineProps) {
  const title = checksumAddress(address);

  const body =
    enabled && chainId !== undefined ? (
      <ResolvedEnsName address={address} chainId={chainId} />
    ) : (
      shortAddress(address)
    );

  if (chainId === undefined) {
    return <span title={title}>{body}</span>;
  }

  return (
    <TypedLink
      to={`/chain/${chainId}/address/${address}`}
      className={cx(linkStyle, nameStyle)}
      title={title}
    >
      {body}
    </TypedLink>
  );
}
