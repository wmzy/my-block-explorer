import TopNavigation from '@/components/TopNavigation';
import { PageContainer } from '@/components/ui/PageLayout';
import { UnsupportedChainState } from './Home/UnsupportedChainState';

// The shell every chain-scoped view renders when its :chainId is not a known chain.
export function UnsupportedChainPage({
  chainId,
  onChainChange,
  rawChainId,
}: {
  chainId: number;
  onChainChange: (chainId: number) => void;
  rawChainId?: string;
}) {
  return (
    <>
      <TopNavigation currentChainId={chainId} onChainChange={onChainChange} />
      <PageContainer>
        <UnsupportedChainState chainId={chainId} rawChainId={rawChainId} />
      </PageContainer>
    </>
  );
}
