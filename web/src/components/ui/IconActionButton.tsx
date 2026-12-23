import type { ComponentPropsWithoutRef, ReactNode, Ref } from 'react';
import { IconButton } from '@radix-ui/themes';
import { Tooltip } from 'radix-ui';

interface IconActionButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'color' | 'aria-label'> {
  ariaLabel: string;
  children: ReactNode;
  active?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function IconActionButton({
  ariaLabel,
  onClick,
  children,
  disabled,
  active,
  className = '',
  type = 'button',
  title,
  ref,
  ...rest
}: IconActionButtonProps) {
  const restDataState = (rest as Record<string, string | undefined>)['data-state'];
  const dataState = active ? 'active' : restDataState;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <IconButton
          {...rest}
          ref={ref}
          type={type}
          aria-label={ariaLabel}
          title={title}
          disabled={disabled}
          data-state={dataState}
          variant="ghost"
          color="gray"
          radius="medium"
          className={`icon-action ${className}`}
          onClick={onClick}
        >
          {children}
        </IconButton>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={6} className="glass-surface" style={{ padding: '4px 8px', borderRadius: 'var(--ui-radius-ctrl)', fontSize: 'var(--ui-font-size-xs)', zIndex: 'var(--ui-z-index-tooltip)' }}>
          {ariaLabel}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
