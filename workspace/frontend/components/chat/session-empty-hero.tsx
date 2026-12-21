'use client';

import { FileDiff, Terminal, Search, ArrowUpRight } from 'lucide-react';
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
    <div data-chat-empty-hero className="mx-auto my-auto w-full max-w-[43rem] overflow-y-auto px-5 py-10 sm:px-8">
      <h1 className="mb-5 text-[26px] font-semibold tracking-tight sm:text-[30px]">
        What can I help you build?
      </h1>
      <div data-empty-composer-dock>{children}</div>
      {onlineAgentCount === 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          No agents online
          <button type="button" onClick={onAgentAction} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            {agentActionLabel}<ArrowUpRight className="size-3.5" />
          </button>
        </div>
      ) : (
        <div data-empty-suggestions className="mt-4 flex flex-wrap gap-2">
          {prompts.map(({ icon: Icon, title, prompt }) => (
            <button key={title} onClick={() => onSelectPrompt(prompt)}
              className="inline-flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/45">
              <Icon className="size-3.5" />{title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
