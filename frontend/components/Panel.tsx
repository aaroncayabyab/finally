// frontend/components/Panel.tsx
// Panel and PanelState primitives (02-UI-SPEC "Primitives"). PanelState carries the empty and
// error states; it is deliberately not a live region (only the status pill, toasts and inline
// errors are announced). Server text is rendered as React text only (T-02-09).
import { useId, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";

export type PanelProps = {
  title?: string;
  /** A decorative icon before the title (the chat's avatar mark); hidden from assistive tech. */
  titleIcon?: ReactNode;
  /** Overrides the generated heading id, for an outer element's aria-labelledby (chat drawer). */
  titleId?: string;
  /** Shown after the title as a bare number ("Positions 3"). */
  count?: number;
  actions?: ReactNode;
  /** Drop the 16 px body padding: lists and tables own their row padding. */
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  testId?: string;
  children?: ReactNode;
};

export function Panel({
  title,
  titleIcon,
  titleId: titleIdProp,
  count,
  actions,
  flush = false,
  className,
  bodyClassName,
  testId,
  children,
}: PanelProps) {
  const generatedId = useId();
  const titleId = titleIdProp ?? generatedId;
  const hasHeader = title != null || actions != null;
  return (
    <section
      aria-labelledby={title != null ? titleId : undefined}
      data-testid={testId}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-panel",
        className,
      )}
    >
      {hasHeader && (
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-baseline gap-2">
            {titleIcon != null && (
              <span aria-hidden="true" className="flex shrink-0 self-center">
                {titleIcon}
              </span>
            )}
            {title != null && (
              <h2
                id={titleId}
                className="truncate text-xs leading-4 font-semibold tracking-[0.06em] text-ink-muted uppercase"
              >
                {title}
              </h2>
            )}
            {count != null && (
              <span className="text-xs leading-4 text-ink-muted tabular-nums">{count}</span>
            )}
          </div>
          {actions != null && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("min-h-0 flex-1", !flush && "p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export type PanelStateProps = {
  /** A 20 px lucide icon element, drawn in muted ink. */
  icon?: ReactNode;
  heading: string;
  body?: string;
  action?: { label: string; onClick: () => void };
  className?: string;
  testId?: string;
};

export function PanelState({ icon, heading, body, action, className, testId }: PanelStateProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex h-full flex-col items-center justify-center gap-2 p-6 text-center",
        className,
      )}
    >
      {icon != null && (
        <span aria-hidden="true" className="text-ink-muted [&_svg]:size-5">
          {icon}
        </span>
      )}
      <h3 className="text-xl leading-7 font-semibold text-ink">{heading}</h3>
      {body != null && (
        <p className="max-w-sm text-sm leading-[1.5] text-ink-muted">{body}</p>
      )}
      {action != null && (
        <Button variant="text" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
