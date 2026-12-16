// frontend/components/Skeleton.tsx
// Loading placeholder (02-UI-SPEC "Primitives", "Loading States"): a raised block with a 1.6 s
// shimmer sweep that turns static under prefers-reduced-motion. Size comes from `className`.
import { cn } from "@/lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-skeleton=""
      className={cn("rounded-sm bg-raised shimmer-fill animate-shimmer", className)}
    />
  );
}
