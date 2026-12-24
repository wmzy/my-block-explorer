export const setup = {
  'setup.backToExplorer': '← Back to explorer',
  'setup.title': 'Block Explorer Setup',
  'setup.description':
    'No local API service detected. Start a local service or connect to a remote endpoint.',
  'setup.httpsNotice':
    'This page is served over HTTPS, so the automatic scan of local ports may be blocked by the browser (this varies by browser; Safari blocks it). Entering {url} in the API URL field usually works in Chrome and Firefox. On Safari, run the frontend locally instead ({dev}).',
  'setup.install.title': 'Install Local Service',
  'setup.install.recommended': 'Recommended',
  'setup.install.description': 'Run your own API service for optimal performance and data privacy.',
  'setup.install.step1': 'Run the command to start the service',
  'setup.install.step2': 'The page will automatically detect the service',
  'setup.install.refresh': 'Refresh',
  'setup.divider': 'or',
  'setup.remote.title': 'Connect to Remote API',
  'setup.remote.description': 'Connect to an externally hosted API service.',
  'setup.remote.apiUrl': 'API URL',
  'setup.remote.connect': 'Connect',
} as const;

export type SetupMessages = typeof setup;
