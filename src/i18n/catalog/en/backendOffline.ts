export const backendOffline = {
  'backendOffline.title': 'Backend offline — indexed data unavailable.',
  'backendOffline.body':
    'Contract source, ABI and event data come from this explorer\'s indexing backend, not from the chain RPC — blocks and transactions pages keep working without it. Start the backend in a terminal:',
  'backendOffline.pointAt':
    'To point the app at a running backend, open the setup panel from the banner at the top of the page (reload the page if you dismissed it) or the connection badge in the bottom-left corner.',
  'backendOffline.retrying': 'Retrying…',
  'backendOffline.retryConnection': 'Retry connection',
} as const;

export type BackendOfflineMessages = typeof backendOffline;
