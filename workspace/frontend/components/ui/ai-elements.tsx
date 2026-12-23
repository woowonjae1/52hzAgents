import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

// Workbench variants of shadcn/ui's Message, Bubble, Input Group and Item.
// https://ui.shadcn.com/docs/ai-elements

export function Message({ align = 'start', className, ...props }: ComponentProps<'div'> & { align?: 'start' | 'end' }) {
  return (
    <div
      data-slot="message"
      data-align={align}
      className={cn('group/message relative flex w-full min-w-0', align === 'end' && 'justify-end', className)}
      {...props}
    />
  );
}

export function MessageHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="message-header" className={cn('flex min-w-0 items-center gap-2 text-xs text-muted-foreground', className)} {...props} />;
}

export function MessageContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="message-content" className={cn('flex w-full min-w-0 flex-col gap-2 group-data-[align=end]/message:items-end', className)} {...props} />;
}

export function MessageBubble({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="bubble"
      data-variant="muted"
      className={cn('w-fit max-w-full overflow-hidden rounded-lg bg-muted px-3.5 py-2.5 text-foreground [overflow-wrap:anywhere]', className)}
      {...props}
    />
  );
}

export function MessageFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="message-footer" className={cn('flex min-w-0 flex-wrap items-center gap-1 text-muted-foreground group-data-[align=end]/message:justify-end', className)} {...props} />;
}

export function PromptInputGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="input-group"
      role="group"
      className={cn(
        'relative flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-input bg-card shadow-(--elevation-2) transition-[border-color,box-shadow]',
        'has-[[data-slot=input-group-control]:focus-visible]:border-ring/50 has-[[data-slot=input-group-control]:focus-visible]:ring-2 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/10',
        className,
      )}
      {...props}
    />
  );
}

export function PromptInputTextarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="input-group-control"
      className={cn(
        'scrollbar-hide block min-h-14 w-full resize-none overflow-y-auto bg-transparent px-4 py-3.5 text-sm leading-relaxed text-foreground outline-hidden placeholder:text-muted-foreground disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}

export function PromptInputAddon({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="input-group-addon" data-align="block-end" className={cn('flex w-full min-w-0 items-center justify-between gap-2 border-t border-border/65 bg-surface2 px-3 py-1.5', className)} {...props} />;
}

export function ApprovalItem({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="item" data-variant="outline" data-size="sm" className={cn('w-full min-w-0 overflow-hidden rounded-xl border border-border bg-card text-sm shadow-2xs', className)} {...props} />;
}

export function ApprovalItemHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="item-header" className={cn('flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2', className)} {...props} />;
}

export function ApprovalItemMedia({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="item-media" aria-hidden="true" className={cn('grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground [&>svg]:size-4', className)} {...props} />;
}

export function ApprovalItemContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="item-content" className={cn('flex min-w-0 flex-1 flex-col gap-0.5', className)} {...props} />;
}

export function ApprovalItemTitle({ className, ...props }: ComponentProps<'h3'>) {
  return <h3 data-slot="item-title" className={cn('text-sm leading-snug font-medium text-foreground', className)} {...props} />;
}

export function ApprovalItemActions({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="item-actions" className={cn('flex shrink-0 flex-wrap items-center gap-1.5', className)} {...props} />;
}
