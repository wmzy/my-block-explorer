import type { SectionAnchor } from '@/views/Address/sectionAnchors';
import { anchorChip, anchorNavRow } from '@/views/Address/addressView/styles/anchors';

// Sticky chip row of in-page section anchors (derivation in
// ./sectionAnchors — the view only supplies what it knows). Chips are
// native <a href="#…"> links: focusable, keyboard-activated, announced
// with their labels. The click is intercepted ONLY to scroll smoothly
// while honoring the sticky-offset scroll-margin (native fragment jumps
// are instant, and writing a hash would push router-owned URLs into
// history); reduced-motion users get the instant jump. jsdom has no
// scrollIntoView, so the call is guarded for unit tests.
export function SectionAnchorNav({ anchors }: { anchors: SectionAnchor[] }) {
  return (
    <nav className={anchorNavRow} aria-label="Jump to sections">
      {anchors.map(anchor => (
        <a
          key={anchor.id}
          href={`#${anchor.id}`}
          className={anchorChip}
          onClick={event => {
            event.preventDefault();
            const target = document.getElementById(anchor.id);
            if (target === null) return;
            const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (typeof target.scrollIntoView === 'function') {
              target.scrollIntoView({
                behavior: reducedMotion ? 'auto' : 'smooth',
                block: 'start',
              });
            }
          }}
        >
          {anchor.label}
        </a>
      ))}
    </nav>
  );
}
