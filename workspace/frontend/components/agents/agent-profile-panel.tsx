'use client';

import { Hint } from '@/components/ui/hint';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { useState, useEffect, useCallback } from 'react';
import { X, Copy, Check, Plus, Globe, Folder, Monitor, UserRoundCog, Cloud, Trash2, KeyRound, RefreshCw, Sparkles, ExternalLink, Terminal, ShieldCheck, ShieldX, Activity, Power, Cpu, ChevronDown, ChevronRight, Coins } from 'lucide-react';
import { useLayout } from '@/components/layout/layout-context';
import { useWorkspace } from '@/lib/workspace-context';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { parseReportedModels, type AgentModelOption } from '@/components/chat/agent-model-switcher';
import {
  currentModelFor,
  setCurrentModel as publishCurrentModel,
  useAgentModels,
} from '@/lib/agent-model-store';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { workspaceApi } from '@/lib/api';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';
import type { AgentApproval, AgentLogEntry, AgentRuntime, CloudAgentConfig, AgentUsage } from '@/lib/types';
import { isComposing } from '@/lib/ime';
import { summarizeAgentTurns, useAgentTurns } from '@/lib/use-agent-turns';

function fmtTokens(n?: number | null): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function fmtWindow(n?: number | null): string {
  if (!n || n <= 0) return 'unknown';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1024)}k`;
  return String(n);
}

export function AgentProfilePanel() {
  const { selectedAgentName, setSelectedAgentName, isMobile, setActiveRightTab, openNewThread } = useLayout();
  const { agents, refreshWorkspace, refreshAgents, workingAgentNames } = useWorkspace();
  const { rows: turnRows } = useAgentTurns();
  const { isCopied, copyToClipboard } = useCopyToClipboard();

  const agent = agents.find((a) => a.agentName === selectedAgentName);
  const agentName = agent?.agentName;
  const canConfigure = agent?.status === 'online';

  const isCloud = agent?.agentType?.startsWith('cloud:') ?? false;
  const [runtimeAction, setRuntimeAction] = useState<'connect' | 'stop' | null>(null);
  const [runtime, setRuntime] = useState<AgentRuntime | null>(null);
  const [logs, setLogs] = useState<AgentLogEntry[]>([]);
  const [approvals, setApprovals] = useState<AgentApproval[]>([]);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);
  const [currentModel, setCurrentModel] = useState<string | null>(null);
  const [availableModels, setAvailableModels] = useState<AgentModelOption[]>([]);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [customModelInput, setCustomModelInput] = useState('');
  const [isEnteringCustom, setIsEnteringCustom] = useState(false);
  const [usage, setUsage] = useState<AgentUsage | null>(null);

  const refreshDiagnostics = useCallback(async () => {
    if (!agentName || loadingDiagnostics) return;
    setLoadingDiagnostics(true);
    try {
      const [nextRuntime, nextLogs, nextApprovals] = await Promise.allSettled([
        workspaceApi.getAgentRuntime(agentName),
        workspaceApi.listAgentLogs(agentName, 20),
        workspaceApi.listAgentApprovals('pending'),
      ]);
      if (nextRuntime.status === 'fulfilled') setRuntime(nextRuntime.value);
      if (nextLogs.status === 'fulfilled') setLogs(nextLogs.value);
      if (nextApprovals.status === 'fulfilled') setApprovals(nextApprovals.value.filter((approval) => approval.agentName === agentName));
    } finally {
      setLoadingDiagnostics(false);
    }
  }, [agentName, loadingDiagnostics]);

  const offlineHint = 'Agent offline — connect it first';
  useEffect(() => {
    if (!agentName || !canConfigure) return;
    let active = true;
    workspaceApi.getAgentUsage(agentName).then((data) => {
      if (!active || !data) return;
      setUsage(data);
      setCurrentModel(data.current_model || null);
      setAvailableModels(parseReportedModels(data.available_models));
    }).catch(() => {});
    return () => { active = false; };
  }, [agentName, canConfigure]);

  /*
    Mirror a switch made on another surface into this panel's own state.
    `currentModel` drives five render sites here; syncing the one value is
    less invasive than threading the store through all of them.
  */
  const modelState = useAgentModels();
  const sharedModel = agent ? currentModelFor(modelState, agent.agentName) : undefined;
  useEffect(() => {
    if (sharedModel && sharedModel !== currentModel) setCurrentModel(sharedModel);
  }, [sharedModel, currentModel]);

  const handleSwitchModel = async (newModelId: string) => {
    if (!agent || switchingModel || !canConfigure) return;
    setSwitchingModel(true);
    try {
      await workspaceApi.sendAgentControl(agent.agentName, 'set_model', { model: newModelId });
      setCurrentModel(newModelId);
      // And to the shared store, so the composer chip agrees without
      // waiting for its own poll.
      publishCurrentModel(agent.agentName, newModelId);
      toast.success(`@${agent.agentName} model switched to ${newModelId}`);
    } catch (e) {
      toast.error(`Could not switch model: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSwitchingModel(false);
    }
  };

  const resolveApproval = useCallback(async (approval: AgentApproval, status: 'approved' | 'rejected') => {
    try {
      await workspaceApi.resolveAgentApproval(approval.id, status);
      setApprovals((current) => current.filter((item) => item.id !== approval.id));
      toast.success(status === 'approved' ? 'Approval granted' : 'Approval rejected');
    } catch {
      toast.error('Failed to resolve approval');
    }
  }, []);

  // Cloud agent config
  const [cloudConfig, setCloudConfig] = useState<CloudAgentConfig | null>(null);
  useEffect(() => {
    if (!isCloud || !agent) { setCloudConfig(null); return; }
    workspaceApi.listCloudAgents().then((configs) => {
      setCloudConfig(configs.find((c) => c.agentName === agent.agentName) || null);
    }).catch((error) => {
      // An empty cloud panel used to be indistinguishable from a failed request.
      // eslint-disable-next-line no-console
      console.error('[agent-profile] could not load cloud agent config:', error);
    });
  }, [isCloud, agent?.agentName]);

  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const handleRemoveAgent = useCallback(async () => {
    if (!agent) return;
    try {
      if (isCloud) await workspaceApi.removeCloudAgent(agent.agentName);
      else await workspaceApi.removeAgent(agent.agentName);
      toast.success(`Removed @${agent.agentName}`);
      setSelectedAgentName(null);
      await refreshAgents();
    } catch (error) {
      toast.error('Failed to remove agent');
      throw error;
    }
  }, [agent, isCloud, refreshAgents, setSelectedAgentName]);

  // Inline API key update
  const [editingKey, setEditingKey] = useState(false);
  const [newApiKey, setNewApiKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const handleUpdateApiKey = useCallback(async () => {
    if (!agent || !newApiKey) return;
    setSavingKey(true);
    try {
      await workspaceApi.updateCloudAgent(agent.agentName, { apiKey: newApiKey });
      toast.success('API key updated');
      setEditingKey(false);
      setNewApiKey('');
      workspaceApi.listCloudAgents().then((configs) => {
        setCloudConfig(configs.find((c) => c.agentName === agent.agentName) || null);
      }).catch((error) => {
        // eslint-disable-next-line no-console
        console.error('[agent-profile] could not refresh cloud agent config:', error);
      });
    } catch {
      toast.error('Failed to update API key');
    } finally {
      setSavingKey(false);
    }
  }, [agent, newApiKey]);

  useEffect(() => { setEditingKey(false); setNewApiKey(''); }, [agent?.agentName]);

  // Description state — local draft + save
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [descDirty, setDescDirty] = useState(false);

  // Sync description when agent changes
  useEffect(() => {
    if (agent) {
      setDescription(agent.description || '');
      setDescDirty(false);
    }
  }, [agent?.agentName, agent?.description]);

  const handleSaveDescription = useCallback(async () => {
    if (!agent || !descDirty) return;
    setSaving(true);
    try {
      await workspaceApi.updateMember(agent.agentName, { description });
      await refreshWorkspace();
      setDescDirty(false);
      toast.success('Description saved');
    } catch {
      toast.error('Failed to save description');
    } finally {
      setSaving(false);
    }
  }, [agent, description, descDirty, refreshWorkspace]);

  const [togglingAutostart, setTogglingAutostart] = useState(false);

  const handleToggleAutostart = useCallback(async () => {
    if (!agent) return;
    const nextAutostart = !agent.autostart;
    setTogglingAutostart(true);
    try {
      await workspaceApi.updateMember(agent.agentName, { autostart: nextAutostart });
      await refreshWorkspace();
      toast.success(nextAutostart ? `@${agent.agentName} will connect on launch` : `@${agent.agentName} will not connect on launch`);
    } catch {
      toast.error('Could not update autostart');
    } finally {
      setTogglingAutostart(false);
    }
  }, [agent, refreshWorkspace]);

  if (!agent) return null;

  const isOnline = agent.status === 'online';
  const turns = summarizeAgentTurns(turnRows, agent.agentName);
  const isWorking = isOnline && (turns.reported ? turns.running.length > 0 : workingAgentNames.has(agent.agentName));
  const handleRuntimeAction = async (action: 'connect' | 'stop') => {
    setRuntimeAction(action);
    try {
      if (action === 'connect') {
        await workspaceApi.launchAgent(agent.agentName);
        toast.success(`@${agent.agentName} is starting`);
        await refreshAgents();
      } else {
        await workspaceApi.sendAgentControl(agent.agentName, 'stop', { channel: turns.running[0]?.channelName });
        toast.success(`Asked @${agent.agentName} to stop`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Agent action failed');
    } finally {
      setRuntimeAction(null);
    }
  };

  // Capitalize agent type for display (e.g. "claude" → "Claude", "cloud:openai" → "Cloud: OpenAI")
  const displayType = isCloud
    ? `Cloud: ${(agent.agentType || '').replace('cloud:', '').charAt(0).toUpperCase()}${(agent.agentType || '').replace('cloud:', '').slice(1)}`
    : agent.agentType
      ? agent.agentType.charAt(0).toUpperCase() + agent.agentType.slice(1)
      : 'Unknown';

  const infoItems = isCloud
    ? [
        { icon: <Cloud className="size-3.5" />, label: 'Type', value: displayType },
        { icon: <Monitor className="size-3.5" />, label: 'Model', value: cloudConfig?.model || '—' },
        { icon: <Globe className="size-3.5" />, label: 'API Key', value: cloudConfig?.apiKeyMasked || '—' },
        { icon: <UserRoundCog className="size-3.5" />, label: 'Agent ID', value: `52hz:${agent.agentName}`, copyable: true },
      ]
    : [
        { icon: <Monitor className="size-3.5" />, label: 'Type', value: displayType },
        { icon: <Globe className="size-3.5" />, label: 'Server', value: agent.serverHost || '—' },
        { icon: <Folder className="size-3.5" />, label: 'Folder', value: agent.workingDir || '—' },
        { icon: <UserRoundCog className="size-3.5" />, label: 'Agent ID', value: `52hz:${agent.agentName}`, copyable: true },
      ];

  return (
    <>
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/10 z-10"
        onClick={() => setSelectedAgentName(null)}
      />

      {/* Panel — full-width on mobile, 320px sidebar on desktop */}
      <div role="dialog" aria-label="Agent Profile" className={cn(
        'absolute top-0 right-0 bottom-0 bg-background border-l shadow-xl z-20 flex flex-col animate-in slide-in-from-right duration-200',
        isMobile ? 'left-0 w-full' : 'w-[320px]'
      )}>
        {/* Close button with window controls inset clearance */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2 border-b border-border/40 pe-[max(1rem,var(--window-controls-inset,0px))]">
          <span className="text-3xs font-mono font-medium text-foreground-extra-muted uppercase tracking-wider">Agent Profile</span>
          <Hint label="Close (Esc)">
            <button
              type="button"
              onClick={() => setSelectedAgentName(null)}
              className="size-7 flex items-center justify-center rounded-md hover:bg-surface2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </Hint>
        </div>

        {/* Profile header */}
        <div className="px-5 pb-4">
          <div className="flex items-center gap-3">
            <AgentAvatar name={agent.agentName} size={40} status={agent.status} showStatus />
            <div className="flex-1 min-w-0">
              <h3 className="text-base font-semibold leading-tight truncate">{agent.agentName}</h3>
              <div className="flex items-center gap-1.5 mt-1">
                <span className={cn(
                  'inline-flex items-center gap-1 text-2xs px-1.5 py-px rounded font-medium',
                    isOnline ? 'bg-status-success/10 text-status-success' : 'bg-muted text-muted-foreground'
                )}>
                  <span className={cn('size-1.5 rounded-full', isOnline ? 'bg-status-success' : 'bg-foreground-extra-muted')} />
                  {isWorking ? 'working' : agent.status}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-3.5 space-y-3">
          {/* Description */}
          <div className="rounded-lg border overflow-hidden">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium">Description</span>
            </div>
            <div className="p-3">
              <textarea
                className="w-full text-sm leading-relaxed bg-transparent resize-none placeholder:text-muted-foreground/50 min-h-[60px]"
                placeholder={`Describe what ${agent.agentName} does so other agents know when to delegate work...`}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setDescDirty(true);
                }}
                onBlur={handleSaveDescription}
                rows={3}
              />
              {descDirty && (
                <div className="flex justify-end mt-1.5">
                  <button
                    onClick={handleSaveDescription}
                    disabled={saving}
                    className="text-2xs px-2.5 py-1 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 font-medium transition-colors"
                  >
                    {saving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Connection Details */}
          <div className="rounded-lg border overflow-hidden">
            <div className="px-3.5 py-2.5 border-b">
              <span className="text-xs font-medium">Connection Details</span>
            </div>
            <div className="divide-y">
              {infoItems.map((item) => (
                <div key={item.label} className="flex items-start gap-3 px-3.5 py-3">
                  <div className="flex items-center gap-1.5 shrink-0 w-[80px] pt-px">
                    <span className="text-muted-foreground">{item.icon}</span>
                    <span className="text-xs text-muted-foreground">{item.label}</span>
                  </div>
                  <div className="flex-1 min-w-0 flex items-start gap-1">
                    <span className={cn(
                      'text-sm break-all leading-snug',
                      item.label !== 'Type' ? 'font-mono' : 'font-medium capitalize'
                    )}>
                      {item.value}
                    </span>
                    {item.copyable && (
                      <Hint label={`Copy ${item.label}`}>
                        <button
                          className="size-6 shrink-0 flex items-center justify-center rounded hover:bg-surface2 text-muted-foreground transition-colors mt-px"
                          onClick={() => copyToClipboard(item.value)}
                        >
                          {isCopied ? <Check className="size-3" /> : <Copy className="size-3" />}
                        </button>
                      </Hint>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Autostart on Launch Toggle */}
          <div className="rounded-lg border overflow-hidden">
            <div className="px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Power className={cn('size-4 shrink-0', agent.autostart ? 'text-primary' : 'text-muted-foreground')} />
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">Connect on launch</div>
                  <div className="text-3xs text-muted-foreground mt-0.5">Start and connect this agent when the app opens.</div>
                </div>
              </div>
              <Hint label={agent.autostart ? 'Click to turn off' : 'Click to turn on'}>
                <Switch
                  size="sm"
                  checked={agent.autostart}
                  onCheckedChange={handleToggleAutostart}
                  disabled={togglingAutostart}
                  aria-label="Connect on launch"
                  className="shrink-0"
                />
              </Hint>
            </div>
          </div>

          {/* Model Configuration Card */}
          <div className="rounded-lg border overflow-hidden">
            <div className="px-3.5 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Cpu className="size-3 text-primary" />
                <span className="text-xs font-medium">Model Configuration</span>
              </div>
              {switchingModel && <RefreshCw className="size-3 animate-spin text-muted-foreground" />}
            </div>
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-2xs text-muted-foreground">Model</span>
                <span className="text-xs font-mono font-medium text-foreground truncate max-w-[180px]">
                  {currentModel || 'Environment default'}
                </span>
              </div>

              <div className="pt-1">
                <DropdownMenu onOpenChange={(open) => { if (!open) { setIsEnteringCustom(false); setCustomModelInput(''); } }}>
                  <DropdownMenuTrigger asChild>
                    <Hint label={canConfigure ? undefined : offlineHint}>
                      <button
                        type="button"
                        disabled={switchingModel || !canConfigure}
                        className={cn(
                          'w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors',
                          canConfigure
                            ? 'bg-surface2/60 hover:bg-surface2 text-foreground'
                            : 'bg-surface2/30 text-muted-foreground/60 cursor-not-allowed',
                          'disabled:opacity-50'
                        )}
                      >
                        <span className="truncate">
                          {availableModels.find((m) => m.id === currentModel)?.name || currentModel || 'Choose a model…'}
                        </span>
                        <ChevronDown className="size-3 text-muted-foreground ml-1 shrink-0" />
                      </button>
                    </Hint>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-72 sm:w-80 p-1 bg-surface1/95 backdrop-blur-xl max-h-[380px] overflow-y-auto">
                    {availableModels.map((m) => (
                      <DropdownMenuItem
                        key={m.id}
                        onClick={() => handleSwitchModel(m.id)}
                        className={cn(
                          'flex items-center justify-between px-2 py-1.5 text-xs rounded',
                          currentModel === m.id && 'font-bold text-primary bg-surface3'
                        )}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{m.name}</span>
                          {(m.id.toLowerCase().includes('free') || m.name.toLowerCase().includes('free')) && (
                            <span className="text-3xs px-1.5 py-0.2 rounded-full bg-status-muted-success text-status-success font-bold uppercase shrink-0">
                              Free
                            </span>
                          )}
                        </div>
                        {currentModel === m.id && <Check className="size-3 text-primary ml-1 shrink-0" />}
                      </DropdownMenuItem>
                    ))}

                    {isEnteringCustom ? (
                      <div
                        className="p-1.5 space-y-1.5 mt-2"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={customModelInput}
                          onChange={(e) => setCustomModelInput(e.target.value)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (isComposing(e)) return;
                            if (e.key === 'Enter' && customModelInput.trim()) {
                              handleSwitchModel(customModelInput.trim());
                              setIsEnteringCustom(false);
                              setCustomModelInput('');
                            } else if (e.key === 'Escape') {
                              setIsEnteringCustom(false);
                              setCustomModelInput('');
                            }
                          }}
                          placeholder="Model ID, e.g. o3, claude-sonnet-4, deepseek-r1"
                          className="w-full px-2 py-1 text-2xs font-mono rounded border bg-surface2 focus:ring-1 focus:ring-primary/40 text-foreground"
                          autoFocus
                        />
                        <div className="flex gap-1 justify-end">
                          <button
                            type="button"
                            onClick={() => { setIsEnteringCustom(false); setCustomModelInput(''); }}
                            className="px-2 py-0.5 text-3xs rounded border hover:bg-surface2 text-muted-foreground"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={!customModelInput.trim()}
                            onClick={() => {
                              if (customModelInput.trim()) {
                                handleSwitchModel(customModelInput.trim());
                                setIsEnteringCustom(false);
                                setCustomModelInput('');
                              }
                            }}
                            className="px-2 py-0.5 text-3xs rounded bg-primary text-primary-foreground font-medium disabled:opacity-50"
                          >
                            Confirm
                          </button>
                        </div>
                      </div>
                    ) : (
                      <DropdownMenuItem
                        onSelect={(e) => {
                          e.preventDefault();
                          setIsEnteringCustom(true);
                          setCustomModelInput(currentModel || '');
                        }}
                        className="flex items-center justify-between px-2 py-1.5 text-xs rounded text-muted-foreground hover:text-foreground border-t border-border/60 mt-1"
                      >
                        <span>Custom model…</span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

            </div>
          </div>

          {usage && (
            <div className="rounded-lg border overflow-hidden">
              <div className="px-3.5 py-2.5 flex items-center justify-between border-b border-border/60">
                <div className="flex items-center gap-1.5">
                  <Coins className="size-3 text-primary" />
                  <span className="text-xs font-medium">Token Usage & Context</span>
                </div>

              </div>
              <div className="p-3.5 space-y-2.5">
                <div className="grid grid-cols-2 gap-2 text-2xs">
                  <div className="p-2 rounded-lg bg-surface2/40 border border-border/60">
                    <div className="text-3xs text-muted-foreground">Context Window</div>
                    <div className="font-semibold font-mono tabular-nums text-foreground mt-0.5">
                      {fmtWindow(usage?.context_window_size)}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-surface2/40 border border-border/60">
                    <div className="text-3xs text-muted-foreground">Last Prompt</div>
                    <div className="font-semibold font-mono tabular-nums text-foreground mt-0.5">
                      {usage?.last_prompt_tokens ? fmtTokens(usage.last_prompt_tokens) : '—'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-2xs">
                  <div className="p-2 rounded-lg bg-surface2/40 border border-border/60">
                    <div className="text-3xs text-muted-foreground">Total Tokens</div>
                    <div className="font-semibold font-mono tabular-nums text-foreground mt-0.5">
                      {usage?.total_tokens ? fmtTokens(usage.total_tokens) : '—'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-surface2/40 border border-border/60">
                    <div className="text-3xs text-muted-foreground">Prompt / Comp</div>
                    <div className="font-mono text-3xs tabular-nums text-muted-foreground mt-0.5 truncate">
                      {usage?.total_prompt_tokens || usage?.total_completion_tokens
                        ? `${fmtTokens(usage?.total_prompt_tokens)} / ${fmtTokens(usage?.total_completion_tokens)}`
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Cloud config management */}
          {isCloud && cloudConfig && (
            <div className="rounded-lg border overflow-hidden">
              <div className="px-3.5 py-2.5 border-b">
                <span className="text-xs font-medium">Cloud Configuration</span>
              </div>
              <div className="p-3 space-y-3">
                {/* API Key */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-2xs text-muted-foreground">API Key</span>
                    {!editingKey && (
                      <button
                        onClick={() => setEditingKey(true)}
                        className="flex items-center gap-1 text-3xs text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <KeyRound className="size-2.5" />
                        Update
                      </button>
                    )}
                  </div>
                  {editingKey ? (
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        value={newApiKey}
                        onChange={(e) => setNewApiKey(e.target.value)}
                        placeholder="New API key..."
                        className="flex-1 min-w-0 px-2 py-1.5 text-xs font-mono rounded border bg-transparent focus:ring-1 focus:ring-foreground/20"
                        autoFocus
                      />
                      <button
                        onClick={handleUpdateApiKey}
                        disabled={savingKey || !newApiKey}
                        className="px-2 py-1.5 text-3xs font-medium rounded bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
                      >
                        {savingKey ? <RefreshCw className="size-2.5 animate-spin" /> : 'Save'}
                      </button>
                      <button
                        onClick={() => { setEditingKey(false); setNewApiKey(''); }}
                        className="px-2 py-1.5 text-3xs font-medium rounded border hover:bg-surface2 transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-mono text-muted-foreground">{cloudConfig.apiKeyMasked}</span>
                  )}
                </div>

                {/* System prompt (if set) */}
                {cloudConfig.systemPrompt && (
                  <div>
                    <span className="text-2xs text-muted-foreground">System Prompt</span>
                    <p className="text-xs text-foreground mt-1 whitespace-pre-wrap line-clamp-3">{cloudConfig.systemPrompt}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          <details
            className="group overflow-hidden rounded-lg border border-border"
            onToggle={(event) => {
              if (event.currentTarget.open) void refreshDiagnostics();
            }}
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 [&::-webkit-details-marker]:hidden">
              <Activity className="size-3 text-foreground-muted" />
              <span className="flex-1 text-xs font-medium">Runtime &amp; approvals</span>
              <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
            </summary>
            <div className="divide-y border-t border-border" aria-busy={loadingDiagnostics}>
              <div className="px-3.5 py-2.5 text-xs flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Bridge health</span>
                <div className="flex items-center gap-2">
                  {runtime ? (
                  <span className={cn('font-medium capitalize', runtime.healthStatus === 'healthy' ? 'text-status-success' : runtime.healthStatus === 'unhealthy' ? 'text-status-danger' : 'text-status-warning')}>
                    {runtime.processStatus} · {runtime.healthStatus}
                  </span>
                  ) : <span className="text-muted-foreground">{loadingDiagnostics ? 'Loading…' : 'No runtime report'}</span>}
                  <Button type="button" variant="ghost" mode="icon" size="sm" className="size-6" aria-label="Refresh diagnostics" onClick={() => void refreshDiagnostics()} disabled={loadingDiagnostics}>
                    <RefreshCw className={cn('size-3', loadingDiagnostics && 'animate-spin')} />
                  </Button>
                </div>
              </div>
              {runtime?.lastError && <p className="px-3.5 py-2 text-2xs text-status-danger bg-surface2 break-words">{runtime.lastError}</p>}
              {approvals.map((approval) => (
                <div key={approval.id} className="px-3.5 py-2.5">
                  <div className="text-xs font-medium break-words">Approval: {approval.action}</div>
                  <div className="mt-2 flex gap-1.5">
                    <button onClick={() => void resolveApproval(approval, 'approved')} className="inline-flex items-center gap-1 px-2 py-1 text-3xs rounded bg-status-success text-white hover:bg-status-success/85"><ShieldCheck className="size-3" />Approve</button>
                    <button onClick={() => void resolveApproval(approval, 'rejected')} className="inline-flex items-center gap-1 px-2 py-1 text-3xs rounded border text-status-danger hover:bg-surface3"><ShieldX className="size-3" />Reject</button>
                  </div>
                </div>
              ))}
              {logs.slice(0, 5).map((entry) => (
                <div key={entry.id} className="px-3.5 py-2 text-2xs font-mono flex gap-1.5">
                  <Terminal className={cn('size-3 shrink-0 mt-0.5', entry.level === 'error' ? 'text-status-danger' : 'text-muted-foreground')} />
                  <span className="break-all">{entry.message}</span>
                </div>
              ))}
            </div>
          </details>

          {/* Installed Skills */}
          {(() => {
            const installed: string[] = (agent.enabledSkills as Record<string, unknown>)?.installed as string[] || [];
            if (installed.length === 0) return null;
            const SI = 'https://cdn.jsdelivr.net/npm/simple-icons@latest/icons';
            const SKILL_LOGOS: Record<string, { name: string; logo: string }> = {
              'claude-api': { name: 'Claude API', logo: `${SI}/anthropic.svg` },
              'openai-sdk': { name: 'OpenAI SDK', logo: `${SI}/openai.svg` },
              'langchain': { name: 'LangChain', logo: `${SI}/langchain.svg` },
              'mcp-builder': { name: 'MCP Builder', logo: `${SI}/anthropic.svg` },
              'skill-creator': { name: 'Skill Creator', logo: `${SI}/anthropic.svg` },
              'ai-sdk': { name: 'Vercel AI SDK', logo: `${SI}/vercel.svg` },
              'nextjs': { name: 'Next.js', logo: `${SI}/nextdotjs.svg` },
              'angular': { name: 'Angular', logo: `${SI}/angular.svg` },
              'vue': { name: 'Vue.js', logo: `${SI}/vuedotjs.svg` },
              'svelte': { name: 'Svelte', logo: `${SI}/svelte.svg` },
              'tailwindcss': { name: 'Tailwind CSS', logo: `${SI}/tailwindcss.svg` },
              'frontend-design': { name: 'Frontend Design', logo: `${SI}/anthropic.svg` },
              'fastapi': { name: 'FastAPI', logo: `${SI}/fastapi.svg` },
              'django': { name: 'Django', logo: `${SI}/django.svg` },
              'graphql': { name: 'GraphQL', logo: `${SI}/graphql.svg` },
              'postgresql': { name: 'PostgreSQL', logo: `${SI}/postgresql.svg` },
              'mongodb': { name: 'MongoDB', logo: `${SI}/mongodb.svg` },
              'redis': { name: 'Redis', logo: `${SI}/redis.svg` },
              'prisma': { name: 'Prisma', logo: `${SI}/prisma.svg` },
              'supabase': { name: 'Supabase', logo: `${SI}/supabase.svg` },
              'firebase': { name: 'Firebase', logo: `${SI}/firebase.svg` },
              'github-actions': { name: 'GitHub Actions', logo: `${SI}/githubactions.svg` },
              'sentry': { name: 'Sentry', logo: `${SI}/sentry.svg` },
              'jest': { name: 'Jest', logo: `${SI}/jest.svg` },
              'pytest': { name: 'pytest', logo: `${SI}/pytest.svg` },
              'cypress': { name: 'Cypress', logo: `${SI}/cypress.svg` },
              'stripe': { name: 'Stripe', logo: `${SI}/stripe.svg` },
              'notion': { name: 'Notion', logo: `${SI}/notion.svg` },
              'jira': { name: 'Jira', logo: `${SI}/jira.svg` },
              'shopify': { name: 'Shopify', logo: `${SI}/shopify.svg` },
              'zapier': { name: 'Zapier', logo: `${SI}/zapier.svg` },
              'docx': { name: 'Word Documents', logo: `${SI}/microsoftword.svg` },
              'xlsx': { name: 'Spreadsheets', logo: `${SI}/microsoftexcel.svg` },
              'pptx': { name: 'Presentations', logo: `${SI}/microsoftpowerpoint.svg` },
              'pdf': { name: 'PDF Processing', logo: `${SI}/adobeacrobatreader.svg` },
              'sn-deep-research': { name: 'SenseNova Deep Research', logo: 'https://avatars.githubusercontent.com/u/215225587' },
              'sn-infographic': { name: 'SenseNova Infographic', logo: 'https://avatars.githubusercontent.com/u/215225587' },
              'sn-ppt-entry': { name: 'SenseNova PPT', logo: 'https://avatars.githubusercontent.com/u/215225587' },
              'sn-da-excel-workflow': { name: 'SenseNova Excel Analysis', logo: 'https://avatars.githubusercontent.com/u/215225587' },
              'sn-image-base': { name: 'SenseNova Image Gen', logo: 'https://avatars.githubusercontent.com/u/215225587' },
              'sn-md-to-html-report': { name: 'SenseNova HTML Report', logo: 'https://avatars.githubusercontent.com/u/215225587' },
            };
            return (
              <div className="rounded-lg border overflow-hidden">
                <div className="px-3.5 py-2.5 flex items-center gap-1.5">
                  <Sparkles className="size-3 text-status-warning" />
                  <span className="text-xs font-medium">Installed Skills</span>
                  <span className="text-3xs text-muted-foreground ml-auto">{installed.length}</span>
                </div>
                <div className="divide-y">
                  {installed.map(skillId => {
                    const info = SKILL_LOGOS[skillId];
                    return (
                      <div key={skillId} className="flex items-center gap-2.5 px-3.5 py-2.5">
                        <div className="size-6 rounded bg-muted/60 flex items-center justify-center shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {info ? <img src={info.logo} alt="" className="h-3.5 w-3.5 object-contain dark:invert" /> : <Sparkles className="size-3 text-muted-foreground" />}
                        </div>
                        <span className="text-sm font-medium flex-1 truncate">{info?.name || skillId}</span>
                        <a
                          href={`https://github.com/${skillId.includes('-') ? 'TerminalSkills/skills/tree/main/skills/' : 'anthropics/skills/tree/main/skills/'}${skillId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-muted-foreground hover:text-foreground transition-colors"
                        >
                          <ExternalLink className="size-3" />
                        </a>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

        </div>

        {/* Footer actions */}
        <div className="px-3.5 py-3 border-t">
          <div className="flex flex-wrap items-center gap-2">
            {!isCloud && !isOnline && (
              <Button
                type="button"
                size="sm"
                disabled={runtimeAction !== null || agent.status === 'launching'}
                onClick={() => void handleRuntimeAction('connect')}
              >
                {runtimeAction === 'connect' || agent.status === 'launching' ? 'Starting…' : 'Reconnect'}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant={isOnline ? 'primary' : 'ghost'}
              onClick={() => void openNewThread({ agentName: agent.agentName })}
            >
              <Plus className="size-3" />
              {isOnline ? 'Start chat' : 'New draft'}
            </Button>
            {isWorking && (
              <Button type="button" size="sm" variant="outline" disabled={runtimeAction !== null} onClick={() => void handleRuntimeAction('stop')}>
                Stop
              </Button>
            )}
            <Hint label="Remove agent">
              <Button
                type="button"
                size="sm"
                mode="icon"
                variant="ghost"
                aria-label="Remove agent"
                onClick={() => setShowRemoveConfirm(true)}
                className="ms-auto hover:text-status-danger"
              >
                <Trash2 className="size-3" />
              </Button>
            </Hint>
            <ConfirmDialog
              open={showRemoveConfirm}
              onOpenChange={setShowRemoveConfirm}
              title={isCloud ? 'Remove Cloud Agent' : 'Remove Agent'}
              targetName={agent.agentName}
              description={isCloud ? 'Its saved configuration and credentials will be removed.' : 'The agent will be removed from this workspace.'}
              confirmLabel="Remove"
              onConfirm={handleRemoveAgent}
            />
          </div>
        </div>
      </div>
    </>
  );
}
