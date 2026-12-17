import { navigate } from '@native-router/core';
import type { useRouter } from '@native-router/react';

// Fire-and-forget in-app navigation shared by the bar and its search box:
// a superseded navigation rejects with NavigationCancelledError, swallowed
// here as "stay on the old view".
export const goTo = (router: ReturnType<typeof useRouter>, to: string) => {
  navigate(router, to).catch(() => undefined);
};
