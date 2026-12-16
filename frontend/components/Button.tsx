// frontend/components/Button.tsx
// Button and IconButton primitives (02-UI-SPEC "Primitives"). Buy and Sell always carry text
// labels, so direction is never encoded by fill color alone.
import { Loader2 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/cn";

export type ButtonVariant = "buy" | "sell" | "submit" | "destructive" | "ghost" | "text";
export type ButtonSize = "md" | "lg";

const BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md " +
  "text-sm leading-5 font-semibold select-none " +
  "transition-[filter,background-color,border-color,color] duration-(--motion-fast) ease-out " +
  "focus-visible:focus-glow disabled:cursor-not-allowed disabled:opacity-40 " +
  "[&_svg]:size-4 [&_svg]:shrink-0";

const SIZES: Record<ButtonSize, string> = {
  md: "h-8 px-3",
  lg: "h-10 px-4",
};

const FILLED_HOVER = "enabled:hover:brightness-[1.08]";

const VARIANTS: Record<ButtonVariant, string> = {
  buy: cn("bg-up text-bg", FILLED_HOVER),
  sell: cn("bg-down text-bg", FILLED_HOVER),
  // Submit purple is a fill only, always with white text (7.6:1), never text or a line.
  submit: "bg-submit text-white enabled:hover:bg-submit-hover",
  destructive: cn("bg-down text-bg", FILLED_HOVER),
  ghost: "border border-border bg-transparent text-ink enabled:hover:bg-raised",
  text: "bg-transparent text-primary enabled:hover:underline underline-offset-2",
};

export type ButtonProps = Omit<ComponentProps<"button">, "children"> & {
  variant: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  /** Disables the button, marks it busy and swaps the icon for a spinner. */
  loading?: boolean;
  /** The progressive label shown while loading ("Buying…"). */
  loadingLabel?: string;
  children?: ReactNode;
};

export function Button({
  variant,
  size = "md",
  icon,
  loading = false,
  loadingLabel,
  disabled,
  type = "button",
  className,
  children,
  ...rest
}: ButtonProps) {
  const shownIcon = loading ? <Loader2 aria-hidden="true" className="animate-spin" /> : icon;
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? true : undefined}
      data-variant={variant}
      className={cn(BASE, SIZES[size], VARIANTS[variant], className)}
    >
      {shownIcon}
      {loading && loadingLabel ? loadingLabel : children}
    </button>
  );
}

export type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "children"> & {
  /** Required: an icon-only control must have an accessible name. */
  "aria-label": string;
  icon: ReactNode;
};

export function IconButton({ icon, type = "button", className, ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-ink-muted",
        "pointer-coarse:size-11",
        "transition-colors duration-(--motion-fast) ease-out",
        "enabled:hover:bg-raised enabled:hover:text-ink focus-visible:focus-glow",
        "disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:size-4",
        className,
      )}
    >
      {icon}
    </button>
  );
}
