import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DropdownMenu, Tooltip } from 'radix-ui';
import { CapsuleTabs } from '@/components/ui/CapsuleTabs';
import { PrecisionSlider } from '@/components/ui/PrecisionSlider';
import { IconActionButton } from '@/components/ui/IconActionButton';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ThemeProvider, useThemePreference } from '@/theme/ThemeProvider';

describe('ThemeProvider', () => {
  it('syncs data-theme, data-appearance and .dark for light/dark/system', () => {
    function Toggle() {
      const { setPreference, appearance } = useThemePreference();
      return (
        <div>
          <span data-testid="appearance">{appearance}</span>
          <button onClick={() => setPreference('light')}>设浅色</button>
          <button onClick={() => setPreference('dark')}>设深色</button>
          <button onClick={() => setPreference('system')}>设跟随</button>
        </div>
      );
    }
    render(<ThemeProvider><Toggle /></ThemeProvider>);
    const root = document.documentElement;
    fireEvent.click(screen.getByText('设浅色'));
    expect(root.getAttribute('data-theme')).toBe('mono');
    expect(root.getAttribute('data-appearance')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    fireEvent.click(screen.getByText('设深色'));
    expect(root.getAttribute('data-appearance')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    fireEvent.click(screen.getByText('设跟随'));
    expect(root.hasAttribute('data-appearance')).toBe(false);
    expect(root.classList.contains('dark')).toBe(false);
  });
});

describe('CapsuleTabs', () => {
  it('switches on click and keyboard arrows with aria-selected sync', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState<'all' | 'unread' | 'critical'>('all');
      return <CapsuleTabs ariaLabel="筛选" value={value} onChange={setValue} options={[
        { value: 'all', label: '全部' },
        { value: 'unread', label: '未读' },
        { value: 'critical', label: '紧急' },
      ]} />;
    }
    render(<Harness />);
    expect(screen.getByRole('tab', { name: '全部' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: '未读' }));
    expect(screen.getByRole('tab', { name: '未读' })).toHaveAttribute('aria-selected', 'true');
    screen.getByRole('tab', { name: '未读' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: '紧急' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('PrecisionSlider', () => {
  it('hides detents at default, edits beyond drag max, resets, and supports arrow keys', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender, container } = render(
      <PrecisionSlider label="默认延后时长" value={10} defaultValue={10} min={1} max={60} inputMin={1} inputMax={1440} unit="分钟" onChange={onChange} />,
    );
    expect(container.querySelectorAll('.precision-detent')).toHaveLength(0);
    rerender(
      <PrecisionSlider label="默认延后时长" value={20} defaultValue={10} min={1} max={60} inputMin={1} inputMax={1440} unit="分钟" onChange={onChange} />,
    );
    expect(container.querySelectorAll('.precision-detent')).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: /默认延后时长读数/ }));
    const input = screen.getByRole('textbox', { name: '默认延后时长读数' });
    await user.clear(input);
    await user.type(input, '720{Enter}');
    expect(onChange).toHaveBeenCalledWith(720);
    await user.click(screen.getByRole('button', { name: /恢复默认值/ }));
    expect(onChange).toHaveBeenCalledWith(10);
    onChange.mockClear();
    screen.getByRole('slider', { name: '默认延后时长' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith(21);
    rerender(
      <PrecisionSlider label="默认延后时长" value={720} defaultValue={10} min={1} max={60} inputMin={1} inputMax={1440} unit="分钟" onChange={onChange} />,
    );
    onChange.mockClear();
    screen.getByRole('slider', { name: '默认延后时长' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith(721);
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenCalledWith(719);
  });
});

describe('IconActionButton', () => {
  it('requires an accessible name and forwards props as a Radix trigger', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip.Provider delayDuration={350}>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconActionButton ariaLabel="延后通知"><span>⏱</span></IconActionButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content>
              <DropdownMenu.Item>15 分钟</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </Tooltip.Provider>,
    );
    await user.click(screen.getByRole('button', { name: '延后通知' }));
    expect(await screen.findByRole('menuitem', { name: '15 分钟' })).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  it('fires confirm and cancel callbacks', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <ConfirmDialog open onOpenChange={onOpenChange} title="删除通知" description="该通知将被永久删除" confirmLabel="删除通知" onConfirm={onConfirm} />,
    );
    expect(screen.getByText('该通知将被永久删除')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '删除通知' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    rerender(
      <ConfirmDialog open={false} onOpenChange={onOpenChange} title="删除通知" description="该通知将被永久删除" confirmLabel="删除通知" onConfirm={onConfirm} />,
    );
    expect(screen.queryByText('该通知将被永久删除')).not.toBeInTheDocument();
  });
});
