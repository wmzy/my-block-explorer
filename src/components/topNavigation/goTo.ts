import { navigate } from '@native-router/core';
import type { useRouter } from '@native-router/react';

export const goTo = (router: ReturnType<typeof useRouter>, to: string) => {
  navigate(router, to).catch(() => undefined);
};
