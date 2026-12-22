import { useState } from 'react';
import { useServiceDiscovery } from '@/hooks/ServiceDiscoveryContext';

export function useReconnectRefetch(onReconnected: () => void) {
  const { reconnect } = useServiceDiscovery();
  const [retryingConnection, setRetryingConnection] = useState(false);
  const handleRetryConnection = async () => {
    if (retryingConnection) return;
    setRetryingConnection(true);
    try {
      const service = await reconnect();
      if (service) onReconnected();
    } finally {
      setRetryingConnection(false);
    }
  };
  return { handleRetryConnection, retryingConnection };
}
