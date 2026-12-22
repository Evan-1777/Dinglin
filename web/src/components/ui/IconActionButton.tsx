import type { ReactNode } from 'react';
import { IconButton } from '@radix-ui/themes';
import { Tooltip } from 'radix-ui';

interface IconActionButtonProps {
  ariaLabel: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
  disabled?: boolean;
  active?: boolean;
  className?: string;
  type?: 'button' | 'submit';
  title?: string;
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
}: IconActionButtonProps) {
  return (
    <Tooltip.Provider delayDuration={350}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <IconButton
            type={type}
            aria-label={ariaLabel}
            title={title ?? ariaLabel}
            disabled={disabled}
            data-state={active ? 'active' : undefined}
            variant="ghost"
            color="gray"
            radius="medium"
            className={`icon-action ${className}`}
            onClick={onClick}
          >
            {children}
          </IconButton>
        </Tooltip.Trigger>
        <Tooltip.Content sideOffset={6} className="glass-surface" style={{ padding: '4px 8px', borderRadius: 'var(--ui-radius-ctrl)', fontSize: 'var(--ui-font-size-xs)', zIndex: 'var(--ui-z-index-tooltip)' }}>
          {ariaLabel}
        </Tooltip.Content>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
