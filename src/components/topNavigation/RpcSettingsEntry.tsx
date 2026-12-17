import { Button } from 'haze-ui';

// The RPC-settings entry of the bar's control group: opens the RpcConfig
// dialog. The dialog's open state and its <RpcConfig> mount stay with the
// bar (TopNavigation) because the dialog is a sibling of <nav>.
export function RpcSettingsEntry({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="outline" size="md" onClick={onOpen}>
      ⚙️ RPC
    </Button>
  );
}
