import { css, cx } from '@linaria/core';
import { Button as HazeButton } from 'haze-ui/components/Button';
import 'haze-ui/css/button.css';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

export const spinnerBase = css`
  border-radius: 50%;
  border: 2px solid var(--spinner-track, transparent);
  border-top: 2px solid var(--spinner-indicator, currentColor);
  animation: ui-spinner-spin 1s linear infinite;

  @keyframes ui-spinner-spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

const spinnerStyle = css`
  width: 16px;
  height: 16px;
`;

const variantMap = {
  primary: 'solid',
  secondary: 'outline',
  outline: 'outline',
  ghost: 'ghost',
  danger: 'solid',
} as const;

const dangerStyle = css`
  --haze-color-primary: var(--haze-color-danger);
  --haze-color-primary-hover: var(--haze-color-danger-hover);
  --haze-color-primary-active: var(--haze-color-danger-active);
`;

type ButtonProps = {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
} & Omit<ComponentPropsWithoutRef<'button'>, 'type'>;

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  children,
  className,
  disabled,
  ...rest
}: ButtonProps) {
  const hazeVariant = variantMap[variant];

  return (
    <HazeButton
      variant={hazeVariant}
      size={size}
      className={cx(variant === 'danger' ? dangerStyle : undefined, className)}
      disabled={disabled ?? loading}
      {...rest}
    >
      {loading && <span className={cx(spinnerBase, spinnerStyle)} />}
      {children}
    </HazeButton>
  );
}
