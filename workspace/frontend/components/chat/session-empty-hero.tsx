'use client';

import { FileDiff, Terminal, Search, ArrowUpRight, SquarePen } from 'lucide-react';
import type { ReactNode } from 'react';

const prompts = [
  { icon: FileDiff, title: 'Refactor & review', prompt: 'Review the core architecture and recent changes. Identify risks and suggest focused improvements.' },
  { icon: Terminal, title: 'Run tests', prompt: 'Run the relevant tests and explain any failures.' },
  { icon: Search, title: 'Explore project', prompt: 'Explain the project structure and trace the main entry points.' },
];

interface SessionEmptyHeroProps {
  onlineAgentCount: number;
  agentActionLabel: string;
  onAgentAction: () => void;
  onSelectPrompt: (prompt: string) => void;
  children: ReactNode;
}

export function SessionEmptyHero({ onlineAgentCount, agentActionLabel, onAgentAction, onSelectPrompt, children }: SessionEmptyHeroProps) {
  return (
    <div data-chat-empty-hero className="mx-auto my-auto w-full max-w-[45rem] overflow-y-auto px-5 py-9 sm:px-10">
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-selection text-primary">
          <SquarePen aria-hidden className="size-5" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Start a task</h1>
      </div>
      <div data-empty-composer-dock>{children}</div>
      {onlineAgentCount === 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          No agents online
          <button type="button" onClick={onAgentAction} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            {agentActionLabel}<ArrowUpRight className="size-3.5" />
          </button>
        </div>
      ) : (
        <div data-empty-suggestions className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {prompts.map(({ icon: Icon, title, prompt }) => (
            <button key={title} onClick={() => onSelectPrompt(prompt)}
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-border bg-surface2 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:border-selection-border hover:bg-selection focus-visible:ring-2 focus-visible:ring-ring/45">
              <Icon aria-hidden className="size-3.5 shrink-0 text-primary" /><span className="min-w-0">{title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
