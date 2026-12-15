// frontend/components/Input.tsx
// Text input primitive (02-UI-SPEC "Primitives"). React 19: `ref` arrives as a normal prop.
import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

export type InputProps = Omit<ComponentProps<"input">, "size"> & {
  /** 32 px in panels, 40 px in the trade bar. */
  size?: "md" | "lg";
  invalid?: boolean;
  /** Geist Mono, for ticker fields. */
  mono?: boolean;
};

export function Input({ size = "md", invalid = false, mono = false, className, ...rest }: InputProps) {
  return (
    <input
      {...rest}
      aria-invalid={invalid ? true : undefined}
      className={cn(
        "w-full min-w-0 rounded-md border border-border bg-raised px-3 text-sm leading-5 text-ink",
        "placeholder:text-ink-faint",
        "transition-[border-color,box-shadow] duration-(--motion-fast) ease-out",
        "enabled:hover:border-border-strong focus:border-primary focus:focus-glow",
        "disabled:cursor-not-allowed disabled:opacity-40",
        size === "lg" ? "h-10" : "h-8",
        mono && "font-mono",
        invalid && "border-down enabled:hover:border-down",
        className,
      )}
    />
  );
}
