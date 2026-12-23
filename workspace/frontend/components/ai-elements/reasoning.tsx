'use client';

import { Brain, ChevronRight, Copy, Check } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { AgentDisclosure } from '@/components/agents/agent-disclosure';
import { copyWithToast } from '@/lib/desktop';
import { MarkdownContent } from '@/components/chat/markdown-content';
import { ThinkingShimmer } from '@/components/agents/loading-states/thinking-shimmer';
import { formatElapsed, useElapsedFrom } from '@/lib/use-elapsed';
import { cn } from '@/lib/utils';

export interface ReasoningProps {
  content: string;
  isStreaming?: boolean;
  durationMs?: number;
  startTime?: number;
  defaultExpanded?: boolean;
  className?: string;
  actions?: ReactNode;
  reveal?: object | null;
}

export function Reasoning({
  content,
  isStreaming = false,
  durationMs,
  startTime,
  defaultExpanded = false,
  className,
  actions,
  reveal,
}: ReasoningProps) {
  const [copied, setCopied] = useState(false);

  const [expanded, setExpanded] = useState(defaultExpanded);
  useEffect(() => { if (reveal) setExpanded(true); }, [reveal]);
  const contentId = useId();
  const elapsed = useElapsedFrom(isStreaming ? startTime : null, isStreaming);
  const duration = isStreaming ? elapsed : durationMs && durationMs > 0 ? formatElapsed(durationMs) : null;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!content) return;
    void copyWithToast(content, 'Reasoning process copied').then((ok) => {
      if (!ok) return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  if (!content && !isStreaming) return null;

  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex min-h-7 items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={contentId}
          disabled={!content}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-7 min-w-0 items-center gap-2 rounded text-[13px] font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Brain aria-hidden className={cn('size-4 shrink-0', isStreaming && 'text-primary motion-safe:animate-pulse')} />
          {isStreaming ? <ThinkingShimmer duration={1.8}>Thinking…</ThinkingShimmer> : 'Reasoning summary'}
          {duration && <span className="text-xs font-normal tabular-nums">{duration}</span>}
          {content && <ChevronRight aria-hidden className={cn('size-3 shrink-0 motion-safe:transition-transform', expanded && 'rotate-90')} />}
        </button>
        {actions}
        {expanded && content && (
          <button type="button" onClick={handleCopy} title="Copy reasoning text" aria-label="Copy reasoning text"
            className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
            {copied ? <Check className="size-3 text-status-success" /> : <Copy className="size-3" />}
          </button>
        )}
      </div>
      <AgentDisclosure id={contentId} open={expanded}>
        {expanded && (
          <div className="ml-2 max-h-72 overflow-y-auto overscroll-contain border-l border-border py-0.5 pl-3.5 pr-2">
            <div className="text-[13px] leading-[1.65] text-foreground-muted selection:bg-primary/20 space-y-2 [&_p]:text-foreground-muted [&_li]:text-foreground-muted [&_h1]:text-xs [&_h1]:font-semibold [&_h1]:text-foreground [&_h1]:mt-2.5 [&_h1]:mb-1 [&_h2]:text-xs [&_h2]:font-semibold [&_h2]:text-foreground [&_h2]:mt-2 [&_h2]:mb-1 [&_h3]:text-xs [&_h3]:font-medium [&_h3]:text-foreground/90 [&_h3]:mt-1.5 [&_h3]:mb-0.5 [&_strong]:font-semibold [&_strong]:text-foreground [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:space-y-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_ol]:space-y-0.5 [&_li]:my-0.5 [&_code]:text-3xs [&_code]:font-mono [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-surface2 [&_code]:border [&_code]:border-border/60 [&_code]:text-foreground [&_pre]:text-xs [&_pre]:my-2 [&_pre]:p-2.5 [&_pre]:rounded-lg [&_pre]:bg-surface2/90 [&_pre]:border [&_pre]:border-border/60 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:italic">
              <MarkdownContent content={content} />
              {isStreaming && (
                <span className="inline-block w-1.5 h-3.5 bg-primary/70 motion-safe:animate-pulse ml-1 translate-y-0.5" />
              )}
            </div>
          </div>
        )}
      </AgentDisclosure>
    </div>
  );
}
