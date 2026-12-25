import TopNavigation from '@/components/TopNavigation';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { chainPageInfo, useChainPage } from '@/views/chainNav';
import { DevConsole } from './DevConsole';
import { t, useLocale } from '@/i18n';

export default function DevPage() {
  useLocale();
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
        <PageHeader title={t('dev.pageTitle')} chainInfo={chainPageInfo(currentChainId)} />
        <div data-testid="dev-page">
          <DevConsole key={currentChainId} chainId={currentChainId} />
        </div>
      </PageContainer>
    </>
  );
}
