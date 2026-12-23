'use client';

import { memo } from 'react';
import { Reasoning } from '@/components/ai-elements/reasoning';
import { ListTree } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranscriptExecution } from './execution-navigation';
import { AgentTranscriptRow } from './agent-transcript-row';
import { MarkdownContent } from './markdown-content';
import type { WorkspaceMessage, WorkspaceAgent } from '@/lib/types';

interface ThinkingMessageProps {
  sender: string;
  messages: WorkspaceMessage[];
  agents?: WorkspaceAgent[];
  /**
   * The agent has since posted its reply, so this trace is history. Drops the
   * live-streaming affordance; the block keeps its slot and its header, and the
   * reply renders directly beneath it.
   */
  settled?: boolean;
}

function isPlaceholder(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t === '' || t === 'thinking...' || t === 'thinking';
}

export const ThinkingMessage = memo(function ThinkingMessage({ sender, messages, agents, settled = false }: ThinkingMessageProps) {
  const navigation = useTranscriptExecution();
  const summaryMessage = messages.find((message) => message.content && !isPlaceholder(message.content) && !message.metadata.reply_preview);
  const reveal = navigation?.focus && messages.some((message) => message.messageId === navigation.focus?.messageId) ? navigation.focus : null;
  const texts = messages.map((m) => m.content).filter((t) => t && !isPlaceholder(t));
  if (texts.length === 0) return null;

  const combinedContent = (() => {
    let result = '';
    for (const text of texts) {
      if (!text) continue;
      if (!result) {
        result = text;
        continue;
      }
      if (result.endsWith('\n\n') || text.startsWith('\n\n')) {
        result = result + text;
      } else if (result.endsWith('\n') || text.startsWith('\n')) {
        result = result + '\n' + text.trimStart();
      } else if (/[。！？.!?\n]$/.test(result.trimEnd())) {
        result = result.trimEnd() + '\n\n' + text.trimStart();
      } else {
        const needsSpace = /[a-zA-Z0-9]$/.test(result) && /^[a-zA-Z0-9]/.test(text);
        result = result + (needsSpace ? ' ' : '') + text;
      }
    }
    return result;
  })();
  const isReplyPreview = messages.every((m) => m.metadata?.reply_preview === true);
  const startTime = messages[0]?.createdAt ? new Date(messages[0].createdAt).getTime() : undefined;
  // Both ends of the run, so the settled block can report how long the thought
  // took rather than how long ago it happened. `Reasoning` cannot work this out
  // for itself -- it only ever sees `startTime` -- and reading `Date.now()`
  // against that is what made an old reply claim `Thought 1367.1s`.
  const lastAt = messages[messages.length - 1]?.createdAt;
  const durationMs =
    startTime && lastAt && messages.length > 1
      ? Math.max(0, new Date(lastAt).getTime() - startTime) || undefined
      : undefined;
  const agent = agents?.find((a) => a.agentName === sender);

  return (
    <AgentTranscriptRow name={sender} agentType={agent?.agentType} className="group/agentmsg py-2">
      {/*
        A run that is entirely `reply_preview` is the answer arriving early,
        not reasoning — so it renders as prose, with no "Thought" heading and
        no disclosure. This path is only reachable while the run is still
        live: once the real message lands, `chat-messages.tsx` drops these
        outright, which is what stops the same text appearing twice.

        `every`, not `some`: a run holding any genuine reasoning stays in the
        disclosure. Showing a duplicate is a lesser fault than hiding the
        model's actual thinking, so the ambiguous case errs that way.
      */}
      {isReplyPreview ? (
        <div className="text-sm leading-relaxed text-foreground">
          <MarkdownContent content={combinedContent} />
          {!settled && <span className="streaming-cursor" aria-hidden />}
        </div>
      ) : (
        <Reasoning
          content={combinedContent}
          startTime={startTime}
          durationMs={durationMs}
          isStreaming={!settled}
          defaultExpanded={false}
          reveal={reveal}
          actions={navigation && summaryMessage && (
            <Button type="button" variant="ghost" mode="icon" size="sm" className="size-7"
              title="Locate reasoning in execution" aria-label="Locate reasoning in execution"
              onClick={() => navigation.inspect(summaryMessage.messageId)}>
              <ListTree aria-hidden className="size-3.5" />
            </Button>
          )}
        />
      )}
    </AgentTranscriptRow>
  );
});

