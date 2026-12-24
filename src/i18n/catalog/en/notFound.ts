export const notFound = {
  'notFound.title': 'Page Not Found',
  'notFound.description':
    'Sorry, the page you are looking for does not exist. The link may be incorrect or the page has been moved.',
  'notFound.goHome': 'Go Home',
  'notFound.search': 'Search',
} as const;

export type NotFoundMessages = typeof notFound;
