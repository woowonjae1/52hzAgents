"use client";
// beui.dev/components/agents/chat-app

import {
  Check,
  ChevronDown,
  CircleAlert,
  LoaderCircle,
  ShieldCheck,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  AgentCode,
  type AgentCodeLanguage,
} from "@/components/agents/agent-code";
import { AgentDisclosure } from "@/components/agents/agent-disclosure";
import {
  ApprovalItem, ApprovalItemActions, ApprovalItemContent, ApprovalItemHeader, ApprovalItemMedia, ApprovalItemTitle,
} from "@/components/ui/ai-elements";
import { Button } from "@/components/ui/button";
import { SPRING_SWAP } from "@/lib/ease";
import { cn } from "@/lib/utils";

export type ToolApprovalStatus =
  | "pending"
  | "approving"
  | "approved"
  | "denied"
  | "running"
  | "complete"
  | "error"
  | "expired";

export interface ToolApprovalParameter {
  id: string;
  label: ReactNode;
  value: ReactNode;
}

export interface ToolApprovalCodeProps {
  code: string;
  language?: AgentCodeLanguage;
  className?: string;
}

export interface ToolApprovalProps {
  tool: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  parameters?: ToolApprovalParameter[];
  status?: ToolApprovalStatus;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onApprove?: () => void;
  onAlwaysAllow?: () => void;
  onDeny?: () => void;
  className?: string;
}

function getStatusCopy(status: ToolApprovalStatus) {
  if (status === "approving") return "Approving";
  if (status === "approved") return "Approved";
  if (status === "denied") return "Denied";
  if (status === "running") return "Running";
  if (status === "complete") return "Completed";
  if (status === "error") return "Failed";
  if (status === "expired") return "Expired";
  return "Approval required";
}

function getStatusBadgeClass(status: ToolApprovalStatus) {
  if (status === "denied" || status === "error") {
    return "bg-destructive/10 text-destructive";
  }
  return status === "pending" ? "bg-status-muted-warning text-status-warning" : "bg-muted text-muted-foreground";
}

export function ToolApprovalCode({
  code,
  language = "bash",
  className,
}: ToolApprovalCodeProps) {
  return (
    <AgentCode
      code={code}
      language={language}
      className={cn(
        // Parameter values sit in a narrow grid column with nowhere to scroll
        // on touch, so they wrap instead of clipping (as ToolResultOutput does).
        "whitespace-pre-wrap break-words rounded-lg border border-border/50 bg-muted/30 px-2.5 py-2",
        className,
      )}
    />
  );
}

export function ToolApproval({
  tool,
  title = "Allow this tool to run?",
  description,
  parameters = [],
  status = "pending",
  open,
  defaultOpen,
  onOpenChange,
  onApprove,
  onAlwaysAllow,
  onDeny,
  className,
}: ToolApprovalProps) {
  const reduce = useReducedMotion() ?? false;
  const baseId = useId();
  const detailsId = `${baseId}-details`;
  const previousStatus = useRef(status);
  const isPending = status === "pending";
  const [internalOpen, setInternalOpen] = useState(defaultOpen ?? isPending);
  const currentOpen = open ?? internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange, open],
  );
  const busy = status === "approving" || status === "running";
  const pending = status === "pending";
  const error = status === "error";

  useEffect(() => {
    if (previousStatus.current === "pending" && status !== "pending") {
      setOpen(false);
    }
    previousStatus.current = status;
  }, [setOpen, status]);

  return (
    <ApprovalItem
      data-state={status}
      aria-busy={busy}
      className={cn(status === 'pending' && 'border-status-warning/35', className)}
    >
      <ApprovalItemHeader className="px-4 py-3">
        <ApprovalItemMedia className={cn(error && "text-destructive", pending && "bg-status-muted-warning text-status-warning")}>
          {busy ? (
            <LoaderCircle className={cn("size-4", !reduce && "animate-spin")} />
          ) : error ? (
            <CircleAlert className="size-4" />
          ) : status === "denied" ? (
            <X className="size-4" />
          ) : status === "approved" || status === "complete" ? (
            <Check className="size-4" />
          ) : status === "expired" ? (
            <CircleAlert className="size-4 opacity-50" />
          ) : (
            <ShieldCheck className="size-4" />
          )}
        </ApprovalItemMedia>

        <ApprovalItemContent className="basis-36">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <ApprovalItemTitle>{title}</ApprovalItemTitle>
            <span
              className={cn(
                "shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-medium",
                getStatusBadgeClass(status),
              )}
            >
              {getStatusCopy(status)}
            </span>
          </div>
          <div className="truncate font-mono text-xs text-muted-foreground">{tool}</div>
          {description ? (
            <p data-slot="item-description" className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
          ) : null}

          {parameters.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={currentOpen}
              aria-controls={detailsId}
              onClick={() => setOpen(!currentOpen)}
              className="-ms-1.5 mt-1 h-6 w-fit gap-1 px-1.5"
            >
              View details
              <motion.span
                aria-hidden="true"
                animate={{ rotate: currentOpen ? 180 : 0 }}
                transition={reduce ? { duration: 0 } : SPRING_SWAP}
              >
                <ChevronDown className="size-3.5" />
              </motion.span>
            </Button>
          ) : null}
        </ApprovalItemContent>
      </ApprovalItemHeader>

      <AgentDisclosure
        id={detailsId}
        open={currentOpen}
      >
        <dl className="mx-4 mb-3 grid gap-2 rounded-lg border border-border bg-surface2 p-3">
          {parameters.map((parameter) => (
            <div
              key={parameter.id}
              className="grid grid-cols-[minmax(0,4.5rem)_minmax(0,1fr)] items-baseline gap-2.5 text-xs sm:grid-cols-[minmax(0,7rem)_minmax(0,1fr)]"
            >
              <dt className="text-muted-foreground">{parameter.label}</dt>
              <dd className="min-w-0 break-words font-mono text-foreground/85">
                {parameter.value}
              </dd>
            </div>
          ))}
        </dl>
      </AgentDisclosure>

      {pending && (
        <ApprovalItemActions className="justify-end border-t border-border bg-surface2 px-4 py-2.5">
          <Button type="button" variant="ghost" size="sm" onClick={onDeny}>Deny</Button>
          {onAlwaysAllow && (
            <Button type="button" variant="outline" size="sm" onClick={onAlwaysAllow}>Always allow</Button>
          )}
          <Button type="button" size="sm" onClick={onApprove}>Allow once</Button>
        </ApprovalItemActions>
      )}
    </ApprovalItem>
  );
}
