import type React from 'react';

interface SwitchInputProps {
  id: string;
  label: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  describedBy?: string;
}

export function SwitchInput({
  id,
  label,
  checked,
  onChange,
  disabled = false,
  describedBy,
}: SwitchInputProps) {
  return (
    <label
      htmlFor={id}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span className="sr-only">{label}</span>
      <input
        id={id}
        type="checkbox"
        aria-label={label}
        aria-describedby={describedBy}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        className="sr-only peer"
      />
      <div className="relative w-11 h-6 bg-muted peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-primary rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-transform peer-checked:bg-primary-solid" />
    </label>
  );
}

interface ToggleItemProps {
  id: string;
  icon: React.ReactNode;
  label: string;
  description: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}

export function ToggleItem({
  id,
  icon,
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: ToggleItemProps) {
  const descId = `${id}-desc`;
  return (
    <div className={`flex items-start gap-3 p-3 rounded-lg transition-colors ${disabled ? 'opacity-60' : 'hover:bg-muted'}`}>
      <div className="text-muted-foreground mt-1">{icon}</div>
      <div className="flex-1">
        <h4 className="text-sm font-medium text-foreground">{label}</h4>
        <p id={descId} className="text-xs text-muted-foreground mt-1">{description}</p>
      </div>
      <SwitchInput
        id={id}
        label={label}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        describedBy={descId}
      />
    </div>
  );
}

interface ThresholdInputProps {
  id: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  label: string;
  value: number;
  onChange: (value: string) => void;
  suffix: string;
  min: number;
  max: number;
  step?: number;
  description: string;
  invalid?: boolean;
}

export function ThresholdInput({
  id,
  inputRef,
  label,
  value,
  onChange,
  suffix,
  min,
  max,
  step = 1,
  description,
  invalid = false,
}: ThresholdInputProps) {
  const descId = `${id}-desc`;
  return (
    <div>
      <label htmlFor={id} className="label-base">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          ref={inputRef}
          type="number"
          value={value}
          onChange={e => onChange(e.target.value)}
          min={min}
          max={max}
          step={step}
          aria-describedby={descId}
          aria-invalid={invalid || undefined}
          className="input-base flex-1 font-mono tabular-nums"
        />
        <span className="text-sm font-medium text-muted-foreground w-16">
          {suffix}
        </span>
      </div>
      <p id={descId} className="text-xs text-muted-foreground mt-1">{description}</p>
    </div>
  );
}
