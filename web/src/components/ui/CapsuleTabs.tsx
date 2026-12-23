import { useCallback, useEffect, useRef, useState } from 'react';

export interface CapsuleOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

interface CapsuleTabsProps<T extends string> {
  options: CapsuleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  stretch?: boolean;
  ariaLabel: string;
}

export function CapsuleTabs<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  stretch = false,
  ariaLabel,
}: CapsuleTabsProps<T>) {
  const railRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{ x: number; width: number } | null>(null);

  const measure = useCallback(() => {
    const rail = railRef.current;
    const active = itemRefs.current[value];
    if (!rail || !active) return;
    const railRect = rail.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    setThumb({ x: itemRect.left - railRect.left, width: itemRect.width });
  }, [value]);

  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (railRef.current) ro.observe(railRef.current);
    Object.values(itemRefs.current).forEach((el) => { if (el) ro.observe(el); });
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, options]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const idx = options.findIndex((o) => o.value === value);
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const next = options[(idx + delta + options.length) % options.length];
    if (!next) return;
    onChange(next.value);
    itemRefs.current[next.value]?.focus();
  };

  return (
    <div
      ref={railRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`capsule-tabs ${size === 'sm' ? 'sm' : ''} ${stretch ? 'stretch' : ''}`}
      onKeyDown={onKeyDown}
    >
      {thumb && (
        <span
          className="capsule-thumb"
          aria-hidden="true"
          style={{ width: `${thumb.width}px`, transform: `translateX(${thumb.x}px)` }}
        />
      )}
      {options.map((opt) => (
        <button
          key={opt.value}
          ref={(el) => { itemRefs.current[opt.value] = el; }}
          type="button"
          role="tab"
          aria-selected={opt.value === value}
          tabIndex={opt.value === value ? 0 : -1}
          className="capsule-tab"
          onClick={() => onChange(opt.value)}
        >
          <span>{opt.label}</span>
          {opt.count !== undefined && opt.count > 0 && (
            <span className="capsule-tab-count tabular-nums">{opt.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
