import { useState } from 'react';
import {
  nextThemePreference,
  readThemePreference,
  setDocumentThemeAttribute,
  storeThemePreference,
  type ThemePreference,
} from '@/themePreference';
import { themeToggle, themeToggleIcon } from './styles/controls';

// Glyphs for the theme cycle control (inline SVG, not emoji, per project
// style): sun = Light, moon = Dark, monitor = System. Decorative — the
// button's accessible name lives on aria-label/title.
function ThemeIcon({ mode }: { mode: ThemePreference }) {
  const iconProps = {
    'className': themeToggleIcon,
    'viewBox': '0 0 24 24',
    'fill': 'none',
    'stroke': 'currentColor',
    'strokeWidth': 2,
    'strokeLinecap': 'round',
    'strokeLinejoin': 'round',
    'aria-hidden': true,
    'focusable': 'false',
  } as const;

  if (mode === 'light') {
    return (
      <svg {...iconProps}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    );
  }
  if (mode === 'dark') {
    return (
      <svg {...iconProps}>
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    );
  }
  return (
    <svg {...iconProps}>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

// Topbar theme control: cycles Light → Dark → System, applies the choice
// immediately (the data-theme attribute; theme.css owns the palettes) and
// persists it under 'be:theme' so the pre-mount init in src/index.tsx
// restores it on the next load. The label names both the current and the
// next mode so hover and screen readers answer 'what is this' and 'what
// happens on click' at once.
export function ThemeToggle() {
  const [mode, setMode] = useState<ThemePreference>(readThemePreference);
  const next = nextThemePreference(mode);
  const label = `Theme: ${mode}. Switch to ${next}`;

  const cycleTheme = () => {
    setMode(next);
    storeThemePreference(next);
    setDocumentThemeAttribute(next);
  };

  return (
    <button
      type="button"
      className={themeToggle}
      aria-label={label}
      title={label}
      onClick={cycleTheme}
    >
      <ThemeIcon mode={mode} />
    </button>
  );
}
