'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { workspaceApi } from '@/lib/api';
import { toast } from '@/lib/toast';
import type { CloudAgentConfig, CloudAgentProvider } from '@/lib/types';
import { useWorkspace } from '@/lib/workspace-context';

export function CloudAgentConnect() {
  const { workspaceId, refreshAgents } = useWorkspace();
  const [providers, setProviders] = useState<CloudAgentProvider[]>([]);
  const [agents, setAgents] = useState<CloudAgentConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [providerId, setProviderId] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const mutation = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    Promise.allSettled([workspaceApi.getCloudProviders(), workspaceApi.listCloudAgents()])
      .then(([providerResult, agentResult]) => {
        if (cancelled) return;
        if (providerResult.status === 'fulfilled') setProviders(providerResult.value);
        if (agentResult.status === 'fulfilled') setAgents(agentResult.value);
        setLoadError(providerResult.status === 'rejected' || agentResult.status === 'rejected');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [workspaceId, loadAttempt]);

  const provider = providers.find((entry) => entry.name === providerId);
  const custom = providerId === 'custom';
  const modelId = model.trim();
  const modelName = provider?.models.find((entry) => entry.id === modelId)?.label || modelId;
  const defaultName = cloudAgentName(modelName, agents);

  const selectProvider = (value: string) => {
    setProviderId(value);
    setModel(providers.find((entry) => entry.name === value)?.models[0]?.id ?? '');
    setKey('');
    setEndpoint('');
    setName('');
    setPrompt('');
  };

  const canSave = !loading && !saving && !!(providerId && modelId && key.trim()) && (!custom || !!endpoint.trim());

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave || mutation.current) return;
    mutation.current = true;
    setSaving(true);
    try {
      const agent = await workspaceApi.addCloudAgent({
        provider: providerId,
        model: modelId,
        agentName: name.trim() || defaultName,
        apiKey: key.trim(),
        baseUrl: endpoint.trim() || undefined,
        systemPrompt: prompt.trim() || undefined,
      });
      setAgents((previous) => [...previous, agent]);
      setKey('');
      setName('');
      toast.success(`Saved @${agent.agentName}`);
      void refreshAgents();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save cloud agent');
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removing || mutation.current) return;
    mutation.current = true;
    try {
      await workspaceApi.removeCloudAgent(removing);
      setAgents((previous) => previous.filter((agent) => agent.agentName !== removing));
      void refreshAgents();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not remove cloud agent');
      throw error;
    } finally {
      mutation.current = false;
    }
  };

  return (
    <div className="space-y-4">
      {loading && <p role="status" className="text-xs text-muted-foreground">Loading cloud agents…</p>}
      {loadError && (
        <p role="status" className="text-xs text-muted-foreground">
          Some cloud data could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Retry</button>
        </p>
      )}
      <form className="space-y-3" onSubmit={save}>
        <div className="space-y-1">
          <Label htmlFor="cloud-provider">Provider</Label>
          <Select value={providerId} onValueChange={selectProvider} disabled={saving}>
            <SelectTrigger id="cloud-provider"><SelectValue placeholder="Choose a provider" /></SelectTrigger>
            <SelectContent>
              {providers.filter((entry) => entry.name !== 'custom').map((entry) => (
                <SelectItem key={entry.name} value={entry.name}>{entry.label}</SelectItem>
              ))}
              <SelectItem value="custom">OpenAI-compatible endpoint</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {providerId && (
          <>
            <div className="space-y-1">
              <Label htmlFor="cloud-model">Model</Label>
              {provider?.models.length && !custom ? (
                <Select value={model} onValueChange={setModel} disabled={saving}>
                  <SelectTrigger id="cloud-model"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {provider.models.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : <Input id="cloud-model" value={model} onChange={(event) => setModel(event.target.value)} disabled={saving} required />}
            </div>
            {custom && (
              <div className="space-y-1">
                <Label htmlFor="cloud-url">Endpoint URL</Label>
                <Input id="cloud-url" type="url" value={endpoint} onChange={(event) => setEndpoint(event.target.value)} disabled={saving} required />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="cloud-key">API key</Label>
              <Input id="cloud-key" type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} disabled={saving} required />
            </div>
            <details className="space-y-2">
              <summary className="cursor-pointer text-xs text-muted-foreground">Optional settings</summary>
              <div className="space-y-1">
                <Label htmlFor="cloud-name">Agent name</Label>
                <Input id="cloud-name" value={name} placeholder={defaultName} onChange={(event) => setName(event.target.value)} disabled={saving} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cloud-prompt">System prompt</Label>
                <Textarea id="cloud-prompt" rows={2} value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={saving} />
              </div>
            </details>
            <Button type="submit" size="sm" disabled={!canSave}>{saving ? 'Saving…' : 'Save cloud agent'}</Button>
          </>
        )}
      </form>
      {agents.length > 0 && (
        <section className="border-t border-border pt-3">
          <h3 className="text-sm font-medium">Saved cloud agents</h3>
          <ul className="divide-y divide-border">
            {agents.map((agent) => (
              <li key={agent.id || agent.agentName} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-sm">@{agent.agentName} <span className="text-xs text-muted-foreground">{agent.model}</span></span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setRemoving(agent.agentName)} disabled={saving}>Remove</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title="Remove cloud agent?" targetName={removing ? `@${removing}` : undefined}
        description="This removes the saved configuration from the workspace." confirmLabel="Remove" onConfirm={remove} />
    </div>
  );
}

function cloudAgentName(model: string, agents: CloudAgentConfig[]): string {
  const used = new Set(agents.map((agent) => agent.agentName.toLowerCase()));
  const base = model.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 52) || 'cloud-agent';
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base}-${suffix}`;
  return name;
}
