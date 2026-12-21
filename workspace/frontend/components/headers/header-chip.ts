import { cn } from '@/lib/utils';

export const headerChipClass = cn(
  'inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-xs font-medium select-none',
  'border border-transparent text-muted-foreground hover:text-foreground hover:bg-muted',
  'transition-colors',
  'focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring',
);

/**
 * The icon buttons at the end of the header row. Precision corners, tactile press.
 */
export const headerIconButtonClass = cn(
  'size-7 shrink-0 rounded-md flex items-center justify-center transition-colors',
  'text-foreground-muted hover:text-foreground hover:bg-muted active:bg-surface3 data-[state=open]:bg-muted data-[state=open]:text-foreground',
  'focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring',
);
