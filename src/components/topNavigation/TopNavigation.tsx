import React, { useEffect } from 'react';
import { useRouter } from '@native-router/react';
import { cx } from '@linaria/core';
import { useControl } from 'react-use-control';
import RpcConfig from '../RpcConfig';
import { openCommandPalette } from '../CommandPalette';
import { monoStyle } from '@/components/ui/DataTable';
import { t, useLocale } from '@/i18n';
import { goTo } from './goTo';
import { nav, navInner, logoStyle, logoText, rightControls } from './styles/bar';
import { paletteTrigger, paletteTriggerKey } from './styles/controls';
import { BackendVersionChip } from './BackendVersionChip';
import { ChainSelector } from './ChainSelector';
import { NavLinks } from './NavLinks';
import { RpcSettingsEntry } from './RpcSettingsEntry';
import { SearchBox } from './SearchBox';
import { ThemeToggle } from './ThemeToggle';

type TopNavigationProps = {
  currentChainId: number;
  onChainChange: (chainId: number) => void;
  onSearch?: (query: string) => void;
  searchPlaceholder?: string;
};

function paletteShortcutLabel(): string {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? '';
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl+K';
}

export default function TopNavigation({
  currentChainId,
  onChainChange,
  onSearch,
  searchPlaceholder,
}: TopNavigationProps) {
  useLocale();
  const router = useRouter();
  const [, setShowRpcConfig, rpcConfigControl] = useControl<boolean>(null, false);
  const navRef = React.useRef<HTMLElement>(null);

  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const publish = () => {
      root.style.setProperty(
        '--app-nav-height',
        `${Math.round(el.getBoundingClientRect().height)}px`,
      );
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--app-nav-height');
    };
  }, []);

  const paletteShortcut = paletteShortcutLabel();
  const paletteTriggerLabel = t('shell.topNavigation.commandPaletteTrigger', {
    shortcut: paletteShortcut,
  });

  return (
    <>
      <nav className={nav} ref={navRef}>
        <div className={navInner}>
          <div onClick={() => goTo(router, `/chain/${currentChainId}`)} className={logoStyle}>
            <span style={{ fontSize: '24px' }}>🚀</span>
            <span className={logoText}>My Block Explorer</span>
          </div>

          <SearchBox
            currentChainId={currentChainId}
            onSearch={onSearch}
            searchPlaceholder={searchPlaceholder}
          />

          <div className={rightControls}>
            <button
              type="button"
              className={cx(monoStyle, paletteTrigger)}
              aria-label={paletteTriggerLabel}
              title={paletteTriggerLabel}
              onClick={openCommandPalette}
            >
              <span className={paletteTriggerKey} aria-hidden="true">
                {paletteShortcut}
              </span>
            </button>
            <ThemeToggle />
            <RpcSettingsEntry onOpen={() => setShowRpcConfig(true)} />
            <ChainSelector currentChainId={currentChainId} onChainChange={onChainChange} />
            <BackendVersionChip />
          </div>

          <NavLinks currentChainId={currentChainId} />
        </div>
      </nav>

      <RpcConfig open={rpcConfigControl} chainId={currentChainId} />
    </>
  );
}
