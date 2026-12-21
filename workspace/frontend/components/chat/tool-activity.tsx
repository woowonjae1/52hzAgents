import type { AgentActivityTool } from '@/components/agents/agent-activity';
import { EventLinePre } from '@/components/ai-elements/event-line';
import type { WorkspaceMessage } from '@/lib/types';
import { prettyToolArgs, toolAction, type ParsedStep } from './step-parser';

function readFields(args: string): Record<string, unknown> | null {
  if (!args.trimStart().startsWith('{')) return null;
  try {
    const value = JSON.parse(args);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function ToolDetails({ fields, raw, output, failed }: {
  fields: [string, unknown][];
  raw?: string;
  output: unknown;
  failed: boolean;
}) {
  const entries = [...fields];
  if (raw) entries.push(['Input', prettyToolArgs(raw)]);
  if (output != null && output !== '') entries.push(['Output', output]);
  return (
    <dl className="mb-1.5 grid min-w-0 gap-2 border-l border-border py-1 pl-3">
      {entries.map(([name, value], i) => {
        const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
        return (
          <div key={i} className="min-w-0 text-xs">
            <dt className="mb-0.5 capitalize text-muted-foreground">{name.replace(/_/g, ' ')}</dt>
            <dd className="min-w-0 select-text">
              {text.includes('\n') || text.length > 100 ? (
                <EventLinePre tone={failed && name === 'Output' ? 'bad' : 'default'} className="max-h-40 border-0 p-2">{text}</EventLinePre>
              ) : <code className="break-all text-foreground">{text}</code>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

// Keep the target in the row. Only extra inputs and actual tool output
// need a disclosure, including when a start and a finish have been paired.
export function toolActivity(id: string, step: ParsedStep, message: WorkspaceMessage, running: boolean): AgentActivityTool {
  const { metadata } = message;
  const display = step.toolDisplay || 'Tool';
  const action = toolAction(display);
  const args = step.args?.trim() || '';
  const fields = readFields(args);
  const entries = Object.entries(fields ?? {});
  const targetKeys = action === 'run' ? ['command', 'cmd']
    : ['read', 'edit', 'write'].includes(action) ? ['file_path', 'filePath', 'path']
    : ['query', 'pattern', 'url'];
  const key = targetKeys.find((k) => typeof fields?.[k] === 'string' && (fields[k] as string).trim());
  const target = key ? fields?.[key] as string : undefined;
  const summary = (step.summary || '').replace(/ · failed$/, '').trim();
  const prefix = [display, action].find((verb) => summary.toLowerCase().startsWith(verb.toLowerCase() + ' '));
  const label = prefix ? summary.slice(prefix.length).trim() : summary;
  const raw = !fields && args ? args : undefined;
  const extra = entries.filter(([name]) => name !== key);
  const output = metadata.tool_output ?? metadata.tool_result;
  const state = String(metadata.tool_status ?? metadata.status ?? '').toLowerCase();
  const status = ['failed', 'error', 'timed_out'].includes(state) ? 'failed'
    : ['blocked', 'denied'].includes(state) ? 'blocked'
    : running ? 'running' : 'ok';
  const hasDetail = extra.length > 0 || raw || (output != null && output !== '');
  return {
    id, type: 'tool', action, status,
    copyValue: ['read', 'edit', 'write', 'run'].includes(action) ? target : undefined,
    target: target ?? (label.toLowerCase() === display.toLowerCase() || label.startsWith('{') || label.startsWith('[') ? '' : label),
    detail: hasDetail ? (
      <ToolDetails fields={extra} raw={raw} output={output} failed={status === 'failed'} />
    ) : undefined,
  };
}
