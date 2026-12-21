import type { WorkspaceAgent } from './types';

export interface AssignmentPlan {
  version: 1;
  context: string;
  items: { agent: string; instruction: string }[];
}

export function isAssignmentPlan(plan: AssignmentPlan | undefined): plan is AssignmentPlan {
  return plan?.version === 1 && typeof plan.context === 'string' &&
    Array.isArray(plan.items) && plan.items.length > 1 &&
    plan.items.every((item) => typeof item?.agent === 'string' && typeof item.instruction === 'string');
}

// Only a line-leading mention starts a new assignment. Inline references,
// e-mail addresses and fenced examples belong to the current instruction.
export function parseAssignments(text: string, agents: WorkspaceAgent[]) {
  const roster = new Map(agents.map((agent) => [agent.agentName.toLowerCase(), agent]));
  const plan: AssignmentPlan = { version: 1, context: '', items: [] };
  const assigned = new Set<string>();
  let error = '';
  let fence = '';
  for (const line of text.split('\n')) {
    const delimiter = line.trimStart().match(/^```|^~~~/)?.[0];
    if (delimiter) fence = fence === delimiter ? '' : fence || delimiter;
    const match = !fence && line.match(/^[ \t]*@([\w-]+)(?=$|[\s:：])[:：\s]*(.*)$/);
    if (match && match[1].toLowerCase() !== 'knowledge') {
      const agent = roster.get(match[1].toLowerCase());
      const name = agent?.agentName ?? match[1];
      if (agent?.status !== 'online') error ||= `@${name} is unavailable`;
      if (assigned.has(name)) error ||= `Combine the instructions for @${name}`;
      assigned.add(name);
      plan.items.push({ agent: name, instruction: match[2] });
    } else {
      const last = plan.items.at(-1);
      if (last) last.instruction += '\n' + line;
      else plan.context += line + '\n';
    }
  }
  plan.context = plan.context.trim();
  for (const item of plan.items) {
    item.instruction = item.instruction.trim();
    if (!item.instruction) error ||= `Add an instruction for @${item.agent}`;
  }
  if (plan.items.length < 2) error ||= 'Start each task on a new line with @agent and an instruction.';
  return { plan, error };
}
