import { useRouter } from '@native-router/react';
import { navigate } from '@native-router/core';

// Pushes a URL into the memory router (the header/back-forward path that
// changes ?q= from outside the filter box).
export const NavButton = ({ to }: { to: string }) => {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        void navigate(router, to);
      }}
    >
      {`go:${to}`}
    </button>
  );
};
