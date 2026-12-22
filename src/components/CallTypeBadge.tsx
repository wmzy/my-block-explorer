import { Badge, type BadgeProps } from '@/components/ui/Badge';

const variantForType = (type: string): NonNullable<BadgeProps['variant']> => {
  switch (type) {
    case 'STATICCALL':
      return 'info';
    case 'DELEGATECALL':
      return 'purple';
    case 'CREATE':
    case 'CREATE2':
      return 'success';
    case 'SELFDESTRUCT':
      return 'warning';
    default:
      return 'default';
  }
};

type CallTypeBadgeProps = {
  type: string;
  label?: string;
};

export function CallTypeBadge({ type, label = type }: CallTypeBadgeProps) {
  return (
    <Badge variant={variantForType(type)} size="sm">
      {label}
    </Badge>
  );
}
