'use client';

/*
 * Adapted from the shadcn/ui Radix Trace registry component.
 * https://ui.shadcn.com/docs/components/radix/trace
 *
 * MIT License
 * Copyright (c) 2023 shadcn
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import type { ComponentProps } from 'react';
import { ChevronRight } from 'lucide-react';
import { Collapsible } from 'radix-ui';
import { cn } from '@/lib/utils';

export function Trace({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="trace" role="list" className={cn('flex min-w-0 flex-col gap-0.5', className)} {...props} />;
}

export type TraceStatus = 'running' | 'error' | 'pending';

export function TraceLine({ className, status, ...props }: ComponentProps<'span'> & { status?: TraceStatus }) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className={cn(
        'flex min-w-0 items-center gap-1.5 text-2xs text-foreground-muted',
        'data-[status=error]:text-status-danger data-[status=pending]:text-status-warning',
        'data-[status=running]:text-selection-foreground',
        className,
      )}
      {...props}
    />
  );
}

export function TraceIcon({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn('inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-3.5', className)}
      {...props}
    />
  );
}

export function TraceTitle({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-title" className={cn('min-w-0 truncate font-medium', className)} {...props} />;
}

export function TraceDescription({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="trace-description" className={cn('min-w-0 truncate text-foreground-muted', className)} {...props} />;
}

export const TraceCollapsible = Collapsible.Root;

export function TraceCollapsibleTrigger({
  children,
  className,
  ...props
}: ComponentProps<typeof Collapsible.Trigger>) {
  return (
    <Collapsible.Trigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        'group/trace flex h-6 min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-md px-1.5 text-left',
        'outline-hidden hover:bg-surface3/65 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRight aria-hidden className="size-3 shrink-0 text-foreground-muted transition-transform group-data-[state=open]/trace:rotate-90 motion-reduce:transition-none" />
    </Collapsible.Trigger>
  );
}

export function TraceCollapsibleContent({
  className,
  ...props
}: ComponentProps<typeof Collapsible.Content>) {
  return (
    <Collapsible.Content
      data-slot="trace-collapsible-content"
      className={cn('ms-3 min-w-0 space-y-1 border-s border-border ps-2.5 py-1.5', className)}
      {...props}
    />
  );
}
