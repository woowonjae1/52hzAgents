'use client';

import { useRef, useState, type FormEvent } from 'react';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useLayout } from '@/components/layout/layout-context';
import {
  acpAgentEnv,
  acpAgentName,
  agentConnectCommand,
  type AcpPermissionMode,
  useAgentCatalog,
  withAcpRuntime,
} from '@/lib/agent-catalog';
import { workspaceApi } from '@/lib/api';
import { getApiBaseUrl } from '@/lib/config';
import { toast } from '@/lib/toast';
import type { AgentCatalogEntry } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace-context';
import { AcpSetupFields } from './acp-setup-fields';
import { CloudAgentConnect } from './cloud-agent-connect';

type ConnectionMethod = 'local' | 'cloud' | 'terminal';
const connectionMethods: { value: ConnectionMethod; label: string }[] = [
  { value: 'local', label: 'Local' },
  { value: 'cloud', label: 'Cloud API' },
  { value: 'terminal', label: 'Terminal' },
];

export function ConnectAgentDialog() {
  const { agentConnectOpen, setAgentConnectOpen } = useLayout();
  const { refreshAgents } = useWorkspace();
  const inFlight = useRef(false);
  const [starting, setStarting] = useState<string | null>(null);
  const launch = async (name: string, agentType: string, env?: Record<string, string>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setStarting(name);
    try {
      await workspaceApi.launchAgent(name, undefined, { agentType, env });
      toast.info(`Starting @${name}. It will appear online once it connects.`);
      await refreshAgents();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Could not start @${name}`);
    } finally {
      inFlight.current = false;
      setStarting(null);
    }
  };

  return (
    <Dialog open={agentConnectOpen} onOpenChange={setAgentConnectOpen}>
      <DialogContent className="max-h-[85dvh] max-w-xl gap-3 overflow-y-auto">
        <DialogHeader className="mb-1">
          <DialogTitle>Connect an agent</DialogTitle>
          <DialogDescription>Start a local runtime, add a cloud API, or connect with WWJ.</DialogDescription>
        </DialogHeader>
        <ConnectAgentContent starting={starting} launch={launch} />
      </DialogContent>
    </Dialog>
  );
}

type LocalLaunch = (name: string, agentType: string, env?: Record<string, string>) => Promise<void>;

function ConnectAgentContent({ starting, launch }: { starting: string | null; launch: LocalLaunch }) {
  const [method, setMethod] = useState<ConnectionMethod>('local');
  const { catalog } = useAgentCatalog();
  const runtimes = withAcpRuntime(catalog);

  return (
    <>
      <SegmentedControl options={connectionMethods} value={method} onValueChange={setMethod} aria-label="Connection method" />
      {method === 'local' && <LocalAgentConnect runtimes={runtimes} starting={starting} launch={launch} />}
      {method === 'cloud' && <CloudAgentConnect />}
      {method === 'terminal' && <TerminalAgentConnect runtimes={runtimes} />}
    </>
  );
}

const aliases: Record<string, string> = { chatgpt: 'codex', openai: 'codex', agy: 'antigravity', kilo: 'kilocode' };

function runtimeType(type = '') {
  const key = type.toLowerCase();
  return aliases[key] ?? key;
}

function LocalAgentConnect({ runtimes, starting, launch }: { runtimes: AgentCatalogEntry[]; starting: string | null; launch: LocalLaunch }) {
  const { agents } = useWorkspace();
  const [acpOpen, setAcpOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [permission, setPermission] = useState<AcpPermissionMode>('ask');

  const statusFor = (name: string, type = name, matchRuntime = true) => {
    const matching = agents.filter((agent) =>
      agent.agentName.toLowerCase() === name.toLowerCase() ||
      (matchRuntime && runtimeType(agent.agentType ?? undefined) === runtimeType(type)),
    );
    return matching.some((agent) => agent.status === 'online') ? 'online' :
      matching.some((agent) => agent.status === 'launching') ? 'launching' : 'offline';
  };

  const acpName = acpAgentName(command);
  const acpStatus = statusFor(acpName, 'acp', false);
  const connectAcp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (command.trim() && acpStatus === 'offline') void launch(acpName, 'acp', acpAgentEnv(command, permission));
  };

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border">
        {runtimes.map((runtime) => {
          const status = statusFor(runtime.name);
          const label = starting === runtime.name || status === 'launching' ? 'Starting…' :
            status === 'online' ? 'Connected' : 'Connect';
          return (
            <li key={runtime.name} className="flex items-center gap-3 py-2.5">
              <AgentAvatar name={runtime.name} agentType={runtime.name} size={28} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{runtime.label}</span>
              {runtime.name === 'acp' ? (
                <Button type="button" size="sm" variant="outline" aria-expanded={acpOpen} onClick={() => setAcpOpen(!acpOpen)}>
                  {acpOpen ? 'Hide setup' : 'Set up'}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`${label} ${runtime.label}`}
                  disabled={starting !== null || status !== 'offline'}
                  onClick={() => void launch(runtime.name, runtime.name)}
                >
                  {label}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {acpOpen && (
        <form className="space-y-3 rounded-md border border-border p-3" onSubmit={connectAcp}>
          <AcpSetupFields command={command} onCommandChange={setCommand} permissionMode={permission} onPermissionModeChange={setPermission} />
          <Button type="submit" size="sm" disabled={!command.trim() || starting !== null || acpStatus !== 'offline'}>
            {starting === acpName || acpStatus === 'launching' ? 'Starting…' : acpStatus === 'online' ? 'Connected' : 'Connect ACP agent'}
          </Button>
        </form>
      )}
    </div>
  );
}

function TerminalAgentConnect({ runtimes }: { runtimes: AgentCatalogEntry[] }) {
  const { token } = useWorkspace();
  const [runtime, setRuntime] = useState(runtimes[0]?.name ?? '');
  const [endpoint, setEndpoint] = useState(getApiBaseUrl);
  const [command, setCommand] = useState('');
  const [permission, setPermission] = useState<AcpPermissionMode>('ask');
  const isAcp = runtime === 'acp';

  const launchCommand = token && runtime && (!isAcp || command.trim())
    ? agentConnectCommand({
        name: isAcp ? acpAgentName(command) : `my-${runtime}`,
        token,
        runtime,
        endpoint,
        env: isAcp ? acpAgentEnv(command, permission) : undefined,
      })
    : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(launchCommand);
      toast.success('Command copied');
    } catch {
      toast.error('Could not copy. Select the command to copy it manually.');
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Run the command on the machine where WWJ and the runtime are installed. Use a workspace URL that machine can reach.
      </p>
      <div className="space-y-1">
        <Label htmlFor="terminal-runtime">Runtime</Label>
        <Select value={runtime} onValueChange={setRuntime}>
          <SelectTrigger id="terminal-runtime"><SelectValue /></SelectTrigger>
          <SelectContent>
            {runtimes.map((entry) => <SelectItem key={entry.name} value={entry.name}>{entry.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="terminal-endpoint">Workspace URL</Label>
        <Input id="terminal-endpoint" type="url" value={endpoint} onChange={(event) => setEndpoint(event.target.value)} />
      </div>
      {isAcp && (
        <AcpSetupFields command={command} onCommandChange={setCommand} permissionMode={permission} onPermissionModeChange={setPermission} />
      )}
      {token && runtime && (!isAcp || command.trim()) && !launchCommand && (
        <p className="text-xs text-muted-foreground">Enter an HTTP or HTTPS workspace URL.</p>
      )}
      {!token && <p className="text-xs text-muted-foreground">A workspace token is required to generate the command.</p>}
      {launchCommand && (
        <>
          <pre className="select-all whitespace-pre-wrap break-all rounded-md bg-surface2 p-3 font-mono text-xs">{launchCommand}</pre>
          <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>Copy command</Button>
        </>
      )}
    </div>
  );
}
