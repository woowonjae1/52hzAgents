'use client';

import * as React from 'react';
import { useState, useRef, useEffect, useCallback } from 'react';
import {
  Terminal as TerminalIcon,
  Plus,
  X,
  Trash2,
  Copy,
  Check,
  Play,
} from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { Hint } from '@/components/ui/hint';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

export interface TerminalTab {
  id: string;
  name: string;
  history: Array<{ type: 'input' | 'output' | 'error' | 'system'; text: string; time?: string }>;
}

function basename(pathStr: string): string {
  if (!pathStr) return 'project';
  const parts = pathStr.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || pathStr;
}

export function TerminalPanel() {
  const { currentSessionId, sessions, workspace } = useWorkspace();
  const activeSession = sessions.find((s) => s.sessionId === currentSessionId);
  const workingDir = activeSession?.workingDir || workspace?.name || '52hz-workspace';
  const projectFolder = basename(workingDir);

  const [tabs, setTabs] = useState<TerminalTab[]>([
    { id: 'tab-1', name: 'Console', history: [] },
  ]);

  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [commandInput, setCommandInput] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  // Auto-scroll to bottom of active terminal tab
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeTab?.history]);

  // Create a new tab
  const handleCreateTab = useCallback(() => {
    const newId = `tab-${Date.now()}`;
    const newTab: TerminalTab = {
      id: newId,
      name: `Console ${tabs.length + 1}`,
      history: [],
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setTimeout(() => inputRef.current?.focus(), 50);
  }, [tabs.length]);

  // Close a tab
  const handleCloseTab = useCallback(
    (tabId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (tabs.length <= 1) return; // Keep at least one tab
      setTabs((prev) => prev.filter((t) => t.id !== tabId));
      if (activeTabId === tabId) {
        const remaining = tabs.filter((t) => t.id !== tabId);
        setActiveTabId(remaining[0]?.id || '');
      }
    },
    [tabs, activeTabId]
  );

  // Clear active tab history
  const handleClear = useCallback(() => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, history: [] } : t))
    );
  }, [activeTabId]);

  // Copy terminal output
  const handleCopy = useCallback(() => {
    if (!activeTab) return;
    const allText = activeTab.history.map((h) => h.text).join('\n');
    navigator.clipboard?.writeText(allText);
    setCopied(true);
    toast.success('Terminal output copied');
    setTimeout(() => setCopied(false), 2000);
  }, [activeTab]);

  // Command submission handler
  const handleCommandSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const cmd = commandInput.trim();
      if (!cmd) return;

      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      // Add user input to tab history
      const updatedHistory = [
        ...activeTab.history,
        { type: 'input' as const, text: cmd, time: now },
      ];

      // Process command
      const lower = cmd.toLowerCase();
      if (lower === 'clear' || lower === 'cls') {
        setTabs((prev) =>
          prev.map((t) => (t.id === activeTabId ? { ...t, history: [] } : t))
        );
        setCommandInput('');
        return;
      }

      let responseText = '';
      let responseType: 'output' | 'system' | 'error' = 'output';

      if (lower === 'help') {
        responseText = 'Preview commands: help, clear, pwd, echo <text>.';
        responseType = 'system';
      } else if (lower === 'pwd') {
        responseText = activeSession?.workingDir ?? 'No working folder selected.';
      } else if (lower.startsWith('echo ')) {
        responseText = cmd.slice(5);
      } else {
        responseText = 'The preview console does not execute shell commands.';
        responseType = 'error';
      }

      updatedHistory.push({
        type: responseType,
        text: responseText,
        time: now,
      });

      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, history: updatedHistory } : t))
      );
      setCommandInput('');
    },
    [commandInput, activeTab, activeTabId, activeSession?.workingDir]
  );

  return (
    <div className="flex flex-col h-full min-h-0 bg-terminal-background text-terminal-foreground font-mono select-text">
      {/* ── Terminal Header & Tabs Bar ── */}
      <div className="flex min-h-10 items-center justify-between gap-1 border-b border-border bg-surface2 px-2 shrink-0 select-none">
        {/* Left Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTabId(tab.id)}
                className={cn(
                  'group flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer',
                  isActive
                    ? 'bg-selection text-selection-foreground font-semibold border border-selection-border shadow-2xs'
                    : 'text-muted-foreground hover:text-terminal-foreground hover:bg-surface3'
                )}
              >
                <TerminalIcon className="size-3 text-primary shrink-0" />
                <span className="truncate max-w-[120px]">{tab.name}</span>
                {tabs.length > 1 && (
                  <span
                    onClick={(e) => handleCloseTab(tab.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-surface3 text-muted-foreground hover:text-foreground transition-opacity ml-1"
                  >
                    <X className="size-2.5" />
                  </span>
                )}
              </button>
            );
          })}

          {/* New Tab Button */}
          <Hint label="New terminal tab">
            <button
              type="button"
              onClick={handleCreateTab}
              className="size-6 rounded-md hover:bg-surface3 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
            >
              <Plus className="size-3.5" />
            </button>
          </Hint>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <Hint label="Clear terminal">
            <button
              type="button"
              onClick={handleClear}
              className="size-6 rounded-md hover:bg-surface3 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
            >
              <Trash2 className="size-3.5" />
            </button>
          </Hint>
          <Hint label={copied ? 'Copied' : 'Copy terminal output'}>
            <button
              type="button"
              onClick={handleCopy}
              className="size-6 rounded-md hover:bg-surface3 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
            >
              {copied ? <Check className="size-3.5 text-status-success" /> : <Copy className="size-3.5" />}
            </button>
          </Hint>
        </div>
      </div>

      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 text-xs">
        <span className="shrink-0 text-muted-foreground">Terminal preview</span>
        <span title={activeSession?.workingDir ?? undefined} className="truncate text-primary">{activeSession?.workingDir ? projectFolder : 'No folder'}</span>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto p-3 text-xs leading-relaxed space-y-1 select-text"
      >
        {activeTab.history.length === 0 && (
          <p className="text-muted-foreground">Type <code className="text-primary">help</code> to see preview commands.</p>
        )}
        {activeTab.history.map((entry, idx) => {
          if (entry.type === 'input') {
            return (
              <div key={idx} className="flex items-start gap-2 text-foreground">
                <span aria-hidden className="shrink-0 text-primary">›</span>
                <span className="text-foreground font-semibold select-text break-all">{entry.text}</span>
              </div>
            );
          }
          if (entry.type === 'system') {
            return (
              <div key={idx} className="text-muted-foreground text-2xs italic flex items-center gap-1.5 select-text">
                <span>{entry.text}</span>
              </div>
            );
          }
          if (entry.type === 'error') {
            return (
              <div key={idx} className="text-status-danger text-xs bg-status-muted-danger px-2 py-1 rounded border border-status-danger/25 select-text whitespace-pre-wrap">
                {entry.text}
              </div>
            );
          }
          return (
            <div key={idx} className="text-terminal-foreground text-xs whitespace-pre-wrap font-mono select-text pl-2 border-l border-border">
              {entry.text}
            </div>
          );
        })}
      </div>

      {/* ── Terminal Interactive Input Line ── */}
      <form
        onSubmit={handleCommandSubmit}
        className="flex items-center gap-2 border-t border-border bg-card px-3 py-2.5 shrink-0 select-none"
      >
        <span aria-hidden className="shrink-0 text-primary">›</span>
        <input
          ref={inputRef}
          type="text"
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          aria-label="Preview command"
          placeholder="Try help or pwd…"
          className="flex-1 min-w-0 bg-transparent text-foreground font-mono text-xs placeholder:text-muted-foreground outline-none"
        />
        <button
          type="submit"
          className="size-6 rounded bg-primary hover:bg-brand-hover text-primary-foreground flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-2xs"
          aria-label="Run preview command"
        >
          <Play className="size-3 fill-current" />
        </button>
      </form>
    </div>
  );
}
