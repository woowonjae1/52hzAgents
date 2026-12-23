import { useState } from 'react';
import { cn } from '@/lib/utils';
import { deriveIdentityColor } from '@/lib/identity-colors';
import { resolveAgentIconName } from '@/lib/agent-catalog';
import { stripAddressPrefix } from '@/lib/types';
import { Hint } from '@/components/ui/hint';

const KNOWN_AGENTS = [
  'amp', 'anthropic', 'antigravity', 'agy', 'cerebras', 'claude', 'cline', 'codex', 'copilot', 'cursor',
  'custom', 'deepseek', 'elevenlabs', 'fal', 'fireworks', 'gemini', 'google', 'goose', 'grok', 'groq',
  'hermes', 'kilo', 'kimi', 'manus', 'mistral', 'nanoclaw', 'openai', 'openclaw', 'opencode', 'openhands', 'openrouter',
  'perplexity', 'pi', 'replicate', 'sambanova', 'sensenova', 'stability', 'together', 'xai', 'yaml-agent'
];

function findKnownAgent(key: string): string | undefined {
  if (!key) return undefined;
  // Exact match first
  const exact = KNOWN_AGENTS.find(k => k === key);
  if (exact) return exact;
  // Partial match with word-boundary protection for short tokens like 'pi'
  return KNOWN_AGENTS.find(k => {
    if (k.length <= 2) {
      return new RegExp(`(^|[^a-z0-9])${k}([^a-z0-9]|$)`, 'i').test(key);
    }
    return key.includes(k);
  });
}

const PNG_AGENTS: string[] = [];

interface AgentAvatarProps {
  name: string;
  agentType?: string | null;
  size?: number;
  status?: string;
  showStatus?: boolean;
  className?: string;
  square?: boolean;
  tile?: boolean;
}

export function AgentAvatar({ name = '', agentType, size = 28, status, showStatus = false, className, square = false, tile = false }: AgentAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const cleanName = stripAddressPrefix(name).trim();
  const lowercaseName = cleanName.toLowerCase();

  // Cloud agents report "cloud:<provider>"; the provider is what has an icon.
  // resolveAgentIconName maps roster names with no icon of their own
  // (chatgpt → openai) before matching.
  const typeKey = resolveAgentIconName((agentType || '').replace(/^cloud:/, '').trim());
  const nameKey = resolveAgentIconName(lowercaseName);
  const matchedAgent =
    (typeKey ? findKnownAgent(typeKey) : undefined) ||
    findKnownAgent(nameKey);
  const isPng = matchedAgent ? PNG_AGENTS.includes(matchedAgent) : false;
  const isOffline = status === 'offline';
  const identityFill = deriveIdentityColor(cleanName || 'agent');
  const initial = (cleanName || '?').charAt(0).toUpperCase();
  // A real brand mark renders bare; only the generated initial tile is framed.
  const hasBrandMark = Boolean(matchedAgent) && !imgError;
  const isVariant = Boolean(!tile && matchedAgent && lowercaseName !== matchedAgent && cleanName.length > matchedAgent.length);
  const variantSuffix = isVariant
    ? cleanName.replace(new RegExp(`^${matchedAgent}[-_]?`, 'i'), '').slice(0, 2).toUpperCase()
    : null;

  return (
    <div
      className={cn(
        'relative shrink-0 ui-transition duration-200 select-none',
        isOffline && 'opacity-80',
        className
      )}
      style={{ width: size, height: size }}
    >
      <div
        className={cn(
          'flex items-center justify-center shrink-0 overflow-hidden',
          tile && "rounded-[30%] border border-border bg-muted",
          !tile && !hasBrandMark && [
            square ? 'rounded-xl' : 'rounded-full',
            'border border-border dark:border-white/[0.1] bg-surface2/90 dark:bg-surface2/80',
          ],
        )}
        style={{ width: size, height: size }}
      >
        {matchedAgent && !imgError ? (
          <img
            src={`/icons/agents/${matchedAgent}.${isPng ? 'png' : 'svg'}?v=52hz-1`}
            alt={cleanName}
            onError={() => setImgError(true)}
            className={cn(
              tile ? 'size-[64%] object-contain' : 'w-full h-full object-contain',
              ['cursor', 'openai', 'codex', 'grok', 'xai', 'pi', 'cline', 'kilo', 'opencode', 'copilot'].includes(matchedAgent) && 'dark:invert'
            )}
          />
        ) : (
          <span
            className={cn("flex h-full w-full items-center justify-center font-semibold uppercase", tile ? "text-foreground" : "text-white tracking-wider")}
            style={{
              background: tile ? `color-mix(in srgb, ${identityFill} 18%, var(--muted))` : `linear-gradient(135deg, color-mix(in srgb, ${identityFill} 80%, black) 0%, color-mix(in srgb, ${identityFill} 50%, black) 100%)`,
              fontSize: Math.max(9, Math.round(size * 0.42))
            }}
            aria-label={cleanName}
          >
            {initial}
          </span>
        )}
      </div>
      {hasBrandMark && variantSuffix && size >= 24 && (
        <span
          className="absolute -top-1 -right-1 px-1 py-0.2 rounded-md bg-surface3 text-foreground font-mono font-bold text-[9px] border border-border shadow-xs leading-tight pointer-events-none select-none"
        >
          {variantSuffix}
        </span>
      )}
      {showStatus && size >= 20 && (
        <span className={cn(
          'absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-surface0',
          size >= 28 ? 'size-3' : 'size-2.5',
          status === 'online'
            ? 'bg-status-success'
            : 'bg-foreground-extra-muted/60 dark:bg-surface4'
        )} />
      )}
    </div>
  );
}

export interface AgentStackItem {
  name: string;
  agentType?: string | null;
  status?: string;
}

export interface AgentAvatarStackProps {
  agents: AgentStackItem[];
  max?: number;
  size?: number;
  className?: string;
  showTooltip?: boolean;
}

export function AgentAvatarStack({
  agents,
  max = 3,
  size = 18,
  className,
  showTooltip = true,
}: AgentAvatarStackProps) {
  const shown = agents.slice(0, max);
  const extra = agents.length - max;

  if (shown.length === 0) return null;

  if (shown.length === 1) {
    const single = (
      <AgentAvatar
        name={shown[0].name}
        agentType={shown[0].agentType}
        status={shown[0].status}
        size={size}
        className={className}
      />
    );
    if (showTooltip) {
      return (
        <Hint label={`@${stripAddressPrefix(shown[0].name)}`} side="top">
          {single}
        </Hint>
      );
    }
    return single;
  }

  const stackContent = (
    <div className={cn('inline-flex items-center -space-x-1.5 shrink-0 select-none', className)}>
      {shown.map((agent, idx) => (
        <div
          key={`${agent.name}-${idx}`}
          className="rounded-full ring-1.5 ring-surface0 dark:ring-surface-sidebar bg-surface-sidebar relative"
          style={{ zIndex: shown.length - idx }}
        >
          <AgentAvatar
            name={agent.name}
            agentType={agent.agentType}
            size={size}
            status={agent.status}
          />
        </div>
      ))}
      {extra > 0 && (
        <div
          className="rounded-full bg-surface3 flex items-center justify-center font-mono font-medium tracking-tighter text-foreground-muted ring-1.5 ring-surface0 dark:ring-surface-sidebar leading-none select-none relative z-0 px-0.5"
          style={{ height: size, minWidth: size, fontSize: Math.max(8, Math.round(size * 0.48)) }}
        >
          +{extra}
        </div>
      )}
    </div>
  );

  if (showTooltip) {
    const label = agents.map((a) => `@${stripAddressPrefix(a.name)}`).join(', ');
    return (
      <Hint label={`Agents: ${label}`} side="top">
        {stackContent}
      </Hint>
    );
  }

  return stackContent;
}

