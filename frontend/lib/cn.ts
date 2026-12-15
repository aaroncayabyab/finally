// frontend/lib/cn.ts
// Class-name helper for the hand-built primitives (02-UI-SPEC "Design System"): clsx joins the
// inputs, tailwind-merge lets a caller's class override a conflicting variant class.
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export type { ClassValue };

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
