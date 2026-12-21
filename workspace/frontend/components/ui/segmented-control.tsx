import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SegmentedControlOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  'aria-label'?: string;
  options: SegmentedControlOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  size?: 'xs' | 'sm' | 'md';
  hideLabels?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onValueChange,
  size = 'sm',
  hideLabels = false,
  className,
  'aria-label': ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center p-0.5 rounded-md bg-muted border border-border select-none',
        size === 'xs' && 'h-7 gap-0.5',
        size === 'sm' && 'h-8 gap-1',
        size === 'md' && 'h-10 gap-1',
        className
      )}
    >
      {options.map((opt) => {
        const isSelected = opt.value === value;
        const Icon = opt.icon;

        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={isSelected}
            disabled={opt.disabled}
            onClick={() => onValueChange(opt.value)}
            className={cn(
              'relative flex items-center justify-center gap-1.5 rounded-sm text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
              size === 'xs' && 'px-2 h-6 text-2xs',
              size === 'sm' && 'px-2.5 h-7 text-xs',
              size === 'md' && 'px-3.5 h-9 text-xs',
              isSelected
                ? 'bg-popover text-foreground shadow-(--elevation-1)'
                : 'text-muted-foreground hover:text-foreground hover:bg-surface3/60',
              opt.disabled && 'opacity-40 cursor-not-allowed'
            )}
          >
            {Icon && <Icon className="size-3.5 shrink-0 opacity-80" />}
            {(!hideLabels || !Icon) && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
