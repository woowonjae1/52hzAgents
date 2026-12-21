'use client';

import * as React from 'react';
import { Hint } from '@/components/ui/hint';
import { Check, ChevronDown, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { AgentAvatar } from '@/components/agents/agent-avatar';
import { isDraftSessionId, useWorkspace } from '@/lib/workspace-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { workspaceApi } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { composerPillClass } from '@/components/ai-elements/composer-pill';
import type { AgentUsage } from '@/lib/types';
import {
  currentModelFor,
  hydrateAgentModels,
  modelsFor,
  rememberModel,
  rememberedModel,
  parseReportedModels,
  setCurrentModel,
  useAgentModels,
} from '@/lib/agent-model-store';

interface AgentModelSwitcherProps {
  agentName?: string;
  participants?: string[];
  sessionId?: string | null;
  scope?: 'session' | 'agent';
  className?: string;
}

const norm = (s: string) => s.toLowerCase();

export function extractSubProvider(m: { id: string; provider?: string }): string {
  let p = m.provider || '';
  if (m.id.startsWith('kilo/') || m.id.startsWith('opencode/')) {
    const parts = m.id.split('/');
    if (parts.length > 2) {
      p = parts[1];
    } else if (m.id.startsWith('opencode/')) {
      const sub = parts[1].split('-')[0].toLowerCase();
      if (['mimo', 'nemotron', 'ling', 'muse', 'hy3'].includes(sub)) {
        p = sub;
      }
    }
  }
  const clean = p.replace(/^~/, '').toLowerCase();
  if (clean === 'kilo' || clean === 'opencode' || clean === 'free') return '';
  return clean;
}

export function formatProviderName(cleanP: string): string {
  if (!cleanP) return '';
  switch (cleanP) {
    case 'openai': return 'OpenAI';
    case 'xai':
    case 'x-ai': return 'xAI';
    case 'anthropic': return 'Anthropic';
    case 'deepseek': return 'DeepSeek';
    case 'google': return 'Google';
    case 'qwen': return 'Qwen';
    case 'stepfun': return 'StepFun';
    case 'minimax': return 'MiniMax';
    case 'mistralai':
    case 'mistral': return 'Mistral';
    case 'meta-llama':
    case 'meta': return 'Meta';
    case 'bytedance-seed':
    case 'seed': return 'ByteDance';
    case 'mimo': return 'MiMo';
    case 'nemotron': return 'Nvidia';
    case 'ling': return 'Ling';
    case 'muse': return 'Muse';
    case 'hy3': return 'HY3';
    default: return cleanP.charAt(0).toUpperCase() + cleanP.slice(1);
  }
}

export function AgentModelSwitcher({
  agentName,
  participants,
  sessionId,
  scope = 'session',
  className,
}: AgentModelSwitcherProps) {
  const { workspaceId, agents } = useWorkspace();
  const modelState = useAgentModels();

  const [isOpen, setIsOpen] = React.useState(false);
  const [selectedAgentName, setSelectedAgentName] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [activeCategory, setActiveCategory] = React.useState<string>('all');
  const [refreshing, setRefreshing] = React.useState(false);
  const [efforts, setEfforts] = React.useState<Record<string, Pick<AgentUsage, 'available_efforts' | 'current_effort'>>>({});
  const [switchingEffort, setSwitchingEffort] = React.useState(false);

  const [switchingModel, setSwitchingModel] = React.useState(false);
  const [customModel, setCustomModel] = React.useState('');
  const [showCustom, setShowCustom] = React.useState(false);
  const [localChoices, setLocalChoices] = React.useState<Record<string, string>>({});

  const sessionScope = scope === 'session' ? sessionId : null;
  const modelFor = React.useCallback((name: string) =>
    localChoices[name] ||
    (sessionScope ? rememberedModel(sessionScope, name) : undefined) ||
    rememberedModel(null, name) ||
    currentModelFor(modelState, name),
  [localChoices, sessionScope, modelState]);

  const onlineAgents = React.useMemo(() => {
    const participantSet = new Set((participants || []).map(norm));
    return agents.filter((agent) => {
      if (agent.status !== 'online') return false;
      if (scope === 'agent') return norm(agent.agentName) === norm(agentName || '');
      return participantSet.size === 0 || participantSet.has(norm(agent.agentName));
    });
  }, [agents, agentName, participants, scope]);

  const leadAgent = onlineAgents.find((agent) => norm(agent.agentName) === norm(agentName || '')) || onlineAgents[0];

  const anyOnline = onlineAgents.length > 0;
  const offlineHint = 'No agent online — connect one to switch models';

  const agentNamesKey = React.useMemo(
    () => onlineAgents.map((a) => a.agentName).sort().join(','),
    [onlineAgents],
  );

  const load = React.useCallback(async () => {
    if (!agentNamesKey) return;
    setRefreshing(true);
    const names = agentNamesKey.split(',');
    if (workspaceId) workspaceApi.setWorkspaceId(workspaceId);
    try {
      await Promise.all(
        names.map(async (name) => {
          try {
            const usage = await workspaceApi.getAgentUsage(name);
            hydrateAgentModels(name, {
              options: parseReportedModels(usage?.available_models),
              current: usage?.current_model,
            });
            setEfforts((previous) => {
              const available = usage?.available_efforts;
              const current = usage?.current_effort;
              if (available === previous[name]?.available_efforts && current === previous[name]?.current_effort) return previous;
              return { ...previous, [name]: { available_efforts: available, current_effort: current } };
            });
          } catch {
            // An agent that does not answer keeps whatever the store holds.
          }
        }),
      );
    } finally {
      setRefreshing(false);
    }
  }, [agentNamesKey, workspaceId]);

  // Heartbeat: fold each agent's reported model list into the shared store.
  React.useEffect(() => {
    if (!agentNamesKey || scope === 'agent') return;
    let cancelled = false;

    let timer: ReturnType<typeof setInterval> | null = null;
    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const startTimer = () => {
      if (timer !== null || cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      timer = setInterval(() => { void load(); }, 30_000);
    };
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        stopTimer();
      } else {
        void load();
        startTimer();
      }
    };

    void load();
    startTimer();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      stopTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [agentNamesKey, load, scope]);

  const leadName = leadAgent?.agentName || agentName || 'agent';
  const leadCurrent = modelFor(leadName);
  const leadModels = modelsFor(modelState, leadName);

  /** What the chip reads when the lead agent has a model. */
  const leadLabel = React.useMemo(() => {
    if (!leadCurrent) return 'Default';
    if (/3\\.5/i.test(leadCurrent) && (norm(leadName) === 'antigravity' || norm(leadName) === 'agy')) {
      return leadModels[0]?.shortName || leadModels[0]?.name || 'Default';
    }
    const match = leadModels.find(
      (m) => m.id === leadCurrent || m.shortName === leadCurrent,
    );
    if (match) return match.shortName;
    return leadCurrent.includes('/') ? leadCurrent.slice(leadCurrent.indexOf('/') + 1) : leadCurrent;
  }, [leadCurrent, leadModels, leadName]);

  const othersConfigured = React.useMemo(
    () =>
      onlineAgents.filter(
        (a) => norm(a.agentName) !== norm(leadName) && !!modelFor(a.agentName),
      ).length,
    [onlineAgents, leadName, modelFor],
  );

  // Active agent selected in the left rail of the popover
  const activeAgent = React.useMemo(() => {
    if (selectedAgentName) {
      const match = onlineAgents.find((a) => norm(a.agentName) === norm(selectedAgentName));
      if (match) return match;
    }
    return leadAgent || null;
  }, [selectedAgentName, onlineAgents, leadAgent]);

  const activeAgentName = activeAgent?.agentName || '';
  const activeModels = React.useMemo(() => {
    return activeAgentName ? modelsFor(modelState, activeAgentName) : [];
  }, [modelState, activeAgentName]);
  const activeCurrentModel = activeAgentName ? modelFor(activeAgentName) : undefined;
  const activeEffort = efforts[activeAgentName];
  const effortOptions = parseReportedModels(activeEffort?.available_efforts);

  // Derive quick category filter tags for the currently selected agent
  const categories = React.useMemo(() => {
    if (!activeModels.length) return [];
    const cats: { id: string; label: string; count: number; isFree?: boolean }[] = [
      { id: 'all', label: 'All', count: activeModels.length },
    ];

    const freeCount = activeModels.filter(
      (m) => m.id.toLowerCase().includes('free') || m.name.toLowerCase().includes('free'),
    ).length;
    if (freeCount > 0) {
      cats.push({ id: 'free', label: 'Free', count: freeCount, isFree: true });
    }

    const providerMap: Record<string, { label: string; count: number }> = {};
    for (const m of activeModels) {
      const cleanP = extractSubProvider(m);
      if (cleanP) {
        if (!providerMap[cleanP]) {
          providerMap[cleanP] = { label: formatProviderName(cleanP), count: 0 };
        }
        providerMap[cleanP].count++;
      }
    }

    const sortedProviders = Object.entries(providerMap)
      .filter(([_, data]) => data.count >= 1)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 7);

    for (const [key, data] of sortedProviders) {
      cats.push({ id: key, label: data.label, count: data.count });
    }

    return cats;
  }, [activeModels]);

  // Filtered models for display
  const displayedModels = React.useMemo(() => {
    let list = activeModels;
    // A short list shows no search or filter controls, so none may apply: a
    // query typed for another agent's long list must not silently empty this
    // one from somewhere the user cannot see.
    if (activeModels.length <= 8) return list;

    if (activeCategory === 'free') {
      list = list.filter(
        (m) => m.id.toLowerCase().includes('free') || m.name.toLowerCase().includes('free'),
      );
    } else if (activeCategory !== 'all') {
      list = list.filter((m) => extractSubProvider(m) === activeCategory);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          (m.provider && m.provider.toLowerCase().includes(q)) ||
          (m.shortName && m.shortName.toLowerCase().includes(q)),
      );
    }

    return list;
  }, [activeModels, activeCategory, searchQuery]);

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (open) {
      void load();
      if (!selectedAgentName || !onlineAgents.some((a) => norm(a.agentName) === norm(selectedAgentName))) {
        setSelectedAgentName(leadName);
      }
    } else {
      setSearchQuery('');
      setActiveCategory('all');
      setShowCustom(false);
      setCustomModel('');
    }
  };

  const handleSelectModel = async (
    targetAgentName: string,
    modelId: string,
    modelName: string,
  ) => {
    if (switchingModel) return;
    setSwitchingModel(true);
    try {
      if (workspaceId) workspaceApi.setWorkspaceId(workspaceId);
      if (!isDraftSessionId(sessionScope)) {
        await workspaceApi.sendAgentControl(targetAgentName, 'set_model', {
          model: modelId,
          ...(sessionScope && { channel: sessionScope }),
        });
      }
      rememberModel(sessionScope, targetAgentName, modelId);
      if (sessionScope) setLocalChoices((previous) => ({ ...previous, [targetAgentName]: modelId }));
      else setCurrentModel(targetAgentName, modelId);
      setShowCustom(false);
      setCustomModel('');
      toast.success(`@${targetAgentName} model set to ${modelName}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not switch model');
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleSelectEffort = async (name: string, effort: string) => {
    if (!effort) return;
    setSwitchingEffort(true);
    try {
      await workspaceApi.sendAgentControl(name, 'set_effort', { effort });
      setEfforts((previous) => ({ ...previous, [name]: { ...previous[name], current_effort: effort } }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not set reasoning effort');
    } finally {
      setSwitchingEffort(false);
    }
  };

  if (!anyOnline && !agentName) return null;

  const renderAgentButton = (a: (typeof onlineAgents)[number]) => {
    const isSelected = norm(a.agentName) === norm(activeAgentName);
    const isLead = norm(a.agentName) === norm(leadName);
    const currentModel = modelFor(a.agentName);
    const count = modelsFor(modelState, a.agentName).length;

    const displayModel = currentModel
      ? (currentModel.includes('/') ? currentModel.slice(currentModel.indexOf('/') + 1) : currentModel)
      : (count > 0 ? `${count} models` : 'Default');

    return (
      <button
        key={a.agentName}
        type="button"
        onClick={() => {
          setSelectedAgentName(a.agentName);
          setActiveCategory('all');
          setShowCustom(false);
          setCustomModel('');
        }}
        className={cn(
          'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left ui-transition select-none',
          isSelected
            ? 'bg-surface3 text-foreground font-medium ring-1 ring-border shadow-xs'
            : 'text-foreground-muted hover:text-foreground hover:bg-surface2/70',
        )}
      >
        <AgentAvatar
          name={a.agentName}
          agentType={a.agentType}
          size={24}
          status={a.status}
          showStatus={true}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium truncate">@{a.agentName}</span>
            {isLead && (
              <span className="text-3xs px-1 py-0.2 rounded bg-primary/10 text-primary font-bold uppercase shrink-0">
                lead
              </span>
            )}
          </div>
          <Hint label={currentModel || 'Default'}>
            <div className="text-3xs text-muted-foreground/80 truncate mt-0.5" >
              {displayModel}
            </div>
          </Hint>
        </div>
      </button>
    );
  };

  // Progressive disclosure: each piece of the picker appears only when it has
  // something to do. Eight is about what can be scanned without searching.
  const multiAgent = onlineAgents.length > 1;
  const manyModels = activeModels.length > 8;

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Hint label={anyOnline ? `@${leadName}: ${leadLabel}${othersConfigured > 0 ? ` · ${othersConfigured} more agent${othersConfigured > 1 ? 's' : ''} set separately` : ''}` : offlineHint}>
          <button
            type="button"
            aria-label={anyOnline ? (scope === 'agent' ? 'Change agent default model' : 'Change model for this session') : offlineHint}
            disabled={!anyOnline}
            /*
              This is the first pill in the composer's bottom control row, and
              it used to be the odd one out: same geometry as its three
              neighbours, but its own fill (`--surface2`), its own border alpha
              and a `shadow-xs` none of the others carried. Four pills, three
              treatments, on one 28px row — which is the kind of thing that
              reads as "unfinished" without anyone being able to say why.

              It shares their recipe now. The only thing it adds is the
              disabled/offline state, which the others have no equivalent of.
            */
            className={cn(
              composerPillClass,
              anyOnline
                ? 'text-foreground'
                : 'opacity-60 cursor-not-allowed hover:bg-surface1 dark:hover:bg-white/[0.05]',
              className,
            )}

          >
            <span className="truncate max-w-[140px]">{anyOnline ? leadLabel : 'Offline'}</span>
            {anyOnline && othersConfigured > 0 && (
              <span className="shrink-0 text-foreground-extra-muted">+{othersConfigured}</span>
            )}
            <ChevronDown
              className={cn(
                'size-3 shrink-0',
                anyOnline ? 'text-foreground-extra-muted' : 'text-muted-foreground/40',
              )}
            />
          </button>
        </Hint>
      </PopoverTrigger>

      {/*
        SIZED BY WHAT IT HOLDS.

        This was a fixed 680×480 panel with the same furniture whatever it
        contained: a title bar (title, subtitle, "N online", a close button a
        popover does not need), an agent rail, an agent header with a count and
        a "Current:" chip that restated the checkmark on the selected row, a
        search field and a row of provider chips — to choose between two models
        for one agent. Each piece now appears only when there is something for
        it to do: the rail with more than one agent, search and filters with
        more models than fit in a glance.
      */}
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        aria-label={scope === 'agent' ? 'Agent default model' : 'Session models'}
        className={cn(
          'p-0 max-h-[min(480px,85vh)] rounded-lg bg-popover overflow-hidden flex flex-col',
          multiAgent ? 'w-[min(32rem,calc(100vw-1.5rem))]' : 'w-[min(20rem,calc(100vw-1.5rem))]',
        )}
      >
        {/* Master-Detail Body */}
        <div className="flex-1 flex min-h-0 divide-x divide-border/60">
          {/* Left Rail: Agent Selector — only when there is a choice to make */}
          {multiAgent && (
            <div className="w-28 shrink-0 overflow-y-auto bg-surface2/20 p-1.5 sm:w-[180px] sm:p-2">
              {onlineAgents.map(renderAgentButton)}
            </div>
          )}

          {/* Right Panel: Selected Agent Models */}
          <div className="flex-1 flex flex-col min-w-0 bg-popover min-h-0">
            {activeAgent ? (
              <>
                {/* Whose model this is. The count and the "Current:" chip are
                    gone — the list is right below, and the selected row has
                    its own checkmark. */}
                <div className="px-3 pt-2.5 pb-1 flex items-center justify-between gap-1.5 shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AgentAvatar
                      name={activeAgent.agentName}
                      agentType={activeAgent.agentType}
                      size={16}
                    />
                    <span className="text-2xs font-medium text-foreground-muted truncate">
                      {scope === 'agent' ? 'Default · ' : 'This session · '}@{activeAgent.agentName}
                    </span>
                  </div>
                  <Hint label="Refresh live models from upstream agent">
                    <button
                      type="button"
                      disabled={refreshing}
                      onClick={() => void load()}
                      aria-label="Refresh models"
                      className="size-6 rounded flex items-center justify-center text-foreground-extra-muted hover:text-foreground hover:bg-surface2 transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
                    >
                      <RefreshCw className={cn('size-3', refreshing && 'animate-spin text-primary')} />
                    </button>
                  </Hint>
                </div>

                {scope === 'session' && effortOptions.length > 0 && (
                  <label className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-2xs text-muted-foreground">
                    Agent reasoning effort
                    <select
                      value={activeEffort?.current_effort || ''}
                      disabled={switchingEffort}
                      onChange={(event) => void handleSelectEffort(activeAgentName, event.target.value)}
                      className="max-w-[55%] rounded-md border bg-surface0 px-2 py-1 text-foreground"
                    >
                      <option value="" disabled>Choose effort</option>
                      {effortOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                )}

                {/* Search & Category Chips — only once there is a list to search */}
                {manyModels && (
                <div className="p-2 border-b border-border/60 space-y-2 shrink-0">
                  <div className="relative flex items-center">
                    <Search className="size-3.5 absolute left-2.5 text-muted-foreground/70 pointer-events-none" />
                    <input
                      type="text"
                      placeholder={`Filter models for @${activeAgent.agentName}... (e.g. free, claude)`}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-7 py-1.5 text-[13px] bg-background rounded-md border border-input focus:outline-none focus:ring-1 focus:ring-ring text-foreground placeholder:text-muted-foreground/60"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 text-muted-foreground/60 hover:text-foreground p-0.5 rounded"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>

                  {categories.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none text-3xs">
                      {categories.map((cat) => {
                        const isActive = activeCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setActiveCategory(cat.id)}
                            className={cn(
                              'px-2 py-0.5 rounded-full whitespace-nowrap transition-colors flex items-center gap-1 select-none font-medium',
                              isActive
                                ? 'bg-foreground text-background font-semibold shadow-xs'
                                : cat.isFree
                                  ? 'bg-status-muted-success text-status-success hover:bg-status-success/25 border border-status-success/30'
                                  : 'bg-surface2 hover:bg-surface3 text-muted-foreground hover:text-foreground border border-border/60',
                            )}
                          >
                            {cat.isFree && <Sparkles className="size-2.5" />}
                            <span>{cat.label}</span>
                            <span className={cn('text-3xs opacity-70', isActive ? 'text-background' : '')}>
                              ({cat.count})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                )}

                {/* Model Items List */}
                <div className="flex-1 overflow-y-auto p-2 space-y-1 min-h-0">
                  {displayedModels.length > 0 ? (
                    displayedModels.map((m) => {
                      const isSelected =
                        !!activeCurrentModel &&
                        (activeCurrentModel === m.id || activeCurrentModel === m.shortName);
                      const isFree =
                        m.id.toLowerCase().includes('free') || m.name.toLowerCase().includes('free');

                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={switchingModel}
                          aria-pressed={isSelected}
                          onClick={() => handleSelectModel(activeAgent.agentName, m.id, m.name)}
                          className={cn(
                            'w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors text-left',
                            isSelected
                              ? 'bg-surface3 text-foreground font-semibold ring-1 ring-border/80'
                              : 'text-foreground-muted hover:text-foreground hover:bg-surface2',
                          )}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{m.name}</span>
                            {isFree && (
                              <span className="text-3xs px-1.5 py-0.2 rounded-full bg-status-muted-success text-status-success font-bold uppercase shrink-0">
                                Free
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                            {(() => {
                              const subP = extractSubProvider(m);
                              const label = formatProviderName(subP) || (m.provider && !['kilo', 'opencode'].includes(m.provider.toLowerCase()) ? m.provider : '');
                              return label ? (
                                <span className="text-3xs font-normal text-muted-foreground/80">
                                  {label}
                                </span>
                              ) : null;
                            })()}
                            {isSelected ? (
                              <Check className="size-3.5 text-primary" />
                            ) : (
                              <div className="size-3.5" />
                            )}
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="py-12 text-center text-xs text-muted-foreground space-y-1">
                      <div>No models found</div>
                      {searchQuery ? (
                        <div className="text-3xs text-muted-foreground/70">
                          No models match &ldquo;{searchQuery}&rdquo;
                        </div>
                      ) : activeModels.length === 0 ? (
                        <div className="text-3xs text-muted-foreground/70">
                          This agent runs on the default environment model
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="shrink-0 border-t border-border px-2.5 py-1.5">
                  {showCustom ? (
                    <form
                      className="flex min-w-0 gap-1.5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const model = customModel.trim();
                        if (model) void handleSelectModel(activeAgent.agentName, model, model);
                      }}
                    >
                      <Input
                        aria-label="Custom model ID"
                        value={customModel}
                        onChange={(event) => setCustomModel(event.target.value)}
                        placeholder="Provider/model ID"
                        className="h-7 min-w-0"
                        autoFocus
                      />
                      <Button type="submit" size="sm" disabled={switchingModel || !customModel.trim()}>Apply</Button>
                    </form>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowCustom(true)}>Custom model…</Button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-muted-foreground">
                Select an agent from the left to configure its model.
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
