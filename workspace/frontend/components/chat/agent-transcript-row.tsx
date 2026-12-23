import type { ReactNode } from 'react';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { cn } from '@/lib/utils';

export function AgentTranscriptRow({
  name, agentType, hideHeader, meta, children, className,
}: {
  name: string;
  agentType?: string | null;
  hideHeader?: boolean;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-agent-transcript-row className={cn('grid w-full min-w-0 grid-cols-[1.625rem_minmax(0,1fr)] gap-x-2.5', className)}>
      <div aria-hidden="true">
        {!hideHeader && <AgentAvatar name={name} agentType={agentType} size={26} tile />}
      </div>
      <div className="min-w-0">
        {!hideHeader && (
          <div className="mb-1 flex min-h-[1.625rem] min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 select-none">
            <span title={name} className="min-w-0 truncate text-sm font-semibold leading-tight text-foreground">{name}</span>
            {meta}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
