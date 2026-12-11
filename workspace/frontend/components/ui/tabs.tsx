'use client';

import type * as React from 'react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

const Tabs = TabsPrimitive.Root;

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn('flex min-w-0 items-stretch gap-1 overflow-x-auto no-scrollbar', className)}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium text-foreground-muted',
        'after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:h-px after:rounded-full after:bg-transparent',
        'transition-colors hover:bg-surface3/50 hover:text-foreground data-[state=active]:text-foreground data-[state=active]:after:bg-selection-foreground',
        'outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('min-h-0 outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring', className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
