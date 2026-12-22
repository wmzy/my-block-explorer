import type { SectionAnchor } from '@/views/Address/sectionAnchors';
import { anchorChip, anchorNavRow } from '@/views/Address/addressView/styles/anchors';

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
