// frontend/hooks/useThrottledValue.ts
// Contract-typed skeleton for the TDD RED step: it freezes the first value. Replaced in GREEN.
"use client";

import { useState } from "react";

export function useThrottledValue<T>(value: T, ms: number): T {
  void ms;
  const [first] = useState(value);
  return first;
}
