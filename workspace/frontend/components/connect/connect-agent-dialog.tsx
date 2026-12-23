'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ChevronRight, CircleCheck, Cloud, Copy, Laptop2, Loader2, Plug, Search, Terminal } from 'lucide-react';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, InputWrapper } from '@/components/ui/input';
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
import type { AgentCatalogEntry, WorkspaceAgent } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace-context';
import { AcpSetupFields } from './acp-setup-fields';
import { CloudAgentConnect } from './cloud-agent-connect';

type ConnectionMethod = 'local' | 'cloud' | 'terminal';
const connectionMethods: { value: ConnectionMethod; label: string; icon: typeof Laptop2 }[] = [
  { value: 'local', label: 'Local', icon: Laptop2 },
  { value: 'cloud', label: 'Cloud API', icon: Cloud },
  { value: 'terminal', label: 'Terminal', icon: Terminal },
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
      <DialogContent className="max-h-[85dvh] max-w-2xl gap-0 overflow-y-auto p-0">
        <DialogHeader className="mb-0 border-b border-border bg-surface2 px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-selection text-primary"><Plug aria-hidden className="size-4" /></span>Connect an agent</DialogTitle>
          <DialogDescription className="sr-only">Choose how the agent will connect to this workspace.</DialogDescription>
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
    <div className="grid min-h-0 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <div className="border-b border-border bg-surface2 p-3 sm:border-b-0 sm:border-r">
        <SegmentedControl options={connectionMethods} value={method} onValueChange={setMethod} aria-label="Connection method"
          className="h-auto w-full items-stretch border-none bg-transparent p-0 max-sm:[&>button]:flex-1 sm:flex-col sm:[&>button]:justify-start [&>button]:h-9 [&>button]:rounded-lg" />
      </div>
      <div className="min-w-0 p-4 sm:p-5">
        {method === 'local' && <LocalAgentConnect runtimes={runtimes} starting={starting} launch={launch} />}
        {method === 'cloud' && <CloudAgentConnect />}
        {method === 'terminal' && <TerminalAgentConnect runtimes={runtimes} />}
      </div>
    </div>
  );
}

const aliases: Record<string, string> = { chatgpt: 'codex', openai: 'codex', agy: 'antigravity', kilo: 'kilocode' };

function runtimeType(type = '') {
  const key = type.toLowerCase();
  return aliases[key] ?? key;
}

function LocalAgentConnect({ runtimes, starting, launch }: { runtimes: AgentCatalogEntry[]; starting: string | null; launch: LocalLaunch }) {
  const { agents } = useWorkspace();
  const { setAgentConnectOpen, setSelectedAgentName, setViewMode } = useLayout();
  const [search, setSearch] = useState('');
  const [acpOpen, setAcpOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [permission, setPermission] = useState<AcpPermissionMode>('ask');

  const registeredAgents = (name: string, matchType = true) =>
    agents.filter((agent) =>
      agent.agentName.toLowerCase() === name.toLowerCase() ||
      (matchType && runtimeType(agent.agentType || agent.agentName) === runtimeType(name)),
    );
  const statusFor = (matching: WorkspaceAgent[]) => {
    return matching.some((agent) => agent.status === 'online') ? 'online' :
      matching.some((agent) => agent.status === 'launching') ? 'launching' : 'offline';
  };
  const manage = (matching: WorkspaceAgent[]) => {
    setAgentConnectOpen(false);
    if (matching.length === 1) setSelectedAgentName(matching[0].agentName);
    else setViewMode('home');
  };

  const acpName = acpAgentName(command);
  const acpStatus = statusFor(registeredAgents(acpName, false));
  const connectAcp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (command.trim() && acpStatus === 'offline') void launch(acpName, 'acp', acpAgentEnv(command, permission));
  };

  const query = search.trim().toLowerCase();
  const matchingRuntimes = runtimes.filter(({ name, label }) =>
    name.toLowerCase().includes(query) || label.toLowerCase().includes(query)
  );

  return (
    <div className="space-y-2.5">
      <InputWrapper variant="md" className="gap-2 shadow-none">
        <Search aria-hidden className="size-4 text-muted-foreground" />
        <Input
          aria-label="Search runtimes"
          placeholder="Search runtimes…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </InputWrapper>
      {matchingRuntimes.length === 0 && (
        <p role="status" className="px-1 py-3 text-[13px] text-muted-foreground">No matching runtimes.</p>
      )}
      <ul aria-label="Local runtimes" className="max-h-[min(26rem,45dvh)] divide-y divide-border overflow-y-auto overscroll-contain rounded-xl border border-border bg-card">
        {matchingRuntimes.map((runtime) => {
          const matching = registeredAgents(runtime.name);
          const status = statusFor(matching);
          const launching = starting === runtime.name || status === 'launching';
          return (
            <li key={runtime.name} className="flex min-h-12 items-center gap-2.5 px-3 py-1.5">
              <AgentAvatar name={runtime.name} agentType={runtime.name} size={24} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{runtime.label}</span>
              {runtime.name === 'acp' ? (
                <Button type="button" size="sm" variant="ghost" aria-expanded={acpOpen} onClick={() => setAcpOpen(!acpOpen)}>
                  {acpOpen ? 'Hide setup' : 'Set up'}
                </Button>
              ) : launching || status === 'online' ? (
                <span role="status" aria-label={`${launching ? 'Starting' : 'Connected'} ${runtime.label}`} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {launching ? <Loader2 className="size-3.5 animate-spin" /> : <CircleCheck className="size-3.5 text-status-success" />}
                  {launching ? 'Starting…' : 'Connected'}
                </span>
              ) : matching.length > 0 ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => manage(matching)} aria-label={`Manage ${runtime.label}`}>
                  Manage
                  <ChevronRight className="size-3" />
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Connect ${runtime.label}`}
                  disabled={starting !== null}
                  onClick={() => void launch(runtime.name, runtime.name)}
                >
                  Connect
                  <ChevronRight className="size-3" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {acpOpen && (
        <form className="space-y-3 rounded-md border border-border bg-surface2 p-3" onSubmit={connectAcp}>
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
  const { setAgentConnectOpen, setViewMode } = useLayout();
  const [runtime, setRuntime] = useState(runtimes[0]?.name ?? '');
  const [endpoint, setEndpoint] = useState(getApiBaseUrl);
  const [command, setCommand] = useState('');
  const [permission, setPermission] = useState<AcpPermissionMode>('ask');
  const [showCommand, setShowCommand] = useState(false);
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

  if (!token) {
    return (
      <div className="rounded-lg border border-border bg-muted p-3">
        <p className="text-sm font-medium">Workspace token required</p>
        <p className="mt-1 text-xs text-muted-foreground">Check your credentials before generating a connection command.</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-3"
          onClick={() => {
            setAgentConnectOpen(false);
            setViewMode('settings');
          }}
        >
          Open workspace settings
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Run the command on the machine where WWJ and the runtime are installed.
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
      <details className="group rounded-lg bg-muted px-3 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium [&::-webkit-details-marker]:hidden">
          Connection address
          <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <div className="space-y-1 pt-2">
          <Label htmlFor="terminal-endpoint">Workspace URL</Label>
          <Input id="terminal-endpoint" type="url" value={endpoint} onChange={(event) => setEndpoint(event.target.value)} />
          <p className="text-xs text-muted-foreground">Use an address reachable from the machine running WWJ.</p>
        </div>
      </details>
      {isAcp && (
        <AcpSetupFields command={command} onCommandChange={setCommand} permissionMode={permission} onPermissionModeChange={setPermission} />
      )}
      {runtime && (!isAcp || command.trim()) && !launchCommand && (
        <p className="text-xs text-muted-foreground">Enter an HTTP or HTTPS workspace URL.</p>
      )}
      {launchCommand && (
        <>
          {showCommand && <pre id="terminal-connect-command" className="select-all whitespace-pre-wrap break-all rounded-md bg-muted p-3 font-mono text-xs">{launchCommand}</pre>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" aria-expanded={showCommand} aria-controls="terminal-connect-command" onClick={() => setShowCommand(!showCommand)}>
              {showCommand ? 'Hide command' : 'Show command'}
            </Button>
            <Button type="button" size="sm" onClick={() => void copy()}><Copy className="size-3.5" />Copy command</Button>
          </div>
        </>
      )}
    </div>
  );
}
