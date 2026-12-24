import TopNavigation from '@/components/TopNavigation';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { chainPageInfo, useChainPage } from '@/views/chainNav';
import { DevConsole } from './DevConsole';

export default function DevPage() {
  const { rawChainId, currentChainId, chainInfo, handleChainChange } = useChainPage('/dev');

  if (!chainInfo) {
    return (
      <UnsupportedChainPage
        chainId={currentChainId}
        onChainChange={handleChainChange}
        rawChainId={rawChainId}
      />
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <PageHeader title="Dev node console" chainInfo={chainPageInfo(currentChainId)} />
        <div data-testid="dev-page">
          <DevConsole key={currentChainId} chainId={currentChainId} />
        </div>
      </PageContainer>
    </>
  );
}
