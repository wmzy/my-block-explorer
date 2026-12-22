import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { DiscoveryStatus, ManualBaseFallback } from '@/hooks/useAutoDiscovery';
import { DEFAULT_PORTS } from '@/hooks/useAutoDiscovery';
import { DegradedModeBanner } from './DegradedModeBanner';
import { ScanningScreen } from './ScanningScreen';
import { SetupRequiredScreen } from './SetupRequiredScreen';
import { SwitchedBackendBanner } from './SwitchedBackendBanner';

type DiscoveryGateProps = {
  status: DiscoveryStatus;
  error: string | null;
  isScanning: boolean;
  setApiUrl: (url: string) => Promise<boolean>;
  discover: () => void;
  switchedFromManual?: ManualBaseFallback | null;
  children: ReactNode;
};

export function DiscoveryGate({
  status,
  error,
  isScanning,
  setApiUrl,
  discover,
  switchedFromManual = null,
  children,
}: DiscoveryGateProps) {
  const [settled, setSettled] = useState(() => status !== 'idle' && status !== 'discovering');
  useEffect(() => {
    if (status !== 'idle' && status !== 'discovering') setSettled(true);
  }, [status]);

  const isConnected = status === 'found';

  const [dismissed, setDismissed] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  useEffect(() => {
    if (isConnected) {
      setDismissed(false);
      setSetupOpen(false);
    }
  }, [isConnected]);

  const switchedKey = switchedFromManual
    ? `${switchedFromManual.configured}→${switchedFromManual.using}`
    : null;
  const [dismissedSwitchedKey, setDismissedSwitchedKey] = useState<string | null>(null);

  if (!settled) {
    return <ScanningScreen ports={DEFAULT_PORTS} />;
  }

  const showBanner = !isConnected && !dismissed;
  const showSetupPanel = !isConnected && setupOpen;
  const showSwitchedBanner =
    switchedKey !== null && isConnected && dismissedSwitchedKey !== switchedKey;

  return (
    <>
      {showBanner && (
        <DegradedModeBanner
          onOpenSetup={() => setSetupOpen(true)}
          onDismiss={() => setDismissed(true)}
        />
      )}
      {showSwitchedBanner && switchedFromManual && (
        <SwitchedBackendBanner
          configured={switchedFromManual.configured}
          using={switchedFromManual.using}
          onDismiss={() => setDismissedSwitchedKey(switchedKey)}
        />
      )}
      {showSetupPanel && (
        <SetupRequiredScreen
          error={error}
          isConnecting={isScanning}
          onSetApiUrl={setApiUrl}
          onDiscover={discover}
          onClose={() => setSetupOpen(false)}
        />
      )}
      {children}
    </>
  );
}
