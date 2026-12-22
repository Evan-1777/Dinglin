import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';

interface PrecisionSliderProps {
  label: string;
  value: number;
  defaultValue: number;
  min: number;
  max: number;
  step?: number;
  inputMin?: number;
  inputMax?: number;
  unit?: string;
  onChange: (value: number) => void;
}

export function PrecisionSlider({
  label,
  value,
  defaultValue,
  min,
  max,
  step = 1,
  inputMin = min,
  inputMax = max,
  unit = '',
  onChange,
}: PrecisionSliderProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [inputError, setInputError] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const snap = (raw: number) => {
    const bounded = Math.min(max, Math.max(min, raw));
    return Math.min(inputMax, Math.max(inputMin, Math.round((bounded - min) / step) * step + min));
  };

  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const fillWidth = `max(${Math.max(8, Math.min(100, ratio * 100))}%, var(--ui-slider-fill-min-width))`;
  const showDetent = Math.abs(value - defaultValue) >= step / 2;

  const updateFromPointer = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const p = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onChange(snap(min + p * (max - min)));
  };

  const commitDraft = () => {
    const parsed = Number(draft.trim());
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < inputMin || parsed > inputMax) {
      setInputError(`${inputMin}–${inputMax}`);
      return;
    }
    setInputError('');
    setEditing(false);
    if (parsed !== value) onChange(parsed);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = snap(value + step);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = snap(value - step);
    else if (event.key === 'Home') next = min;
    else if (event.key === 'End') next = max;
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  };

  return (
    <div className="precision-slider">
      <div className="precision-head">
        <span className="precision-label" id={`${label}-label`}>{label}</span>
        <div className="precision-readout-row">
          {editing ? (
            <>
              <input
                ref={inputRef}
                className="precision-input tabular-nums"
                aria-label={`${label}读数`}
                aria-invalid={Boolean(inputError)}
                value={draft}
                onChange={(e) => { setDraft(e.target.value); setInputError(''); }}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); commitDraft(); }
                  if (e.key === 'Escape') { setEditing(false); setDraft(String(value)); setInputError(''); }
                }}
              />
              {unit && <span className="muted" style={{ fontSize: 'var(--ui-font-size-xs)' }}>{unit}</span>}
            </>
          ) : (
            <button
              type="button"
              className="precision-readout tabular-nums"
              aria-label={`${label}读数 ${value}${unit}，点击编辑`}
              onClick={() => { setDraft(String(value)); setInputError(''); setEditing(true); }}
              onDoubleClick={() => onChange(defaultValue)}
            >
              {value}{unit}
            </button>
          )}
          {value !== defaultValue && inputError === '' && (
            <button
              type="button"
              className="precision-reset"
              aria-label={`${label}恢复默认值 ${defaultValue}${unit}`}
              title="恢复默认值"
              onClick={() => onChange(defaultValue)}
            >
              <RotateCcw size={13} strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>
      {inputError && <div className="field-error" style={{ textAlign: 'right' }}>输入范围 {inputError}</div>}
      <div
        ref={trackRef}
        className="precision-track"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-labelledby={`${label}-label`}
        aria-valuemin={inputMin}
        aria-valuemax={inputMax}
        aria-valuenow={value}
        aria-valuetext={`${value}${unit}`}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromPointer(e.clientX);
        }}
      >
        <div className="precision-groove">
          <div className="precision-inner">
            <div className="precision-fill" style={{ width: fillWidth }} />
            {showDetent && [20, 40, 60, 80].map((pct) => (
              <span key={pct} className="precision-detent" style={{ left: `${pct}%` }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
