import { Button } from 'haze-ui';

export function RpcSettingsEntry({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="outline" size="md" onClick={onOpen}>
      ⚙️ RPC
    </Button>
  );
}
