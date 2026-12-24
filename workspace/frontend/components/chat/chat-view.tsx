'use client';

import { Hint } from '@/components/ui/hint';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { ChatMessages } from './chat-messages';
import { extractThinking } from '@/lib/message-text';
import { isAssignmentPlan, type AssignmentPlan } from '@/lib/assignments';
import { ChatInput, type PendingFile } from './chat-input';
import { useWorkspace, isDraftSessionId } from '@/lib/workspace-context';
import { useMessagePolling } from '@/hooks/use-polling';
import { loadWorkspaceSnapshots, saveThreadSnapshot, SNAPSHOT_THREADS } from '@/lib/message-snapshot';
import { useComposingSignal } from '@/hooks/use-composing-signal';
import { isComposing } from '@/lib/ime';
import { workspaceApi } from '@/lib/api';
import { capture } from '@/lib/analytics';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProjectWorkspaceDialog } from '@/components/project/project-workspace-dialog';

import { useLayout } from '@/components/layout/layout-context';
import { cn } from '@/lib/utils';
import { RealtimeStatus } from '@/components/layout/realtime-status';
import { ChannelHeader } from './channel-header';
import { SidebarExpandButton } from '@/components/layout/sidebar-expand-button';
import { getApiBaseUrl } from '@/lib/config';
import { basename } from '@/components/chat/project-folder-picker';
import {
  deriveTitleFromMessages,
  rememberDerivedTitle,
  getDerivedTitle,
} from '@/lib/thread-title';
import {
  TranscriptFilterBar,
  applyTranscriptFilter,
  isTranscriptFilterActive,
  EMPTY_TRANSCRIPT_FILTER,
  type TranscriptFilterState,
} from './transcript-filter';
import { SignalMark } from '@/components/brand/signal-mark';
import { SEND_FIRST_MESSAGE_EVENT, consumePendingFirstMessage, type FirstMessageRequest } from '@/lib/first-message';
import { useGitStatus } from '@/lib/use-git-status';

import { getSnapshot, currentModelFor, rememberedModel } from '@/lib/agent-model-store';
import { threadAgentMode } from '@/lib/agent-profiles';
import { useAgentTurns } from '@/lib/use-agent-turns';
import { indexTurnDiffs, type ExecutionFocus } from './execution-navigation';
import { deduplicateAndSortMessages, eventToMessage, stripAddressPrefix } from '@/lib/types';
import type { WorkspaceMessage, WorkspaceMessageMetadata } from '@/lib/types';
import { conversationFilename, downloadTextFile, messagesToMarkdown } from '@/lib/export-markdown';
import { toast } from '@/lib/toast';

import { SessionEmptyHero } from './session-empty-hero';
import { SessionActivity } from './session-activity';
import { approvalDeadline, pendingToolApprovals } from './approval-expiry';
import { TurnDiffPanel } from '@/components/workbench/turn-diff-panel';



import {
  SessionMessagesProvider,
  useSessionMessages,
  type SessionMessagesValue,
  messagesForSession,
  cacheMessages,
} from './session-messages-context';

export {
  SessionMessagesProvider,
  useSessionMessages,
  type SessionMessagesValue,
  messagesForSession,
  cacheMessages,
};

export function ChatView({ activityTarget, onCloseTask }: { activityTarget?: HTMLDivElement | null; onCloseTask?: () => void } = {}) {
  const { agents, currentUser, currentSessionId, setCurrentSessionId, sessions, createSession, updateLastMessage, setSessionActive, updateAgentMode, stopAllAgents, activeSessionIds, workingAgentNames, stoppingSessionIds, renameSession, consumeSkipFocus, recordUserMessageSent, workspaceId, draftSession, materializeDraft } = useWorkspace();
  
  useEffect(() => {
    console.log('[52hzAgents Monitor] [ChatView] Active session:', currentSessionId, 'at', new Date().toISOString());
  }, [currentSessionId]);

  const [projectWorkspaceOpen, setProjectWorkspaceOpen] = useState(false);
  const chatPane = useRef<HTMLDivElement>(null);
  const {
    isMobile,
    openMobileList,
    setViewMode,
    activeRightTab,
    setActiveRightTab,
    turnDiff,
    openTurnDiff,
    clearTurnDiff,
    transcriptReveal,
    revealTranscript,
    isSidebarOpen,
    sidebarToggle,
    openNewThread,
    openAgentConnect,
    selectedAgentName,
    setSelectedAgentName,
  } = useLayout();
  const isStudioOpen = !selectedAgentName && (isMobile
    ? activeRightTab === 'activity' || (activeRightTab === 'diff' && Boolean(turnDiff))
    : activeRightTab !== null);
  const currentSessionIdRef = useRef<string | null>(currentSessionId);
  currentSessionIdRef.current = currentSessionId;

  const { messages, loading, error: messagesError, forceRefresh, retryInitial, generation, loadOlder, hasOlder, loadingOlder } =
    useSessionMessages();

  const { notifyFocus, notifyBlur, notifyTyping } = useComposingSignal(currentSessionId);
  const [showAllSteps, setShowAllSteps] = useState(false);

  // Optimistic message state for instant feedback
  const [optimisticMessages, setOptimisticMessages] = useState<WorkspaceMessage[]>([]);
  // scrollKey triggers scroll-to-bottom: incremented on user send + backfill completion
  const [scrollKey, setScrollKey] = useState(0);
  const [focusKey, setFocusKey] = useState(0);

  // Scroll to bottom when backfill replaces messages (generation changes)
  useEffect(() => {
    if (generation > 0) setScrollKey((k) => k + 1);
  }, [generation]);

  const sessionMessages = useMemo(
    () => currentSessionId ? messagesForSession(currentSessionId, messages) : [],
    [currentSessionId, messages]
  );

  // Per-thread message drafts stored without triggering full ChatView re-renders
  const draftKey = currentSessionId ? JSON.stringify([workspaceId, currentSessionId]) : null;
  const draftsRef = useRef<Record<string, string>>({});
  const handoffDrafts = useRef<Record<string, { source: NonNullable<WorkspaceMessageMetadata['handoff_source']>; quote: string }>>({});
  const [injectedDraft, setInjectedDraft] = useState<string | undefined>(undefined);

  // Save/restore draft when switching threads + cache messages
  const prevSessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    // Cache messages for instant switching back
    if (prevSessionIdRef.current && prevSessionIdRef.current !== currentSessionId && messages.length > 0) {
      cacheMessages(prevSessionIdRef.current, messages);
    }
    // Check if a pending draft was requested (e.g. from Skills view "Use in Chat")
    const pendingDraft = typeof window !== 'undefined' ? localStorage.getItem('52hz_pending_composer_draft') : null;
    if (pendingDraft) {
      try {
        localStorage.removeItem('52hz_pending_composer_draft');
      } catch {}
      setInjectedDraft(pendingDraft);
      prevSessionIdRef.current = currentSessionId;
      setOptimisticMessages([]);
      if (currentSessionId && !consumeSkipFocus()) setFocusKey((k) => k + 1);
      return;
    }
    // Restore draft for new session
    const restored = draftKey
      ? (draftsRef.current[draftKey] ?? (typeof window !== 'undefined' ? localStorage.getItem(`composer_draft_${draftKey}`) ?? '' : ''))
      : '';
    if (draftKey) draftsRef.current[draftKey] = restored;
    setInjectedDraft(restored);
    prevSessionIdRef.current = currentSessionId;
    // Clear optimistic messages when switching sessions
    setOptimisticMessages([]);
    // Focus the input when switching threads — unless the switch was made
    // via a keyboard shortcut (e.g. 1-9 from the sidebar), in which case
    // the user wanted to navigate, not start typing.
    if (currentSessionId && !consumeSkipFocus()) setFocusKey((k) => k + 1);
  }, [currentSessionId, draftKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Also listen for runtime draft injection (e.g. while already in the thread view)
  useEffect(() => {
    const handleApplyDraft = (e: Event) => {
      const custom = e as CustomEvent<string>;
      if (typeof custom.detail === 'string') {
        setInjectedDraft(custom.detail);
        setFocusKey((k) => k + 1);
      }
    };
    window.addEventListener('52hz_apply_composer_draft', handleApplyDraft);
    return () => window.removeEventListener('52hz_apply_composer_draft', handleApplyDraft);
  }, []);

  // Keep cache updated with latest messages for the current session
  useEffect(() => {
    if (currentSessionId) {
      cacheMessages(currentSessionId, messages);
    }
  }, [currentSessionId, messages]);

  const saveDraft = useCallback((draft: string) => {
    if (!draftKey) return;
    draftsRef.current[draftKey] = draft;
    try {
      if (draft) localStorage.setItem(`composer_draft_${draftKey}`, draft);
      else localStorage.removeItem(`composer_draft_${draftKey}`);
    } catch {}
  }, [draftKey]);

  const handleDraftChange = useCallback((draft: string) => {
    saveDraft(draft);
    notifyTyping();
  }, [saveDraft, notifyTyping]);

  const isDM = currentSessionId?.startsWith('dm:') ?? false;
  // The id to hand anything that talks to the server: null while the open
  // chat is still an unsent draft, which has nothing there to fetch.
  const serverSessionId = isDraftSessionId(currentSessionId) ? null : currentSessionId;
  const currentSession =
    sessions.find((s) => s.sessionId === currentSessionId) ??
    (draftSession && draftSession.sessionId === currentSessionId ? draftSession : undefined);

  const [exporting, setExporting] = useState(false);

  /**
   * Export the whole thread as one Markdown file.
   *
   * Deliberately not built from the in-view `messages`: that list is paginated
   * (loadOlder / hasOlder), so exporting it would silently truncate any thread
   * long enough to be worth archiving. Page the history from the API instead,
   * and say so out loud if even that hits the page ceiling.
   */
  const handleExportMarkdown = useCallback(async () => {
    const sessionId = currentSessionIdRef.current;
    if (!sessionId || exporting) return;
    setExporting(true);
    try {
      const MAX_PAGES = 40;
      const PAGE_SIZE = 100;
      const chronological: WorkspaceMessage[] = [];
      let before: string | undefined;
      let truncated = false;

      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) { truncated = true; break; }
        const res = await workspaceApi.loadMessageHistory(sessionId, { before, limit: PAGE_SIZE });
        const batch = res.events
          .map(eventToMessage)
          .filter((m) => m.sessionId === sessionId);
        if (batch.length === 0) break;
        // The API returns newest-first; each page is older than the last.
        chronological.unshift(...batch.slice().reverse());
        before = batch[batch.length - 1].messageId;
        if (!res.has_more) break;
      }

      const title = currentSession?.title || sessionId;
      const markdown = messagesToMarkdown(chronological, {
        title,
        channelName: sessionId,
        participants: currentSession?.participants,
      });
      downloadTextFile(conversationFilename(title), markdown);

      toast.success(
        truncated
          ? `Exported the most recent ${chronological.length} messages (thread is longer)`
          : 'Conversation exported',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  }, [currentSession, exporting]);

  // Which repository the git chip and the context line report on: the folder
  // this channel is bound to, resolved server-side from the channel id.
  const { status: gitStatus, refresh: refreshGit, channelId: gitChannelId } = useGitStatus(isDraftSessionId(currentSession?.sessionId) ? undefined : currentSession?.sessionId);
  // The composer's folder pill answers "what directory is THIS channel bound
  // to", so it reads the channel's own binding. It used to read gitStatus.dir —
  // the agent *member's* working directory, which is fixed when that agent
  // launches and is identical across every channel the agent sits in. A channel
  // created with no folder therefore still displayed the previous folder, which
  // looked like the binding had been inherited when no binding existed at all.
  const currentSessionWorkingDir = currentSession?.workingDir ?? undefined;
  // Who is answering in THIS channel. The sidebar roster reports reachability
  // (online / offline); "working" belongs next to the conversation it is
  // happening in, which is also the only place the distinction is actionable.
  const onlineAgents = useMemo(() => agents.filter((a) => a.status === 'online'), [agents]);
  const hasOnlineAgents = onlineAgents.length > 0;
  const sessionParticipants = currentSession?.participants || [];
  const hasSpecificParticipants = sessionParticipants.length > 0;
  const sessionOnlineAgents = useMemo(
    () => hasSpecificParticipants ? onlineAgents.filter((a) => sessionParticipants.includes(a.agentName)) : onlineAgents,
    [hasSpecificParticipants, onlineAgents, sessionParticipants]
  );
  const canChatInCurrentSession = hasSpecificParticipants ? sessionOnlineAgents.length > 0 : hasOnlineAgents;
  const sessionAgents = hasSpecificParticipants
    ? agents.filter((agent) => sessionParticipants.includes(agent.agentName))
    : agents;
  const agentRecoveryLabel = agents.length === 0
    ? 'Connect agent'
    : sessionAgents.length === 1 ? 'Manage agent' : 'Manage agents';
  const openAgentRecovery = () => {
    if (agents.length === 0) openAgentConnect();
    else if (sessionAgents.length === 1) setSelectedAgentName(sessionAgents[0].agentName);
    else setViewMode('home');
  };

  // Only display agents who are currently connected / online or actively working in this session,
  // rather than cluttering with offline historical agents from the database roster.
  const activeHeaderAgents = useMemo(() => {
    const onlineSet = new Set(onlineAgents.map((a) => a.agentName));
    if (sessionParticipants.length > 0) {
      const active = sessionParticipants.filter((name) => onlineSet.has(name) || workingAgentNames.has(name));
      return active;
    }
    return onlineAgents.map((a) => a.agentName);
  }, [sessionParticipants, onlineAgents, workingAgentNames]);

  const channelAgentNames = currentSession?.participants ?? [];
  const { rows: agentTurnRows } = useAgentTurns();

  const channelTurnRows = useMemo(
    () => currentSessionId ? agentTurnRows.filter((r) => r.channelName === currentSessionId) : [],
    [agentTurnRows, currentSessionId]
  );

  const runningTurnsHere = useMemo(
    () => channelTurnRows.filter((r) => r.state === 'running'),
    [channelTurnRows]
  );
  const agentTypeByName = useMemo(
    () => new Map(agents.map((a) => [a.agentName.toLowerCase(), a.agentType] as const)),
    [agents]
  );

  const runningAgentsInChannel = useMemo(() => {
    const s = new Set<string>();
    for (const r of channelTurnRows) {
      if (r.state === 'running') {
        s.add(r.agentName.toLowerCase());
      }
    }
    return s;
  }, [channelTurnRows]);

  const workingHere = useMemo(() => {
    return activeHeaderAgents.filter((name) => runningAgentsInChannel.has(name.toLowerCase()));
  }, [activeHeaderAgents, runningAgentsInChannel]);

  const activeModelAgentName = useMemo(() => {
    if (currentSession?.master) {
      return currentSession.master;
    }
    if (channelAgentNames.length > 0) {
      return channelAgentNames[0];
    }
    return onlineAgents[0]?.agentName || 'claude';
  }, [currentSession?.master, channelAgentNames, onlineAgents]);

  const sessionOptimisticMessages = useMemo(
    () => currentSessionId ? messagesForSession(currentSessionId, optimisticMessages) : [],
    [currentSessionId, optimisticMessages]
  );

  // Clear optimistic messages progressively for the current session only:
  // 1. Remove optimistic user msg once the real user message arrives from the server
  // 2. Remove optimistic loading msg once any real agent message arrives after the user msg
  useEffect(() => {
    if (sessionOptimisticMessages.length === 0) return;
    const removeIds = new Set<string>();

    // Check if the real user message has arrived
    const optimisticUser = sessionOptimisticMessages.find((m) => m.messageId.startsWith('optimistic-user-'));
    if (optimisticUser) {
      // Prefer the exact client_message_id match, but always keep the
      // identity/content fallback: an echo carrying no client_message_id (an
      // older event, or the same text posted from another client) must still
      // retire the local copy. Gating solely on the id left the optimistic
      // message in place indefinitely — and since optimistic messages render
      // after every real one, the agent's reply appeared sandwiched between
      // the two copies of what the user sent.
      const realUserFound = sessionMessages.some(
        (m) => m.senderType !== 'agent' && (
          (!!optimisticUser.clientMessageId && m.clientMessageId === optimisticUser.clientMessageId)
          || m.messageId === optimisticUser.messageId
          || m.content === optimisticUser.content
        )
      );
      if (realUserFound) {
        removeIds.add(optimisticUser.messageId);
      }
    }

    // Check if a real agent message has arrived AFTER the user message — clear loading indicator
    const optimisticLoading = sessionOptimisticMessages.find((m) => m.messageId.startsWith('optimistic-loading-'));
    if (optimisticLoading) {
      const isStepMessage = (m: WorkspaceMessage) =>
        m.messageType === 'status'
        || m.messageType === 'thinking'
        || m.messageType === 'todos'
        || m.messageType === 'loading';
      const isAgentAnswer = (m: WorkspaceMessage) => m.senderType === 'agent' && !isStepMessage(m);

      const userMsgIdx = sessionMessages.findIndex(
        (m) => m.senderType !== 'agent' && (
          m.content === optimisticLoading.metadata?._userContent
          || (!!optimisticLoading.createdAt && !!m.createdAt && m.createdAt >= optimisticLoading.createdAt)
        )
      );

      // If any real agent answer arrived after the user message, or if the latest message in sessionMessages is an agent answer
      const hasAgentAfterUser = userMsgIdx >= 0
        ? sessionMessages.slice(userMsgIdx + 1).some(isAgentAnswer)
        : sessionMessages.some(isAgentAnswer);

      if (hasAgentAfterUser || (sessionMessages.length > 0 && isAgentAnswer(sessionMessages[sessionMessages.length - 1]))) {
        removeIds.add(optimisticLoading.messageId);
      }
    }

    if (removeIds.size > 0) {
      setOptimisticMessages((prev) => prev.filter((m) => !removeIds.has(m.messageId)));
    }
  }, [sessionMessages, sessionOptimisticMessages]);

  // Merge real messages with optimistic messages for display
  const displayMessages = useMemo(
    () => deduplicateAndSortMessages([...sessionMessages, ...sessionOptimisticMessages]),
    [sessionMessages, sessionOptimisticMessages]
  );

  /*
    Transcript filter — the useful half of the old Trace panel, applied to the
    transcript itself. Reset whenever the thread changes: a filter is a question
    about ONE conversation, and carrying "only @pi" into the next thread would
    silently hide most of it.
  */
  const [filterOpen, setFilterOpen] = useState(false);
  const [transcriptFilter, setTranscriptFilter] = useState<TranscriptFilterState>(EMPTY_TRANSCRIPT_FILTER);
  useEffect(() => {
    setFilterOpen(false);
    setTranscriptFilter(EMPTY_TRANSCRIPT_FILTER);
  }, [currentSessionId]);
  const filterActive = isTranscriptFilterActive(transcriptFilter);
  const filteredMessages = useMemo(
    () => applyTranscriptFilter(displayMessages, transcriptFilter),
    [displayMessages, transcriptFilter]
  );
  const speakingAgents = useMemo(
    () =>
      Array.from(
        new Set(displayMessages.filter((m) => m.senderType === 'agent' && m.senderName).map((m) => m.senderName))
      ).sort(),
    [displayMessages]
  );
  const closeFilter = useCallback(() => {
    setFilterOpen(false);
    setTranscriptFilter(EMPTY_TRANSCRIPT_FILTER);
  }, []);

  const answeredDecisionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of displayMessages) {
      const resp = m.metadata?.decision_response;
      if (resp?.source_message_id) {
        ids.add(resp.source_message_id);
      }
    }
    return ids;
  }, [displayMessages]);

  const [approvalClock, setApprovalClock] = useState(() => Date.now());

  const pendingActions = useMemo(() => {
    const now = Math.max(approvalClock, Date.now());
    const pendingMessages = new Set(pendingToolApprovals(displayMessages, now).map(({ message }) => message));
    const list: { id: string; agentName: string; label: string }[] = [];
    for (const m of displayMessages) {
      if (pendingMessages.has(m)) {
        list.push({ id: m.messageId, agentName: m.senderName, label: 'Awaiting approval' });
      }
      const hasQuestions =
        (Array.isArray(m.metadata?.questions) && m.metadata.questions.length > 0) ||
        (Array.isArray(m.metadata?.decision_questions) && m.metadata.decision_questions.length > 0);
      if (hasQuestions && !answeredDecisionIds.has(m.messageId)) {
        list.push({ id: m.messageId, agentName: m.senderName, label: 'Decision needed' });
      }
    }
    return list;
  }, [displayMessages, answeredDecisionIds, approvalClock]);

  useEffect(() => {
    const requested = new Set(pendingActions.map((action) => action.id));
    const pendingMessages = displayMessages.filter((m) => m.metadata.tool_approval_request && requested.has(m.messageId));
    const nextDeadline = Math.min(...pendingMessages.map(approvalDeadline));
    if (!Number.isFinite(nextDeadline)) return;
    const timeout = window.setTimeout(() => setApprovalClock(Date.now()), Math.max(0, nextDeadline - Date.now() + 1));
    return () => window.clearTimeout(timeout);
  }, [displayMessages, pendingActions]);

  const [transcriptFocus, setTranscriptFocus] = useState<{ sessionId: string; focus: ExecutionFocus } | null>(null);
  const lastReveal = useRef<typeof transcriptReveal>(null);
  const revealActivity = useCallback((messageId: string) => {
    if (currentSessionId) revealTranscript(currentSessionId, messageId);
  }, [currentSessionId, revealTranscript]);
  useEffect(() => {
    if (!transcriptReveal || transcriptReveal.sessionId !== currentSessionId || lastReveal.current === transcriptReveal) return;
    lastReveal.current = transcriptReveal;
    if (isMobile || (chatPane.current && getComputedStyle(chatPane.current).visibility === 'hidden')) {
      setActiveRightTab(null);
    }
    closeFilter();
    setShowAllSteps(true);
    setTranscriptFocus({ sessionId: transcriptReveal.sessionId, focus: transcriptReveal });
  }, [transcriptReveal, currentSessionId, isMobile, closeFilter, setActiveRightTab]);

  const [executionFocus, setExecutionFocus] = useState<{ sessionId: string | null; focus: ExecutionFocus } | null>(null);
  const inspectStep = useCallback((messageId: string) => {
    setExecutionFocus({ sessionId: currentSessionId, focus: { messageId } });
    setSelectedAgentName(null);
    setActiveRightTab('activity');
  }, [currentSessionId, setSelectedAgentName, setActiveRightTab]);
  const turnDiffs = useMemo(() => indexTurnDiffs(displayMessages), [displayMessages]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        const target = e.target as HTMLElement | null;
        if (target && target.getAttribute('data-transcript-search') === 'true') {
          return;
        }
        e.preventDefault();
        setFilterOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isTerminalStatus = useCallback((content: string) => {
    return /stopped|stopping failed|execution stopped|idle|done|completed|finished|ready|success/i.test(content.trim());
  }, []);

  // Update last message cache for thread list preview
  useEffect(() => {
    if (!currentSessionId) return;
    const lastMsg = displayMessages[displayMessages.length - 1];
    if (lastMsg) {
      const isTerm = isTerminalStatus(lastMsg.content);
      const isOptimistic = Boolean(lastMsg.messageId?.startsWith('optimistic-'));
      const msgTime = lastMsg.createdAt ? new Date(lastMsg.createdAt).getTime() : 0;
      const isRecent = isOptimistic || (msgTime > 0 && Date.now() - msgTime < 60_000);
      const isWorking = !isTerm && isRecent && (
        lastMsg.messageType === 'status' ||
        lastMsg.messageType === 'thinking' ||
        lastMsg.messageType === 'loading'
      );
      updateLastMessage(currentSessionId, lastMsg.senderName, lastMsg.content, isWorking);
    } else {
      updateLastMessage(currentSessionId, '', '');
    }
  }, [currentSessionId, displayMessages, updateLastMessage, isTerminalStatus]);

  // Track whether the agent is actively working in this session
  const prevActiveSessionRef = useRef<string | null>(null);
  useEffect(() => {
    prevActiveSessionRef.current = currentSessionId;

    if (!currentSessionId) {
      return;
    }

    const isRunning = channelTurnRows.some((r) => r.state === 'running');
    const runningAgent = channelTurnRows.find((r) => r.state === 'running')?.agentName || null;
    const hasOptimistic = sessionOptimisticMessages.some((m) => m.messageType === 'loading');

    if (isRunning) {
      setSessionActive(currentSessionId, true, runningAgent);
      return;
    }

    if (hasOptimistic) {
      setSessionActive(currentSessionId, true, null);
      return;
    }

    // Authoritative idle if turns are reported
    if (channelTurnRows.length > 0) {
      setSessionActive(currentSessionId, false, null);
      return;
    }

    // Fallback heuristic only when turns have not been reported yet
    if (displayMessages.length === 0) {
      setSessionActive(currentSessionId, false, null);
      return;
    }

    const lastMsg = displayMessages[displayMessages.length - 1];
    if (lastMsg.senderType !== 'agent') {
      setSessionActive(currentSessionId, false, null);
      return;
    }
    const isTerm = isTerminalStatus(lastMsg.content);
    const isAgentWorking = !isTerm && (
      lastMsg.messageType === 'status' ||
      lastMsg.messageType === 'thinking' ||
      lastMsg.messageType === 'loading'
    );
    setSessionActive(currentSessionId, isAgentWorking, isAgentWorking ? lastMsg.senderName : null);
  }, [currentSessionId, channelTurnRows, sessionOptimisticMessages, displayMessages, setSessionActive, isTerminalStatus]);

  // Extract agent mode from status message metadata
  useEffect(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      const msg: WorkspaceMessage = displayMessages[i];
      if (msg.senderType === 'agent' && msg.metadata?.agent_mode) {
        updateAgentMode(msg.senderName, msg.metadata.agent_mode as string);
        break;
      }
    }
  }, [displayMessages, updateAgentMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSend = useCallback(
    async (
      content: string,
      mentions: string[] = [],
      files: PendingFile[] = [],
      assignments?: AssignmentPlan,
      retrySource?: WorkspaceMessage,
    ) => {
      if (!currentUser.id || !currentUser.name.trim()) return;
      setInjectedDraft(undefined);

      let sessionId: string;
      if (!currentSessionId) {
        try {
          const s = await createSession({ workingDir: currentSessionWorkingDir || undefined });
          sessionId = s.sessionId;
          setCurrentSessionId(sessionId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Could not create new session');
          return;
        }
      } else {
        sessionId = currentSessionId;
      }

      // A new chat exists only as a draft until now: create the real channel
      // (with the agents, leader, mode and folder picked on the draft) and
      // send into that. Everything below uses the real id.
      const draftId = isDraftSessionId(sessionId) ? sessionId : null;
      const retryOf = retrySource?.messageId;
      const handoff = draftKey ? handoffDrafts.current[draftKey] : undefined;
      const handoffSource = !assignments && !retryOf && handoff && mentions[0] === handoff.source.recipient && content.includes(handoff.quote)
        ? handoff.source : undefined;

      // Create optimistic messages for instant feedback
      const timestamp = Date.now();
      const clientMessageId = globalThis.crypto?.randomUUID?.() || `web-${timestamp}-${Math.random().toString(36).slice(2)}`;
      const userContent = content || (files.length > 0 ? files.map((f) => f.file.name).join(', ') : '');
      const userOptimisticMsg: WorkspaceMessage = {
        messageId: `optimistic-user-${timestamp}`,
        sessionId: sessionId,
        senderId: currentUser.id,
        senderName: currentUser.name,
        senderType: 'human',
        content: userContent,
        messageType: 'chat',
        mentions: [],
        targetAgents: null,
        createdAt: new Date().toISOString(),
        metadata: { assignments, assignment_retry_of: retryOf, handoff_source: handoffSource },
        clientMessageId,
        deliveryStatus: 'sending',
      };
      const onlineAgents = agents.filter((a) => a.status === 'online');
      const predictedAgentName =
        assignments?.items[0]?.agent ||
        mentions[0] ||
        (currentSession?.master && onlineAgents.some((a) => a.agentName === currentSession.master) ? currentSession.master : null) ||
        (onlineAgents.length === 1 ? onlineAgents[0].agentName : null) ||
        (onlineAgents.length > 1 ? onlineAgents[0].agentName : null) ||
        agents.find((a) => a.role === 'master')?.agentName ||
        agents[0]?.agentName ||
        'Agent';

      const loadingOptimisticMsg: WorkspaceMessage = {
        messageId: `optimistic-loading-${timestamp}`,
        sessionId: sessionId,
        senderName: predictedAgentName,
        senderType: 'agent',
        content: '',
        messageType: 'loading',
        mentions: [],
        targetAgents: null,
        createdAt: new Date().toISOString(),
        metadata: { _userContent: userContent },
      };

      // Add optimistic messages immediately and scroll to bottom so the UI transitions instantly without blank flash
      setOptimisticMessages((prev) => [
        ...prev.filter((m) => !(m.sessionId === sessionId && m.messageId.startsWith('optimistic-loading-'))),
        userOptimisticMsg,
        loadingOptimisticMsg,
      ]);
      updateLastMessage(sessionId, currentUser.name, content || 'Sent an attachment', false);
      recordUserMessageSent(sessionId);
      setSessionActive(sessionId, true);
      setScrollKey((k) => k + 1);

      // Materialize draft channel in background while optimistic message is already shown
      if (draftId) {
        try {
          sessionId = await materializeDraft(draftId);
          setOptimisticMessages((prev) =>
            prev.map((m) => (m.sessionId === draftId ? { ...m, sessionId } : m))
          );
          updateLastMessage(sessionId, currentUser.name, content || 'Sent an attachment', false);
          recordUserMessageSent(sessionId);
          setSessionActive(sessionId, true);
        } catch (err) {
          setOptimisticMessages((prev) => prev.filter((m) => m.sessionId !== draftId));
          toast.error(err instanceof Error ? err.message : 'Could not start the conversation');
          return;
        }
      }

      try {
        // Upload files first, then send message with attachment metadata
        let attachments = retrySource?.metadata.attachments?.flatMap((attachment) => {
          const fileId = attachment.fileId ?? attachment.file_id;
          const { filename } = attachment;
          const contentType = attachment.contentType ?? attachment.content_type;
          return typeof fileId === 'string' && fileId && typeof filename === 'string' && typeof contentType === 'string'
            ? [{ fileId, filename, contentType, url: workspaceApi.getFileUrl(fileId) }] : [];
        });
        if (files.length > 0) {
          const uploaded = await Promise.all(
            files.map((pf) => workspaceApi.uploadFile(pf.file, sessionId))
          );
          attachments = uploaded.map((f) => ({
            fileId: f.id,
            filename: f.filename,
            contentType: f.contentType,
            url: workspaceApi.getFileUrl(f.id),
          }));
        }

        // Per-session choices take priority over the agent default.
        const agentModelsMeta: Record<string, string> = {};
        try {
          const modelSnapshot = getSnapshot();
          for (const agent of agents) {
            const saved =
              (sessionId && rememberedModel(sessionId, agent.agentName)) ||
              rememberedModel(null, agent.agentName) ||
              currentModelFor(modelSnapshot, agent.agentName);
            if (saved) {
              agentModelsMeta[agent.agentName] = saved;
              agentModelsMeta[agent.agentName.toLowerCase()] = saved;
              if (agent.agentType) {
                agentModelsMeta[agent.agentType] = saved;
                agentModelsMeta[agent.agentType.toLowerCase()] = saved;
              }
            }
          }
        } catch {}

        const msgMetadata: Record<string, unknown> = {};
        if (Object.keys(agentModelsMeta).length > 0) {
          msgMetadata.agent_models = agentModelsMeta;
        }
        if (assignments) {
          msgMetadata.assignments = assignments;
        }
        if (retryOf) msgMetadata.assignment_retry_of = retryOf;
        if (handoffSource) msgMetadata.handoff_source = handoffSource;
        // The thread's Fix/Review profile rides on every message: the adapter
        // runs this turn in that mode, whatever the agent does in other threads.
        msgMetadata.agent_mode = threadAgentMode(sessionId);

        const confirmation = await workspaceApi.sendMessage(
          sessionId,
          content || (attachments ? attachments.map((a) => a.filename).join(', ') : ''),
          currentUser.name,
          mentions.length > 0 ? mentions : undefined,
          attachments,
          currentUser.id,
          clientMessageId,
          Object.keys(msgMetadata).length > 0 ? msgMetadata : undefined,
        );
        if (confirmation.status !== 'confirmed' || !confirmation.event_id) {
          throw new Error('Message was not confirmed by the workspace');
        }
        if (handoffSource && draftKey && handoffDrafts.current[draftKey] === handoff) delete handoffDrafts.current[draftKey];
        setOptimisticMessages((prev) => prev.map((message) =>
          message.messageId === userOptimisticMsg.messageId
            ? { ...message, deliveryStatus: 'confirmed' }
            : message
        ));
        capture('message_sent', {
          has_attachments: (attachments?.length ?? 0) > 0,
          has_mentions: mentions.length > 0,
          attachment_count: attachments?.length ?? 0,
        });
        forceRefresh();
      } catch (err) {
        console.error('[52hzAgents] Failed to send message:', err);
        if (assignments) toast.error(err instanceof Error ? err.message : 'Could not dispatch assignments');
        // Keep the failed message visible so delivery failure is explicit.
        setOptimisticMessages((prev) =>
          prev
            .filter((m) => m.messageId !== loadingOptimisticMsg.messageId)
            .map((m) => m.messageId === userOptimisticMsg.messageId ? { ...m, deliveryStatus: 'failed' } : m)
        );
        setSessionActive(sessionId, false);
      }
    },
    [currentSessionId, currentSessionWorkingDir, createSession, setCurrentSessionId, materializeDraft, currentUser.id, currentUser.name, forceRefresh, agents, currentSession?.master, setSessionActive, updateLastMessage, recordUserMessageSent, draftKey]
  );

  const retryAssignment = useCallback(async (source: WorkspaceMessage, agent: string) => {
    const plan = source.metadata.assignments;
    const item = isAssignmentPlan(plan) ? plan.items.find((assignment) => assignment.agent === agent) : undefined;
    if (!item || !plan) return;
    if (!agents.some((candidate) => candidate.agentName === agent && candidate.status === 'online')) {
      toast.error(`@${agent} is unavailable`);
      return;
    }
    const prompt = `@${agent} ${[plan.context, item.instruction].filter(Boolean).join('\n\n')}`;
    await handleSend(prompt, [agent], [], undefined, source);
  }, [agents, handleSend]);

  const handleRegenerateMessage = useCallback(async (msg: WorkspaceMessage) => {
    if (!currentSessionId) return;
    const isHuman = msg.senderType === 'human' || msg.senderType === 'user' || msg.senderName === 'User' || (currentUser?.name && msg.senderName === currentUser.name);

    if (isHuman) {
      if (isAssignmentPlan(msg.metadata.assignments)) {
        await handleSend(msg.content, msg.metadata.assignments.items.map((item) => item.agent), [], msg.metadata.assignments);
        return;
      }
      // Re-send user prompt directly to target agent(s) instead of requesting regeneration from user themselves
      const targetAgent = currentSession?.master || (agents.find((a) => a.status === 'online')?.agentName);
      if (targetAgent) {
        toast.info(`Retrying message to @${targetAgent}...`);
        await handleSend(msg.content, [targetAgent]);
      } else {
        await handleSend(msg.content);
      }
      return;
    }

    const agentName = msg.senderName;
    const msgIdx = messages.findIndex((m) => m.messageId === msg.messageId);
    let promptSnippet = '';
    if (msgIdx > 0) {
      for (let i = msgIdx - 1; i >= 0; i--) {
        const prev = messages[i];
        if (prev.senderType === 'human' || prev.senderType === 'user') {
          promptSnippet = prev.content.trim().split('\n').slice(0, 3).join(' ');
          break;
        }
      }
    }
    const isOldTurn = msgIdx >= 0 && msgIdx < messages.length - 2;
    const prompt = (isOldTurn && promptSnippet)
      ? `@${agentName} regarding "${promptSnippet}", please regenerate your response with improvements.`
      : `@${agentName} please regenerate your previous response with improvements`;
    toast.info(`Regenerating response from @${agentName}...`);
    await handleSend(prompt, [agentName]);
  }, [currentSessionId, handleSend, messages, currentSession, agents, currentUser?.name]);

  const handleQuoteReply = useCallback((msg: WorkspaceMessage, recipient?: string) => {
    const curDraft = (draftKey && draftsRef.current[draftKey]) || '';
    const previousHandoff = draftKey ? handoffDrafts.current[draftKey] : undefined;
    if (recipient && previousHandoff?.source.message_id === msg.messageId &&
      previousHandoff.source.recipient === recipient && curDraft.includes(previousHandoff.quote)) {
      setFocusKey((key) => key + 1);
      return;
    }
    const text = msg.senderType === 'agent' ? extractThinking(msg.content).answer : msg.content;
    const lines = text.trim().split('\n');
    const quote = (recipient ? lines : lines.slice(0, 4)).map((line) => `> ${line}`).join('\n');
    const human = msg.senderType === 'human' || msg.senderType === 'user';
    const prefix = human ? '' : `@${msg.senderName} `;
    const snippet = quote + (lines.length > 4 ? '\n> ...' : '');
    const next = recipient
      ? `@${recipient} \n\nFrom ${msg.senderName}\n${quote}\n\n${curDraft}`
      : [curDraft, snippet, prefix].filter(Boolean).join('\n\n');
    if (recipient && draftKey) {
      handoffDrafts.current[draftKey] = {
        source: { message_id: msg.messageId, agent: msg.senderName, recipient },
        quote,
      };
    }
    saveDraft(next);
    setInjectedDraft(next);
    setFocusKey((k) => k + 1);
    if (recipient) toast.success(`Handoff to @${recipient} ready to edit`);
  }, [draftKey, saveDraft]);

  /*
    Replace the draft rather than append to it: this is "say that again, but
    right", not "add this below what I was writing". Anything already typed
    would be a different thought and joining the two produces neither.
  */
  // Home's task box: "start the session and send this". See lib/first-message.
  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;

  // Consume any pending first message queued for this session immediately upon mount / session change
  useEffect(() => {
    if (!currentSessionId) return;
    const pending = consumePendingFirstMessage(currentSessionId);
    if (pending) {
      void handleSendRef.current(pending);
    }
  }, [currentSessionId]);

  useEffect(() => {
    const onRequest = (e: Event) => {
      const detail = (e as CustomEvent<FirstMessageRequest>).detail;
      if (!detail) return;
      if (detail.sessionId === currentSessionIdRef.current) {
        consumePendingFirstMessage(detail.sessionId);
        void handleSendRef.current(detail.text.trim());
      }
    };
    window.addEventListener(SEND_FIRST_MESSAGE_EVENT, onRequest);
    return () => window.removeEventListener(SEND_FIRST_MESSAGE_EVENT, onRequest);
  }, []);

  const handleReusePrompt = useCallback((msg: WorkspaceMessage) => {
    saveDraft(msg.content);
    setInjectedDraft(msg.content);
    setFocusKey((k) => k + 1);
  }, [saveDraft]);

  /*
    RECORD WHAT THIS THREAD IS ABOUT, ONCE.

    The sidebar cannot compute this: the sessions list carries no transcript,
    only the newest message, which is how threads ended up named after whatever
    an agent last said — including its crashes. Here the whole conversation is
    loaded, so the first thing the user actually asked for is available, and it
    is written down the first time it is seen and never again.

    Deliberately not gated on the session being untitled: the cache is a
    fallback the sidebar consults only when there is no explicit title, so
    recording it for a named thread costs one localStorage entry and makes the
    name correct the moment someone clears the title.
  */
  useEffect(() => {
    if (!currentSessionId || displayMessages.length === 0) return;
    if (getDerivedTitle(currentSessionId)) return;
    const derived = deriveTitleFromMessages(displayMessages);
    if (derived) rememberDerivedTitle(currentSessionId, derived);
  }, [currentSessionId, displayMessages]);


  const activity = (
    <SessionActivity
      key={JSON.stringify([workspaceId, currentSessionId])}
      agents={agents}
      participants={sessionParticipants}
      turns={channelTurnRows}
      messages={isDM ? [] : displayMessages}
      pending={isDM ? [] : pendingActions}
      selectedDiff={turnDiff}
      turnDiffs={turnDiffs}
      workingDir={currentSessionWorkingDir}
      active={activeRightTab === 'activity' && isStudioOpen}
      focus={executionFocus?.sessionId === currentSessionId ? executionFocus.focus : null}
      onOpenDiff={openTurnDiff}
      onReveal={revealActivity}
      onOpenAgents={openAgentRecovery}
      onRetryAssignment={retryAssignment}
    />
  );

  return (
    <div ref={chatPane} className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-background">
      {activityTarget && createPortal(activity, activityTarget)}
      <ChannelHeader
        key={currentSessionId}
        currentSession={currentSession}
        onCloseTask={onCloseTask}
        currentSessionId={currentSessionId}
        isDM={isDM}
        agents={agents}
        activeHeaderAgents={activeHeaderAgents}
        workingHere={workingHere}
        currentSessionWorkingDir={currentSessionWorkingDir}
        gitChannelId={gitChannelId}
        gitStatus={gitStatus}
        refreshGit={refreshGit}
        isStudioOpen={isStudioOpen}
        executionActive={activeRightTab === 'activity'}
        attentionCount={isDM ? 0 : pendingActions.length}
        onOpenActivity={() => {
          if (selectedAgentName) setSelectedAgentName(null);
          setActiveRightTab('activity');
        }}
        filterOpen={filterOpen}
        filterActive={filterActive}
        exporting={exporting}
        onResumeSession={() => {
          if (currentSession) void openNewThread({ resumeFrom: currentSession });
        }}
        onRenameSession={async (title) => {
          if (!currentSessionId) return;
          await renameSession(currentSessionId, title);
        }}
        onToggleFilter={() => {
          if (filterOpen || filterActive) closeFilter();
          else setFilterOpen(true);
        }}
        onToggleStudio={() => {
          if (isStudioOpen) {
            setActiveRightTab(null);
          } else {
            if (selectedAgentName) setSelectedAgentName(null);
            setActiveRightTab('activity');
          }
        }}
        onOpenProjectWorkspace={() => setProjectWorkspaceOpen(true)}
        onExportMarkdown={handleExportMarkdown}
      />
      <RealtimeStatus />

      {/* Messages */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-background text-foreground">
        {loading && displayMessages.length === 0 ? (
          <div className="flex-1 flex flex-col justify-end p-6 space-y-5 max-w-(--chat-column) mx-auto w-full animate-pulse select-none">
            <div className="flex items-start gap-3">
              <div className="size-8 rounded-full bg-surface2 shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-4 bg-surface2 rounded w-28" />
                <div className="h-16 bg-surface2/70 rounded-2xl w-3/4" />
              </div>
            </div>
            <div className="flex items-start gap-3 justify-end">
              <div className="space-y-2 w-1/2">
                <div className="h-12 bg-surface3/80 rounded-2xl" />
              </div>
            </div>
          </div>
        ) : displayMessages.length === 0 ? (
          !loading && (messagesError || (currentSession && !isDraftSessionId(currentSession.sessionId) && currentSession.lastEventAt)) ? (
            <div className="relative flex-1 flex flex-col items-center justify-center p-6 text-center select-none">
              <AlertTriangle className="size-8 text-status-warning mb-3 opacity-80" />
              <h3 className="text-sm font-semibold text-foreground">Could not load messages</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                {messagesError || 'This thread has past activity, but messages could not be retrieved from the server.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (retryInitial) retryInitial();
                  else forceRefresh();
                }}
                className="mt-4 px-3.5 py-1.5 rounded-lg bg-surface2 hover:bg-surface3 border border-border text-xs font-medium text-foreground transition-colors cursor-pointer hover:border-border-hover"
              >
                Retry loading
              </button>
            </div>
          ) : (
            <SessionEmptyHero
              onlineAgentCount={sessionOnlineAgents.length}
              agentActionLabel={agentRecoveryLabel}
              onAgentAction={openAgentRecovery}
              onSelectPrompt={(prompt) => {
                setInjectedDraft(prompt);
                handleDraftChange(prompt);
                setFocusKey((k) => k + 1);
              }}
            >
              {!isDM && (
                <ChatInput
                  key={currentSessionId || 'empty-hero'}
                  onSend={handleSend}
                  agents={agents}
                  session={currentSession || undefined}
                  draft={injectedDraft}
                  onDraftChange={handleDraftChange}
                  onFocusChange={(focused) => (focused ? notifyFocus() : notifyBlur())}
                  focusKey={focusKey}
                  workingDir={currentSessionWorkingDir}
                  isWorking={!!currentSessionId && (activeSessionIds.has(currentSessionId) || stoppingSessionIds.has(currentSessionId))}
                  stopping={!!currentSessionId && stoppingSessionIds.has(currentSessionId)}
                  onStop={() => currentSessionId && stopAllAgents(currentSessionId)}
                  disabled={!currentUser.name.trim()}
                  disabledReason={!currentUser.name.trim() ? 'Set your username in settings to start chatting' : undefined}
                  sendBlockedReason={
                    !canChatInCurrentSession
                      ? (hasSpecificParticipants
                          ? 'All participant agents in this thread are offline. Connect one to send.'
                          : 'No agents are online in this workspace. Connect one to send.')
                      : undefined
                  }
                  suppressSendBlockedNotice={!canChatInCurrentSession}
                />
              )}
            </SessionEmptyHero>
          )
        ) : (
          <>
          {(filterOpen || filterActive) && (
            <div className="shrink-0 border-b border-border bg-surface2 px-4 py-2 sm:px-5">
              <TranscriptFilterBar
                value={transcriptFilter}
                onChange={setTranscriptFilter}
                onClose={closeFilter}
                agentNames={speakingAgents}
                shown={filteredMessages.length}
                total={displayMessages.length}
              />
              {hasOlder && (
                <div className="mt-1.5 px-2.5 py-1 bg-surface2/60 border border-border/50 rounded-lg text-3xs text-foreground-extra-muted flex items-center justify-between">
                  <span>Showing matches from loaded messages. Earlier messages are not searched.</span>
                  <button
                    type="button"
                    onClick={() => loadOlder?.()}
                    disabled={loadingOlder}
                    className="text-primary hover:underline font-medium ml-2 cursor-pointer"
                  >
                    {loadingOlder ? 'Loading...' : 'Load earlier messages'}
                  </button>
                </div>
              )}
            </div>
          )}

          {isDM && pendingActions.length > 0 && (
            <div className="px-4 lg:px-8 pt-2">
              <div className="flex items-center justify-between p-2.5 rounded-lg border border-status-warning/25 bg-status-muted-warning text-xs text-status-warning">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0 text-status-warning" />
                  <span>
                    You have <strong>{pendingActions.length}</strong> item{pendingActions.length > 1 ? 's' : ''} waiting for your review ({pendingActions[0].label})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => revealActivity(pendingActions[0].id)}
                  className="px-2.5 py-1 rounded-md bg-status-warning/10 hover:bg-status-warning/20 font-medium transition-colors cursor-pointer text-2xs"
                >
                  Jump to item
                </button>
              </div>
            </div>
          )}
          <ChatMessages
            messages={filteredMessages}
            agents={agents}
            // A kind filter IS a step view: collapsing the steps it selected
            // would show a filtered transcript with nothing in it.
            showAllSteps={showAllSteps || transcriptFilter.kind !== 'all'}
            scrollKey={scrollKey}
            loadOlder={loadOlder}
            hasOlder={hasOlder}
            loadingOlder={loadingOlder}
            workingDir={currentSessionWorkingDir}
            onRegenerate={handleRegenerateMessage}
            onQuoteReply={handleQuoteReply}
            onReusePrompt={handleReusePrompt}
            focus={transcriptFocus?.sessionId === currentSessionId ? transcriptFocus.focus : null}
            inspectStep={inspectStep}
            turnDiffs={turnDiffs}
            className="flex-1 overflow-y-auto px-4 lg:px-8 py-4"
          />
          </>
        )}

        {/* Input — hidden for read-only DM views or when empty hero has its own centered composer */}
        {!isDM && displayMessages.length > 0 && (
          <div className="relative shrink-0 border-t border-border/60 bg-surface2 px-4 pb-3 pt-2.5 sm:px-5 sm:pb-4">
            {/* Shares `--chat-column` with the message list above it. */}
            <div className="mx-auto w-full max-w-(--chat-column)">
              {!canChatInCurrentSession && (
                <div
                  className="mb-1.5 flex items-center justify-between gap-2 px-1.5 py-0.5 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="size-3.5 shrink-0 text-status-warning" />
                    {sessionAgents.some((agent) => agent.status === 'launching') ? (
                      <span className="truncate">Waiting for an agent to connect</span>
                    ) : !hasSpecificParticipants ? (
                      <span className="truncate">{agents.length > 0 ? 'No agents are online' : 'No agents registered'}</span>
                    ) : sessionParticipants.length <= 2 ? (
                      <span className="truncate">
                        {sessionParticipants.map((p) => `@${p}`).join(' and ')}{' '}
                        {sessionParticipants.length === 1 ? 'is' : 'are'} offline
                      </span>
                    ) : (
                      <Hint label={sessionParticipants.map((p) => `@${p}`).join(', ')}>
                        <span className="truncate cursor-default">
                          All {sessionParticipants.length} agents in this thread are offline
                        </span>
                      </Hint>
                    )}
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={openAgentRecovery}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {agentRecoveryLabel}
                    </button>
                  </div>
                </div>
              )}

              <ChatInput
                key={currentSessionId || 'empty'}
                onSend={handleSend}
                agents={agents}
                session={currentSession || undefined}
                draft={injectedDraft}
                onDraftChange={handleDraftChange}
                onFocusChange={(focused) => focused ? notifyFocus() : notifyBlur()}
                focusKey={focusKey}
                workingDir={currentSessionWorkingDir}
                isWorking={!!currentSessionId && (activeSessionIds.has(currentSessionId) || stoppingSessionIds.has(currentSessionId))}
                stopping={!!currentSessionId && stoppingSessionIds.has(currentSessionId)}
                onStop={() => currentSessionId && stopAllAgents(currentSessionId)}
                disabled={!currentUser.name.trim()}
                disabledReason={!currentUser.name.trim() ? 'Set your username in settings to start chatting' : undefined}
                sendBlockedReason={
                  !canChatInCurrentSession
                    ? (hasSpecificParticipants
                        ? 'All participant agents in this thread are offline. Connect one to send.'
                        : 'No agents are online in this workspace. Connect one to send.')
                    : undefined
                }
                suppressSendBlockedNotice={!canChatInCurrentSession}
              />
            </div>
          </div>
        )}

        {currentSessionWorkingDir && (
          <ProjectWorkspaceDialog
            open={projectWorkspaceOpen}
            onOpenChange={setProjectWorkspaceOpen}
            dir={currentSessionWorkingDir}
          />
        )}
      </div>
      {isMobile && (
        <div hidden={activeRightTab !== 'activity'} className={cn('absolute inset-0 z-20 flex flex-col bg-background', activeRightTab !== 'activity' && 'hidden')}>
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1.5">
            <Button type="button" size="sm" variant="ghost" onClick={() => setActiveRightTab(null)}>
              <ArrowLeft className="size-3.5" /> Conversation
            </Button>
            {turnDiff && <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => setActiveRightTab('diff')}>Diff</Button>}
          </div>
          <div className="min-h-0 flex-1">{activity}</div>
        </div>
      )}
      {isMobile && activeRightTab === 'diff' && turnDiff && (
        <div className="absolute inset-0 z-20">
          <TurnDiffPanel
            key={turnDiff.turnId}
            selection={turnDiff}
            onBack={() => setActiveRightTab('activity')}
            onSelect={openTurnDiff}
          />
        </div>
      )}
    </div>
  );
}
