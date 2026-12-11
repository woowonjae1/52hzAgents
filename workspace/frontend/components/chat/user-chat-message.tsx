'use client';

import { memo, useCallback } from 'react';
import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { Message, MessageBubble, MessageContent, MessageFooter, MessageHeader } from '@/components/ui/ai-elements';
import { cn } from '@/lib/utils';
import { Copy, Check, X, Quote, FileCode, Pencil } from 'lucide-react';
import { copyWithToast } from '@/lib/desktop';
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from '@/components/ui/context-menu';
import { MarkdownContent } from './markdown-content';
import { MessageAttachments, type Attachment } from './message-attachments';
import type { WorkspaceMessage } from '@/lib/types';

interface UserChatMessageProps {
  message: WorkspaceMessage;
  agentNames: string[];
  workingDir?: string;
  hideHeader?: boolean;
  currentUser: { id: string; name: string };
  timestamp: string | null;
  attachments: Attachment[];
  onReusePrompt?: (message: WorkspaceMessage) => void;
  onRegenerate?: (message: WorkspaceMessage) => void;
  onQuoteReply?: (message: WorkspaceMessage) => void;
}

export const UserChatMessage = memo(function UserChatMessage({
  message,
  agentNames,
  workingDir,
  hideHeader = false,
  currentUser,
  timestamp,
  attachments,
  onReusePrompt,
  onRegenerate,
  onQuoteReply,
}: UserChatMessageProps) {
  const currentUserId = currentUser.id.trim();
  const senderId = (message.senderId || '').replace(/^human:/, '').trim();
  const isCurrentUser = Boolean(
    (currentUserId && senderId === currentUserId) ||
    (currentUser.name.trim().toLowerCase() && message.senderName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
  );

  const handleCopyPlain = useCallback(() => {
    void copyWithToast(message.content, 'Copied plain text');
  }, [message.content]);

  const handleCopyMarkdown = useCallback(() => {
    void copyWithToast(message.content, 'Copied markdown source');
  }, [message.content]);

  const handleQuote = useCallback(() => {
    if (onQuoteReply) {
      onQuoteReply(message);
    } else {
      const quoted = message.content
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      void copyWithToast(`${quoted}\n\n`, 'Quoted to clipboard');
    }
  }, [onQuoteReply, message]);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Message
          align="end"
          className={cn(
            'group/usermsg relative select-text selectable',
            hideHeader ? 'py-1' : 'py-2',
            !hideHeader && 'mt-1.5',
          )}
        >
          <MessageContent className="max-w-[min(86%,45rem)] gap-1">
            {!hideHeader && !isCurrentUser && <MessageHeader className="pe-1">{message.senderName}</MessageHeader>}
            <MessageBubble>
              <div className="reading-prose font-normal">
                <MarkdownContent
                  content={message.content}
                  agentNames={agentNames}
                  sessionId={message.sessionId}
                  workingDir={workingDir}
                />
                <MessageAttachments items={attachments} />
              </div>
            </MessageBubble>

            {/* Minimalist Hover Actions & Status Row */}
            <MessageFooter className="gap-2 pe-1.5 select-none">
              {isCurrentUser && message.deliveryStatus && (
                <span className="text-3xs font-mono">
                  {message.deliveryStatus === 'sending' && (
                    <span className="event-running text-foreground-extra-muted">Sending…</span>
                  )}
                  {message.deliveryStatus === 'confirmed' && (
                    <span className="text-foreground-extra-muted/70 inline-flex items-center gap-0.5">
                      <Check className="size-2.5" />
                    </span>
                  )}
                  {message.deliveryStatus === 'failed' && (
                    <span className="text-destructive font-medium inline-flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-0.5">
                        <X className="size-2.5" />
                        <span>Failed</span>
                      </span>
                      {onReusePrompt && (
                        <button
                          type="button"
                          onClick={() => onReusePrompt(message)}
                          className="underline underline-offset-2 hover:text-foreground transition-colors ml-0.5 cursor-pointer"
                        >
                          Restore
                        </button>
                      )}
                      {onRegenerate && (
                        <button
                          type="button"
                          onClick={() => onRegenerate(message)}
                          className="underline underline-offset-2 hover:text-foreground transition-colors cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                    </span>
                  )}
                </span>
              )}

              {timestamp && (
                <span className="text-3xs text-foreground-extra-muted/70 font-mono tabular-nums">
                  {timestamp}
                </span>
              )}

              <div className="order-first flex items-center gap-1 opacity-0 group-hover/usermsg:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
                {onReusePrompt && (
                  <Hint label="Edit as new message">
                    <Button
                      type="button"
                      variant="ghost"
                      mode="icon"
                      size="sm"
                      onClick={() => onReusePrompt(message)}
                      className="size-6"
                      aria-label="Edit as new message"
                    >
                      <Pencil className="size-3" />
                    </Button>
                  </Hint>
                )}
                <Hint label="Copy Plain Text">
                  <Button
                    type="button"
                    variant="ghost"
                    mode="icon"
                    size="sm"
                    onClick={handleCopyPlain}
                    className="size-6"
                    aria-label="Copy plain text"
                  >
                    <Copy className="size-3" />
                  </Button>
                </Hint>
                <Hint label="Quote Reply">
                  <Button
                    type="button"
                    variant="ghost"
                    mode="icon"
                    size="sm"
                    onClick={handleQuote}
                    className="size-6"
                    aria-label="Quote reply"
                  >
                    <Quote className="size-3" />
                  </Button>
                </Hint>
              </div>
            </MessageFooter>
          </MessageContent>
        </Message>
      </ContextMenuTrigger>
      <ContextMenuContent className="ai-elements-theme w-56">
        <ContextMenuItem onClick={handleCopyPlain}>
          <Copy className="size-4 mr-2 text-muted-foreground" />
          <span>Copy Plain Text</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={handleCopyMarkdown}>
          <FileCode className="size-4 mr-2 text-muted-foreground" />
          <span>Copy Markdown Source</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={handleQuote}>
          <Quote className="size-4 mr-2 text-muted-foreground" />
          <span>Quote Reply</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});
