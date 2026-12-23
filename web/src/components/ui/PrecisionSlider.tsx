import { useEffect, useId, useRef, useState } from 'react';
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
  const labelId = useId();
  const errorId = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const readoutRef = useRef<HTMLButtonElement>(null);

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

  const snapInput = (raw: number) => Math.min(
    inputMax,
    Math.max(inputMin, Math.round((raw - inputMin) / step) * step + inputMin),
  );

  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const fillWidth = `max(${Math.max(8, Math.min(100, ratio * 100))}%, var(--ui-slider-fill-min-width))`;
  const showDetent = Math.abs(value - defaultValue) >= step / 2;

  const updateFromPointer = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const p = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onChange(snap(min + p * (max - min)));
  };

  const commitDraft = (restoreFocus = false) => {
    const trimmed = draft.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < inputMin || parsed > inputMax) {
      setInputError(`范围 ${inputMin}–${inputMax}，保留原值 ${value}${unit}`);
      return;
    }
    setInputError('');
    setEditing(false);
    if (parsed !== value) onChange(parsed);
    if (restoreFocus) window.setTimeout(() => readoutRef.current?.focus(), 0);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = snapInput(value + step);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = snapInput(value - step);
    else if (event.key === 'Home') next = min;
    else if (event.key === 'End') next = max;
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  };

  return (
    <div className="precision-slider">
      <div className="precision-head">
        <span className="precision-label" id={labelId}>{label}</span>
        <div className="precision-readout-row">
          {editing ? (
            <>
              <input
                ref={inputRef}
                className="precision-input tabular-nums"
                aria-label={`${label}读数`}
                aria-invalid={Boolean(inputError)}
                aria-describedby={inputError ? errorId : undefined}
                value={draft}
                onChange={(e) => { setDraft(e.target.value); setInputError(''); }}
                onBlur={() => commitDraft(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); commitDraft(true); }
                  if (e.key === 'Escape') {
                    setEditing(false);
                    setDraft(String(value));
                    setInputError('');
                    window.setTimeout(() => readoutRef.current?.focus(), 0);
                  }
                }}
              />
              {unit && <span className="muted" style={{ fontSize: 'var(--ui-font-size-xs)' }}>{unit}</span>}
            </>
          ) : (
            <button
              ref={readoutRef}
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
      {inputError && <div id={errorId} className="field-error" style={{ textAlign: 'right' }}>{inputError}</div>}
      <div
        ref={trackRef}
        className="precision-track"
        role="slider"
        tabIndex={0}
        aria-labelledby={labelId}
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
