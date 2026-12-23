import {
  Check,
  ChevronRight,
  Copy,
  Circle,
  FileText,
  Globe2,
  ImageIcon,
  MessageSquare,
  PencilLine,
  Search,
  Sparkles,
  SquareTerminal,
  Wrench,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { copyWithToast } from "@/lib/desktop";
import { useEffect, useRef, useState } from "react";
import { EASE_OUT, SPRING_LAYOUT } from "@/lib/ease";
import { cn } from "@/lib/utils";
import type {
  AgentActivityCustom,
  AgentActivityItem,
  AgentActivitySearch,
  AgentActivityStep,
  AgentActivityText,
  AgentActivityTool,
  AgentActivityTrace,
  AgentSearchResult,
} from "./types";

function StepRow({ item }: { item: AgentActivityStep }) {
  const state = item.status ?? "complete";

  return (
    <div className="flex min-h-7 items-start gap-2.5 rounded-md px-1.5 py-1">
      <span
        aria-hidden="true"
        className="mt-0.5 grid size-4 shrink-0 place-items-center text-muted-foreground/70"
      >
        {state === "complete" ? (
          <Check className="size-4" strokeWidth={1.8} />
        ) : state === "active" ? (
          <span className="relative grid size-3 place-items-center">
            <motion.span
              className="absolute inset-0 rounded-full bg-foreground/10"
              animate={{ opacity: [0.35, 0.8, 0.35] }}
              transition={{ duration: 1.5, repeat: Number.POSITIVE_INFINITY }}
            />
            <span className="size-1.5 rounded-full bg-foreground/60" />
          </span>
        ) : (
          <Circle className="size-3" strokeWidth={1.5} />
        )}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 leading-5",
          state === "pending" ? "text-muted-foreground/55" : "text-foreground/90",
        )}
      >
        {item.label}
      </span>
      {item.meta ? (
        <span className="shrink-0 leading-5 text-muted-foreground/55">
          {item.meta}
        </span>
      ) : null}
    </div>
  );
}

function TextRow({ item }: { item: AgentActivityText }) {
  return (
    <div className="rounded-md px-1.5 py-1 leading-5 text-muted-foreground">
      {item.content}
    </div>
  );
}

function SearchResultRow({
  result,
}: {
  result: AgentSearchResult;
}) {
  const content = (
    <>
      <span
        aria-hidden="true"
        className="grid size-5 shrink-0 place-items-center text-muted-foreground"
      >
        {result.icon ?? <Globe2 className="size-3" strokeWidth={2} />}
      </span>
      <span className="min-w-0 truncate font-medium text-foreground/90">
        {result.title}
      </span>
      {result.domain ? (
        <span className="min-w-0 truncate text-muted-foreground/55">
          {result.domain}
        </span>
      ) : null}
    </>
  );
  const className = cn(
    "flex min-h-7 items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none transition-colors",
    result.url && "focus-visible:ring-2 focus-visible:ring-ring",
  );

  return result.url ? (
    <a href={result.url} className={className}>
      {content}
    </a>
  ) : (
    <div className={className}>{content}</div>
  );
}

function SearchRow({ item }: { item: AgentActivitySearch }) {
  const reduce = useReducedMotion() ?? false;
  const enter = reduce ? { opacity: 1 } : { opacity: 0, y: 6 };
  const visible = { opacity: 1, y: 0 };
  const exit = reduce ? { opacity: 0 } : { opacity: 0, y: -3 };
  const transition = reduce
    ? { duration: 0 }
    : {
        opacity: { duration: 0.18, ease: EASE_OUT },
        y: SPRING_LAYOUT,
        layout: SPRING_LAYOUT,
      };

  return (
    <div className="space-y-0.5">
      <div className="flex min-h-7 items-center gap-2.5 rounded-md px-1.5 py-1 text-muted-foreground">
        <Search aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.7} />
        <span className="min-w-0 truncate">{item.query}</span>
      </div>
      {item.results?.length ? (
        <div className="space-y-0.5 pl-4">
          <AnimatePresence initial mode="popLayout">
            {item.results.map((result) => (
              <motion.div
                layout="position"
                key={result.id}
                initial={enter}
                animate={visible}
                exit={exit}
                transition={transition}
              >
                <SearchResultRow result={result} />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      ) : null}
      <AnimatePresence initial>
        {item.moreCount ? (
          <motion.div
            key="more-results"
            initial={enter}
            animate={visible}
            exit={exit}
            transition={transition}
            className="px-1.5 py-1 pl-8 text-muted-foreground/55"
          >
            +{item.moreCount} more
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function ActionIcon({ action }: { action: string }) {
  if (action === "search") return <Search className="size-4" />;
  if (action === "read") return <FileText className="size-4" />;
  if (action === "edit" || action === "write") {
    return <PencilLine className="size-4" />;
  }
  if (action === "run") return <SquareTerminal className="size-4" />;
  return <Wrench className="size-4" />;
}

export function ToolRow({ item, defaultOpen = false }: { item: AgentActivityTool; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!item.focus) return;
    setOpen(true);
    const frame = requestAnimationFrame(() => rowRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [item.focus]);
  const action = item.action.charAt(0).toUpperCase() + item.action.slice(1);
  const failed = item.status === "failed" || item.status === "blocked";
  const target = typeof item.target === "string" ? item.target : "";
  const copyValue = item.copyValue;
  const file = ["read", "edit", "write"].includes(item.action);
  const split = file ? Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\")) + 1 : 0;
  const expandable = item.detail != null;
  const Row = expandable ? "button" : "div";
  return (
    <div ref={rowRef} data-execution-step-focus={item.focus ? "true" : undefined}
      className={cn("group/tool min-w-0 rounded-md", item.focus && "bg-selection")}>
      <div className="flex min-w-0 items-center gap-1">
        <Row
          {...(expandable ? { type: "button" as const, "aria-expanded": open, onClick: () => setOpen(!open) } : {})}
          className={cn(
            "flex min-h-7 min-w-0 items-center gap-2 rounded-md text-left text-[13px] text-muted-foreground",
            expandable && "cursor-pointer outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center [&>svg]:size-3.5",
            failed && "text-status-danger", item.status === "running" && "text-primary motion-safe:animate-pulse")}>
            <ActionIcon action={item.action} />
          </span>
          <span className="max-w-36 shrink-0 truncate font-medium">{action}</span>
          {item.target ? (
            <span title={target || undefined} className="flex min-w-0 select-text font-mono text-xs text-foreground/90">
              {split > 0 ? (
                <>
                  <span className="truncate text-muted-foreground">{target.slice(0, split)}</span>
                  <span className="max-w-full shrink-0 truncate">{target.slice(split)}</span>
                </>
              ) : <span className="truncate">{item.target}</span>}
            </span>
          ) : null}
          {failed && <span className="shrink-0 text-xs text-status-danger">{item.status}</span>}
          {item.status === "running" && <span className="sr-only">running</span>}
          {typeof item.additions === "number" && <span className="text-xs tabular-nums text-status-success">+{item.additions}</span>}
          {typeof item.deletions === "number" && <span className="text-xs tabular-nums text-status-danger">−{item.deletions}</span>}
          {expandable && <ChevronRight aria-hidden className={cn("size-3 shrink-0 motion-safe:transition-transform", open && "rotate-90")} />}
        </Row>
        {item.actions}
        {copyValue && (
          <button
            type="button"
            title={file ? "Copy path" : "Copy command"}
            aria-label={file ? "Copy path" : "Copy command"}
            onClick={() => void copyWithToast(copyValue, file ? "Path copied" : "Command copied")}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground md:opacity-0 md:group-hover/tool:opacity-100 md:group-focus-within/tool:opacity-100"
          >
            <Copy className="size-3" />
          </button>
        )}
      </div>
      {expandable && open && <div className="ml-2 min-w-0">{item.detail}</div>}
    </div>
  );
}

function CustomRow({ item }: { item: AgentActivityCustom }) {
  return <div className="min-w-0 px-1.5 py-0.5">{item.node}</div>;
}

function TraceIcon({ kind }: { kind: AgentActivityTrace["kind"] }) {
  if (kind === "thinking") return <Sparkles className="size-4" />;
  if (kind === "message") return <MessageSquare className="size-4" />;
  if (kind === "write") return <PencilLine className="size-4" />;
  if (kind === "run") return <SquareTerminal className="size-4" />;
  if (kind === "read") return <ImageIcon className="size-4" />;
  return <Wrench className="size-4" />;
}

function TraceRow({ item }: { item: AgentActivityTrace }) {
  return (
    <div className="grid min-h-8 grid-cols-[1rem_auto_minmax(0,1fr)] items-center gap-2.5 rounded-md px-1.5 py-0.5">
      <span
        aria-hidden="true"
        className="grid size-4 place-items-center text-muted-foreground/70"
      >
        {item.icon ?? <TraceIcon kind={item.kind} />}
      </span>
      <span className="font-medium text-foreground/90">{item.label}</span>
      {item.detail ? (
        <span className="min-w-0 truncate rounded-lg bg-muted/80 px-2.5 py-1 font-mono text-xs text-muted-foreground/70">
          {item.detail}
        </span>
      ) : (
        <span />
      )}
    </div>
  );
}

export function ActivityRow({ item }: { item: AgentActivityItem }) {
  if (item.type === "text") return <TextRow item={item} />;
  if (item.type === "search") return <SearchRow item={item} />;
  if (item.type === "tool") return <ToolRow item={item} />;
  if (item.type === "trace") return <TraceRow item={item} />;
  if (item.type === "custom") return <CustomRow item={item} />;
  return <StepRow item={item} />;
}
