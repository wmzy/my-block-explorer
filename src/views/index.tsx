import { useEffect } from 'react';
import {
  View,
  HistoryRouter as Router,
  createRoutes,
  useRouter,
  type RoutePaths,
} from '@native-router/react';
import { ConnectionStatus } from '@/components/ServiceSetup';
import CommandPalette from '@/components/CommandPalette';
import { LoadingState } from '@/components/ui/LoadingState';
import { contractSourceLoader } from '@/services/dataloaders';
import { deriveDocumentTitle, deriveMetaDescription } from '@/util/metaDescribe';
import { t, useLocale } from '@/i18n';

import RouterError from './RouterError';
import NotFound from './NotFound';

const routes = createRoutes({
  children: [
    {
      path: '/',
      component: () => import('./Home/Landing'),
    },
    {
      path: '/chain/:chainId',
      component: () => import('./Home'),
    },
    {
      path: '/chain/:chainId/blocks',
      component: () => import('./Blocks/List'),
    },
    {
      path: '/chain/:chainId/transactions',
      component: () => import('./Transactions/List'),
    },
    {
      path: '/chain/:chainId/pending',
      component: () => import('./Transactions/Pending'),
    },
    {
      path: '/chain/:chainId/broadcast',
      component: () => import('./Broadcast'),
    },
    {
      path: '/chain/:chainId/dev',
      component: () => import('./Dev'),
    },
    {
      path: '/chain/:chainId/contracts',
      component: () => import('./Contracts/List'),
    },
    {
      path: '/chain/:chainId/tokens',
      component: () => import('./Tokens/List'),
    },
    {
      path: '/chain/:chainId/token/:address',
      component: () => import('./Token'),
    },
    {
      path: '/chain/:chainId/charts',
      component: () => import('./Charts'),
    },
    {
      path: '/chain/:chainId/block/:blockNumber',
      component: () => import('./Blocks/Detail'),
    },
    {
      path: '/chain/:chainId/tx/:txHash',
      component: () => import('./Transactions/Detail'),
    },
    {
      path: '/chain/:chainId/address/:address',
      component: () => import('./Address'),
    },
    {
      path: '/chain/:chainId/contract/:address',
      data: contractSourceLoader,
      pendingComponent: ContractSkeleton,
      component: () => import('./Contract'),
    },
    {
      path: '/chain/:chainId/contract/:address/events',
      data: contractSourceLoader,
      pendingComponent: ContractSkeleton,
      component: () => import('./Contract'),
    },
    {
      path: '/search',
      component: () => import('./Search'),
    },
    {
      path: '/sql',
      component: () => import('./Sql'),
    },
    {
      path: '/ops',
      component: () => import('./Ops'),
    },
    {
      path: '/signatures',
      component: () => import('./Signatures'),
    },
    {
      path: '/tools',
      component: () => import('./Tools'),
    },
    {
      path: '/help',
      component: () => import('./Help'),
    },
    {
      path: '/help/:topic',
      component: () => import('./Help/HelpPage'),
    },
    {
      path: '/about/coverage',
      component: () => import('./Coverage/Legend'),
    },
  ],
});

export type AppPaths = RoutePaths<typeof routes>;

export { routes };

function ContractSkeleton() {
  useLocale();
  return <LoadingState message={t('contract.loading')} />;
}

const routerBaseUrl = import.meta.env.BASE_URL.startsWith('/')
  ? import.meta.env.BASE_URL.slice(0, -1)
  : '';

export { deriveDocumentTitle, deriveMetaDescription };

const setMetaContent = (attribute: 'name' | 'property', key: string, content: string): void => {
  const tag =
    document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`) ??
    document.createElement('meta');
  if (!tag.isConnected) {
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
};

export function DocumentTitle() {
  const router = useRouter();
  const locale = useLocale();

  useEffect(() => {
    const sync = () => {
      const { pathname, search } = router.history.location;
      const localPath =
        router.baseUrl !== '' && pathname.startsWith(router.baseUrl)
          ? pathname.slice(router.baseUrl.length)
          : pathname;
      const title = deriveDocumentTitle(localPath, search, locale);
      document.title = title;
      setMetaContent('property', 'og:title', title);
      setMetaContent(
        'property',
        'og:description',
        deriveMetaDescription(localPath, search, locale),
      );
      setMetaContent('property', 'og:type', 'website');
      setMetaContent('name', 'twitter:card', 'summary');
    };
    sync();
    return router.history.listen(sync);
  }, [router, locale]);

  return null;
}

export default function App() {
  return (
    <Router
      routes={routes}
      baseUrl={routerBaseUrl}
      errorHandler={error => <RouterError error={error} />}
      notFound={NotFound}
    >
      <DocumentTitle />
      <View />
      <ConnectionStatus />
      <CommandPalette />
    </Router>
  );
}
