import { Button } from '@/components/ui/Button';

export function RefreshButton({
  onClick,
  fetching,
}: {
  onClick: () => void;
  fetching: boolean;
}) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={fetching}>
      {fetching ? 'Refreshing…' : '↻ Refresh'}
    </Button>
  );
}
