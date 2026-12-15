import type { ReactNode } from "react";

interface PanelProps {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  testId?: string;
}

/** A bordered terminal pane with a slim title strip. */
export default function Panel({ title, meta, children, className = "", bodyClassName = "", testId }: PanelProps) {
  return (
    <section
      data-testid={testId}
      aria-label={title}
      className={`flex h-full min-h-0 min-w-0 flex-col border border-rule bg-panel ${className}`}
    >
      <header className="flex h-7 shrink-0 items-center justify-between gap-2 border-b border-rule px-3">
        <h2 className="w-cond text-[12px] font-semibold tracking-wide text-bright">{title}</h2>
        {meta ? <div className="w-cond truncate text-[11px] text-dim">{meta}</div> : null}
      </header>
      <div className={`min-h-0 flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  );
}
