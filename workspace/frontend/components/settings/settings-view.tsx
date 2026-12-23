'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronRight, Copy, Folder, Loader2, Monitor, Palette } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useLayout } from '@/components/layout/layout-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { SignalMark } from '@/components/brand/signal-mark';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { useMarkColor } from '@/hooks/use-mark-color';
import { workspaceApi } from '@/lib/api';
import { PRODUCT_NAME, workspaceDisplayName } from '@/lib/branding';
import { copyWithToast, getBridge, useIsDesktop } from '@/lib/desktop';
import { DEFAULT_MARK_COLOR, MARK_COLOR_PRESETS } from '@/lib/mark-color-store';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace-context';

const settingsSections = [
  { id: 'workspace', label: 'Workspace', icon: Folder },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'desktop', label: 'Desktop', icon: Monitor },
] as const;

type SettingsSection = (typeof settingsSections)[number]['id'];

export function SettingsView() {
  const { setViewMode, canGoBack, goBack } = useLayout();
  const isDesktop = useIsDesktop();
  const [section, setSection] = useState<SettingsSection>('workspace');
  const sections = isDesktop ? settingsSections : settingsSections.filter(({ id }) => id !== 'desktop');
  const currentSection = sections.find(({ id }) => id === section) ?? sections[0];

  const handleBack = useCallback(() => {
    if (canGoBack) goBack();
    else setViewMode('threads');
  }, [canGoBack, goBack, setViewMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) handleBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBack]);

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <header className="app-header gap-2 ps-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          mode="icon"
          data-no-drag
          aria-label="Back to workbench"
          title="Back (Esc)"
          onClick={handleBack}
        >
          <ArrowLeft className="size-4" />
        </Button>
        <h1 className="text-[15px] font-semibold tracking-tight">Settings</h1>
      </header>

      <div className="flex min-h-0 flex-1 flex-col @lg:flex-row">
        <nav aria-label="Settings sections" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-surface2 px-3 py-2 @lg:w-52 @lg:flex-col @lg:border-e @lg:border-b-0 @lg:p-4">
          {sections.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              variant="ghost"
              size="sm"
              aria-current={id === currentSection.id ? 'page' : undefined}
              aria-controls="settings-content"
              onClick={() => setSection(id)}
              className={cn(
                'h-9 justify-start gap-2 rounded-lg @lg:w-full',
                id === currentSection.id && 'bg-selection text-selection-foreground hover:bg-selection hover:text-selection-foreground',
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </nav>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface2" id="settings-content">
          <section aria-labelledby="settings-section" className="mx-auto max-w-3xl px-5 pb-10 pt-7 @lg:px-10 @xl:pt-10">
            <h2 id="settings-section" className="mb-5 text-2xl font-semibold tracking-tight">{currentSection.label}</h2>
            <div className="rounded-2xl border border-border bg-card px-4 shadow-2xs sm:px-6 [&>*:last-child]:border-b-0">
              <div hidden={currentSection.id !== 'workspace'} className="[&>*:last-child]:border-b-0"><WorkspaceSettings /></div>
              {currentSection.id === 'appearance' && <AppearanceSettings />}
              {currentSection.id === 'desktop' && <DesktopSettings />}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function SettingRow({ label, htmlFor, description, children }: {
  label: string;
  htmlFor?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-b border-border py-4">
      <div className="min-w-0 flex-1 basis-40">
        {htmlFor ? <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label> : <p className="text-sm font-medium">{label}</p>}
        {description && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function WorkspaceSettings() {
  const { workspace, token, refreshWorkspace } = useWorkspace();
  const workspaceName = workspaceDisplayName(workspace?.name);
  const [name, setName] = useState(workspaceName);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const { isCopied: idCopied, copyToClipboard: copyId } = useCopyToClipboard();
  const { isCopied: tokenCopied, copyToClipboard: copyToken } = useCopyToClipboard({
    onCopy: () => toast.success('Token copied'),
  });
  const hasNameChange = name.trim().length > 0 && name.trim() !== workspaceName;

  useEffect(() => { setName(workspaceName); }, [workspaceName]);

  const saveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasNameChange || saveState === 'saving') return;
    setSaveState('saving');
    try {
      await workspaceApi.updateWorkspace({ name: name.trim() });
      await refreshWorkspace();
      setSaveState('saved');
    } catch {
      setSaveState('idle');
      toast.error('Failed to update workspace name');
    }
  };

  return (
    <>
      <SettingRow label="Workspace name" htmlFor="settings-workspace-name">
        <form className="flex items-center gap-2 max-sm:w-full" onSubmit={saveName}>
          <Input
            id="settings-workspace-name"
            value={name}
            onChange={(event) => { setName(event.target.value); setSaveState('idle'); }}
            placeholder={PRODUCT_NAME}
            disabled={saveState === 'saving'}
            className="h-8 w-full min-w-0 sm:w-44"
            required
          />
          {(hasNameChange || saveState === 'saving') && (
            <Button type="submit" size="sm" disabled={saveState === 'saving'} className="h-8">
              {saveState === 'saving' && <Loader2 className="size-3 animate-spin" />}
              Save
            </Button>
          )}
          {saveState === 'saved' && (
            <span role="status" className="flex items-center gap-1 text-xs text-status-success"><Check className="size-3.5" />Saved</span>
          )}
        </form>
      </SettingRow>
      <details className="group border-b border-border">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-sm text-sm font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          Developer credentials
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <div className="mb-4 space-y-3 rounded-xl border border-border bg-surface2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="settings-workspace-id" className="text-xs font-medium">Workspace ID</label>
            <div className="flex min-w-0 flex-1 basis-44 gap-1.5 sm:max-w-56">
              <Input id="settings-workspace-id" readOnly value={workspace?.workspaceId || ''} className="h-7 min-w-0 font-mono text-xs" />
              <Button type="button" variant="ghost" mode="icon" size="sm" aria-label="Copy workspace ID" disabled={!workspace?.workspaceId} onClick={() => copyId(workspace?.workspaceId || '')}>
                {idCopied ? <Check className="size-3.5 text-status-success" /> : <Copy className="size-3.5" />}
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="settings-admin-token" className="text-xs font-medium">Admin token</label>
            <div className="flex min-w-0 flex-1 basis-44 gap-1.5 sm:max-w-56">
              <Input id="settings-admin-token" readOnly type="password" value={token || ''} placeholder="Unavailable" className="h-7 min-w-0 font-mono text-xs" />
              <Button type="button" variant="ghost" mode="icon" size="sm" aria-label="Copy admin token" disabled={!token} onClick={() => token && copyToken(token)}>
                {tokenCopied ? <Check className="size-3.5 text-status-success" /> : <Copy className="size-3.5" />}
              </Button>
            </div>
          </div>
        </div>
      </details>
    </>
  );
}

function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const [markColor, setMarkColor] = useMarkColor();
  return (
    <>
      <SettingRow label="Theme" htmlFor="settings-theme">
        <Select value={theme ?? ''} onValueChange={setTheme}>
          <SelectTrigger id="settings-theme" size="sm" className="w-32"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="light">Light</SelectItem>
            <SelectItem value="dark">Dark</SelectItem>
            <SelectItem value="system">System</SelectItem>
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow label="Workspace mark">
        <div className="flex flex-wrap items-center gap-2.5">
          <SignalMark size={28} still title="Mark preview" />
          <div role="group" aria-label="Mark color" className="flex flex-wrap items-center gap-1.5">
            {MARK_COLOR_PRESETS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={markColor === value}
                onClick={() => setMarkColor(value)}
                className="grid size-5 cursor-pointer place-items-center rounded-full ring-1 ring-border aria-pressed:ring-2 aria-pressed:ring-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                style={{ backgroundColor: value }}
              >
                {markColor === value && <Check className="size-3 text-white" />}
              </button>
            ))}
          </div>
          {markColor !== DEFAULT_MARK_COLOR && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setMarkColor(DEFAULT_MARK_COLOR)}>Reset</Button>
          )}
        </div>
      </SettingRow>
    </>
  );
}

function DesktopSettings() {
  const [autostart, setAutostart] = useState(false);
  const [pending, setPending] = useState(true);

  useEffect(() => {
    getBridge()?.getAutostart().then(setAutostart).catch(() => {}).finally(() => setPending(false));
  }, []);

  const updateAutostart = async (value: boolean) => {
    const bridge = getBridge();
    if (!bridge) return;
    setPending(true);
    try {
      setAutostart(await bridge.setAutostart(value));
    } catch {
      toast.error('Could not update launch at login');
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <SettingRow label="Launch at login" htmlFor="settings-autostart">
        <Switch id="settings-autostart" checked={autostart} onCheckedChange={updateAutostart} disabled={pending} />
      </SettingRow>
      <SettingRow label="Quick Bar shortcut" description="Open the prompt bar from any app.">
        <kbd className="rounded-md border border-border bg-muted px-2 py-1 font-mono text-xs text-muted-foreground">Alt + Space</kbd>
      </SettingRow>
      <EgoLiteSetting />
    </>
  );
}

function EgoLiteSetting() {
  const [guideUrl, setGuideUrl] = useState<string>();
  const [skillDetected, setSkillDetected] = useState<boolean | null>();

  useEffect(() => {
    const bridge = getBridge();
    if (bridge?.platform === 'win32') {
      setGuideUrl('https://www.egolite.ai/document/en/docs/windows/quick-start');
    } else if (bridge?.platform === 'darwin') {
      setGuideUrl('https://www.egolite.ai/document/en/docs/quick-start');
    } else {
      return;
    }

    let active = true;
    const refresh = async () => {
      const detected = await bridge.hasEgoBrowserSkill?.().catch(() => null);
      if (active) setSkillDetected(detected ?? null);
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);

  if (!guideUrl) return null;

  return (
    <SettingRow
      label="ego(lite)"
      description={skillDetected === true ? 'ego-browser skill detected' : skillDetected === false ? 'ego-browser skill not installed' : 'Local skill status unavailable'}
    >
      <div className="flex flex-wrap items-center gap-2">
        {skillDetected && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => copyWithToast(
              'Read the installed ego-browser skill, then use it to open https://example.com and report the page title.',
              'Test prompt copied',
            )}
          >
            Copy test prompt
          </Button>
        )}
        <Button variant="outline" size="sm" asChild>
          <a href={guideUrl} target="_blank" rel="noreferrer">Setup guide</a>
        </Button>
      </div>
    </SettingRow>
  );
}
