import { ArrowUpRight, Plug } from 'lucide-react';
import { Button } from '@/components/ui/button';

const providers = [
  {
    name: 'Meta Muse',
    method: 'Custom connector',
    description: 'Muse can use tools you authorize through a custom connector.',
    href: 'https://platform.muse.ai/docs',
  },
  {
    name: 'OpenAI Dots',
    method: 'ChatGPT plugin',
    description: 'Using a custom MCP plugin with your Dot depends on your account’s plugin access.',
    href: 'https://developers.openai.com/training/walkthroughs/dots/work-and-codex',
  },
  {
    name: 'Google Gemini',
    method: 'Custom MCP app',
    description: 'Gemini can connect to an MCP app to use its tools in a chat or task.',
    href: 'https://support.google.com/gemini/answer/17209137',
  },
] as const;

export function PersonalAgentsPanel() {
  return (
    <section aria-labelledby="personal-agents-title" className="mx-auto w-full max-w-5xl p-3 @md:p-5 @xl:p-7">
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex gap-3 border-b border-border p-3 @md:p-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Plug aria-hidden className="size-4" />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 id="personal-agents-title" className="text-base font-semibold tracking-tight">Personal Agents</h2>
            <p className="max-w-prose text-sm text-muted-foreground">Task handoff from personal agents is not yet available in this workspace.</p>
          </div>
        </div>
        <ul className="divide-y divide-border">
          {providers.map(({ name, method, description, href }) => (
            <li key={name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3 @md:p-4">
              <div className="min-w-0 flex-auto space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h3 className="text-sm font-medium">{name}</h3>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{method}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
              </div>
              <Button asChild variant="outline" size="sm">
                <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${name} documentation (opens in a new tab)`}>
                  Documentation <ArrowUpRight aria-hidden />
                </a>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
