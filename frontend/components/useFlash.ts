"use client";

import { useEffect, useState } from "react";

export type Flash = { dir: "up" | "down"; n: number } | null;

const FLASH_MS = 550;

/**
 * Returns a flash direction whenever `price` differs from the previous value
 * received, and clears it after ~500 ms. Re-renders with the same price never flash.
 */
export function useFlash(price: number | null | undefined): Flash {
  const [prev, setPrev] = useState(price);
  const [flash, setFlash] = useState<Flash>(null);

  if (price !== prev) {
    setPrev(price);
    if (prev != null && price != null) {
      setFlash({ dir: price > prev ? "up" : "down", n: (flash?.n ?? 0) + 1 });
    }
  }

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(id);
  }, [flash]);

  return flash;
}
