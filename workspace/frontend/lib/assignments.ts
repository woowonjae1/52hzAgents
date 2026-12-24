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

export function validateAssignments(plan: AssignmentPlan, agents: WorkspaceAgent[]) {
  const assigned = new Set<string>();
  for (const { agent, instruction } of plan.items) {
    if (!agents.some((item) => item.agentName === agent && item.status === 'online')) return `@${agent} is unavailable`;
    if (assigned.has(agent)) return `Combine the instructions for @${agent}`;
    if (!instruction.trim()) return `Add an instruction for @${agent}`;
    assigned.add(agent);
  }
  return plan.items.length < 2 ? 'Start each task with @agent and an instruction.' : '';
}

// A line starting with an agent can contain several assignments. Inline
// mentions in ordinary prose are left in the current instruction.
export function parseAssignments(text: string, agents: WorkspaceAgent[]) {
  const roster = new Map(agents.map((agent) => [agent.agentName.toLowerCase(), agent]));
  const plan: AssignmentPlan = { version: 1, context: '', items: [] };
  let fence = '';
  for (const line of text.split('\n')) {
    const delimiter = line.trimStart().match(/^```|^~~~/)?.[0];
    if (delimiter) fence = fence === delimiter ? '' : fence || delimiter;
    const match = !fence && !delimiter && line.trimStart().match(/^@([\w.-]+)(?=$|[\s:：])[:：\s]*/);
    if (match && match[1].toLowerCase() !== 'knowledge') {
      const body = line.trimStart().slice(match[0].length);
      const boundaries = [...body.matchAll(/(`+[^`]*`+)|(?:^|[ \t])@([\w.-]+)(?=$|[\s:：])[:：\s]*/g)]
        .filter((part) => part[2] && roster.has(part[2].toLowerCase()));
      let agent = roster.get(match[1].toLowerCase())?.agentName ?? match[1];
      let offset = 0;
      for (const part of boundaries) {
        plan.items.push({ agent, instruction: body.slice(offset, part.index) });
        agent = roster.get(part[2].toLowerCase())!.agentName;
        offset = part.index + part[0].length;
      }
      plan.items.push({ agent, instruction: body.slice(offset) });
    } else {
      const last = plan.items.at(-1);
      if (last) last.instruction += '\n' + line;
      else plan.context += line + '\n';
    }
  }
  plan.context = plan.context.trim();
  for (const item of plan.items) {
    item.instruction = item.instruction.trim();
  }
  return plan;
}
