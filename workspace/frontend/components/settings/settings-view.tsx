'use client';

import { PRODUCT_NAME, workspaceDisplayName } from '@/lib/branding';

import { Hint } from '@/components/ui/hint';
import React, { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  Copy,
  Check,
  Loader2,
  Monitor,
  RefreshCw,
  Folder,
  ArrowLeft,
  ChevronRight,
  Palette,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { workspaceApi } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace-context';
import { useLayout } from '@/components/layout/layout-context';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { copyWithToast, getBridge } from '@/lib/desktop';
import { SignalMark } from '@/components/brand/signal-mark';
import { useMarkColor } from '@/hooks/use-mark-color';
import { MARK_COLOR_PRESETS, DEFAULT_MARK_COLOR } from '@/lib/mark-color-store';

export function SettingsView() {
  const { workspace, token, refreshWorkspace } = useWorkspace();
  const { setViewMode, canGoBack, goBack } = useLayout();
  const workspaceName = workspaceDisplayName(workspace?.name);
  const [name, setName] = useState(workspaceName);
  const [nameSaveState, setNameSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const handleBack = useCallback(() => {
    if (canGoBack) {
      goBack();
    } else {
      setViewMode('home');
    }
  }, [canGoBack, goBack, setViewMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBack]);

  const handleAutoSaveName = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === workspaceName) return;
    setNameSaveState('saving');
    try {
      await workspaceApi.updateWorkspace({ name: trimmed });
      await refreshWorkspace();
      setNameSaveState('saved');
      setTimeout(() => setNameSaveState('idle'), 2500);
    } catch {
      setNameSaveState('idle');
      toast.error('Failed to update workspace name');
    }
  };
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [autostart, setAutostart] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [markColor, setMarkColor] = useMarkColor();

  const { isCopied: urlCopied, copyToClipboard: copyUrl } = useCopyToClipboard();
  const { isCopied: tokenCopied, copyToClipboard: copyToken } = useCopyToClipboard();

  useEffect(() => {
    setName(workspaceName);
  }, [workspaceName]);

  // Check desktop bridge for autostart status
  useEffect(() => {
    const bridge = getBridge();
    if (bridge?.isDesktop) {
      setIsDesktop(true);
      bridge.getAutostart().then((enabled) => setAutostart(enabled)).catch(() => {});
    }
  }, []);

  const handleToggleAutostart = async () => {
    const bridge = getBridge();
    if (bridge) {
      const next = !autostart;
      const res = await bridge.setAutostart(next);
      setAutostart(res);
      toast.success(res ? 'Autostart on login enabled' : 'Autostart on login disabled');
    }
  };

  return (
    <div className="flex flex-col h-full bg-surface0 text-foreground overflow-hidden">
      {/* Header Bar */}
      <div className="app-header justify-between ps-4 sm:ps-6">
        <div className="flex items-center gap-3">
          <Hint label="Back (Esc)">
            <button
              type="button"
              onClick={handleBack}
              data-no-drag
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border/80 bg-surface2/70 hover:bg-surface3 text-foreground text-xs font-medium transition-colors cursor-pointer shadow-xs active:scale-95"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back</span>
            </button>
          </Hint>
          <div className="h-4 w-px bg-border/50" />
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-2">
              <Settings className="size-4 text-primary" />
              <span>{workspaceName} · Settings</span>
            </h1>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl w-full mx-auto px-6 py-8 space-y-8 animate-[fadeIn_0.15s_ease-out]">
          {/* Section 1: General Workspace Profile */}
          <section className="space-y-2.5">
            <div className="px-1 text-2xs font-semibold uppercase tracking-wider text-foreground-extra-muted flex items-center gap-1.5">
              <Folder className="size-3.5 text-primary" />
              <span>Workspace Profile</span>
            </div>

            <div className="rounded-xl bg-surface1 border border-border/60 divide-y divide-border/40 overflow-hidden shadow-xs">
              {/* Workspace name row */}
              <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 pr-4">
                  <div className="text-xs sm:text-sm font-medium text-foreground">Workspace Name</div>
                  <p className="text-2xs text-foreground-muted mt-0.5">
                    The display name shown in the sidebar header and application window.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 sm:w-64">
                  <div className="relative w-full">
                    <Input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onBlur={handleAutoSaveName}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      placeholder={PRODUCT_NAME}
                      className="bg-surface0 border-border/60 text-xs sm:text-sm h-8 pr-16"
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                      {nameSaveState === 'saving' && (
                        <span className="flex items-center gap-1 text-3xs text-foreground-muted">
                          <Loader2 className="size-3 animate-spin text-primary" />
                          Saving…
                        </span>
                      )}
                      {nameSaveState === 'saved' && (
                        <span className="flex items-center gap-0.5 text-3xs text-status-success font-medium">
                          <Check className="size-3" />
                          Saved
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Developer options accordion row */}
              <div className="px-4 py-2.5 bg-surface1/60">
                <button
                  type="button"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className="flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground font-medium transition-colors select-none py-0.5"
                >
                  <ChevronRight className={cn('size-3.5 transition-transform duration-200', showAdvanced && 'rotate-90 text-primary')} />
                  <span>Developer credentials (Workspace ID & Admin Token)</span>
                </button>
              </div>

              {showAdvanced && (
                <>
                  <div className="px-4 py-3 bg-surface0/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-[fadeIn_0.15s_ease-out]">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground">Workspace ID</div>
                      <p className="text-3xs text-foreground-muted mt-0.5">Unique identifier used by CLI tools and external agent bridges.</p>
                    </div>
                    <div className="flex items-center gap-1.5 sm:w-64 shrink-0">
                      <Input
                        readOnly
                        value={workspace?.workspaceId || '52hz'}
                        className="bg-surface0 border-border/60 font-mono text-xs text-foreground-muted h-8 select-all"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => copyUrl(workspace?.workspaceId || '52hz')}
                        className="h-8 px-2.5 shrink-0"
                        title="Copy Workspace ID"
                      >
                        {urlCopied ? <Check className="size-3 text-status-success" /> : <Copy className="size-3" />}
                      </Button>
                    </div>
                  </div>

                  <div className="px-4 py-3 bg-surface0/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-[fadeIn_0.15s_ease-out]">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground">Admin Token</div>
                      <p className="text-3xs text-foreground-muted mt-0.5">High-privilege security token. Keep strictly confidential.</p>
                    </div>
                    <div className="flex items-center gap-1.5 sm:w-64 shrink-0">
                      <Input
                        readOnly
                        type="password"
                        value={token || ''}
                        className="bg-surface0 border-border/60 font-mono text-xs text-foreground-muted h-8 select-all"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (token) {
                            copyToken(token);
                            toast.success('Token copied');
                          }
                        }}
                        className="h-8 px-2.5 shrink-0"
                        title="Copy Admin Token"
                      >
                        {tokenCopied ? <Check className="size-3 text-status-success" /> : <Copy className="size-3" />}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Section 2: Brand Mark Colour */}
          <section className="space-y-2.5">
            <div className="px-1 text-2xs font-semibold uppercase tracking-wider text-foreground-extra-muted flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Palette className="size-3.5 text-primary" />
                <span>Appearance & Brand Accent</span>
              </div>
              {markColor !== DEFAULT_MARK_COLOR && (
                <button
                  type="button"
                  onClick={() => setMarkColor(DEFAULT_MARK_COLOR)}
                  className="text-2xs text-foreground-muted hover:text-foreground transition-colors flex items-center gap-1 font-normal normal-case"
                >
                  <RefreshCw className="size-3" />
                  Reset to default
                </button>
              )}
            </div>

            <div className="rounded-xl bg-surface1 border border-border/60 divide-y divide-border/40 overflow-hidden shadow-xs">
              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="shrink-0 size-14 rounded-xl bg-surface0 border border-border/60 flex items-center justify-center shadow-2xs">
                    <SignalMark size={36} title="Mark preview" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium text-foreground">Signal Mark & Tone</div>
                    <p className="text-2xs text-foreground-muted mt-0.5 max-w-sm">
                      Accent tone applied to whale signal marks, message avatars, and workspace brand elements.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {MARK_COLOR_PRESETS.map((preset) => {
                    const active = markColor === preset.value;
                    return (
                      <Hint key={preset.value} label={preset.label}>
                        <button
                          type="button"
                          onClick={() => setMarkColor(preset.value)}
                          aria-label={preset.label}
                          aria-pressed={active}
                          className={cn(
                            'relative size-7 rounded-full ui-transition duration-150 ring-offset-2 ring-offset-surface1',
                            active ? 'ring-2 ring-foreground scale-105' : 'ring-1 ring-border/60 hover:ring-foreground-muted'
                          )}
                          style={{ backgroundColor: preset.value }}
                        >
                          {active && (
                            <Check className="absolute inset-0 m-auto size-3 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                          )}
                        </button>
                      </Hint>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Section 3: Desktop & System Integration */}
          <section className="space-y-2.5">
            <div className="px-1 text-2xs font-semibold uppercase tracking-wider text-foreground-extra-muted flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Monitor className="size-3.5 text-primary" />
                <span>Desktop Integration</span>
              </div>
              {!isDesktop && (
                <span className="text-3xs text-foreground-extra-muted font-normal lowercase">web browser mode</span>
              )}
            </div>

            <div className="rounded-xl bg-surface1 border border-border/60 divide-y divide-border/40 overflow-hidden shadow-xs">
              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-medium text-foreground">Launch at login</div>
                  <p className="text-2xs text-foreground-muted mt-0.5">
                    Start {PRODUCT_NAME} silently in the background when your computer turns on.
                  </p>
                  {!isDesktop && (
                    <p className="text-3xs text-foreground-extra-muted mt-0.5">
                      Only available when running the desktop app.
                    </p>
                  )}
                </div>
                <Switch
                  checked={autostart}
                  onCheckedChange={handleToggleAutostart}
                  disabled={!isDesktop}
                  aria-label="Launch at login"
                  className="shrink-0"
                />
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-medium text-foreground">Quick Bar shortcut</div>
                  <p className="text-2xs text-foreground-muted mt-0.5">
                    Global system hotkey to summon the quick prompt bar anywhere.
                  </p>
                  {!isDesktop && (
                    <p className="text-3xs text-foreground-extra-muted mt-0.5">
                      Only available when running the desktop app.
                    </p>
                  )}
                </div>
                <kbd className={cn(
                  'px-2.5 py-1 rounded-md bg-surface2 border border-border/80 text-xs font-mono font-medium shrink-0 shadow-2xs',
                  isDesktop ? 'text-foreground' : 'text-foreground-extra-muted',
                )}>
                  Alt + Space
                </kbd>
              </div>
              <EgoLiteSetting />
            </div>
          </section>
        </div>
      </div>
    </div>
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
    <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs sm:text-sm font-medium text-foreground">ego(lite)</div>
        <p className="text-2xs text-foreground-muted mt-0.5">Browser tasks for agents running on this computer.</p>
        <p className="text-2xs text-foreground-muted mt-0.5" role="status">
          {skillDetected === true && 'ego-browser skill detected'}
          {skillDetected === false && 'Finish ego(lite) setup to install the ego-browser skill.'}
          {skillDetected === null && 'Local skill status unavailable'}
        </p>
      </div>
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
    </div>
  );
}
