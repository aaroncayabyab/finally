// frontend/components/Sparkline.tsx
// RED skeleton: contract only (implemented in the GREEN step).
"use client";

import { memo } from "react";

export const Sparkline = memo(function Sparkline({ ticker }: { ticker: string }) {
  return <svg data-testid={`sparkline-${ticker}`} />;
});
