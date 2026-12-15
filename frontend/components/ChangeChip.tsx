// frontend/components/ChangeChip.tsx
// Signed change against a reference price (02-UI-SPEC "Primitives"): "▲ +1.32%", optionally
// with the dollar change first ("▲ +$2.50 +1.32%"). Daily change % is
// round2((price - reference) / reference x 100) (PLAN.md §6). Color always comes with a sign
// and a glyph, never alone; a zero change is muted with neither.
import { DASH, formatSignedMoney, formatSignedPct, signOf, withGlyph, type Sign } from "@/lib/format";
import { cn } from "@/lib/cn";
import { round2 } from "@/lib/portfolio/derive";

export type ChangeChipProps = {
  price: number | null | undefined;
  reference: number | null | undefined;
  showDollar?: boolean;
  /** Shown when there is no price or no usable reference ("—" by default). */
  nullLabel?: string;
  testId?: string;
  className?: string;
};

const INK: Record<Sign, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink-muted",
};

const usable = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

export function ChangeChip({
  price,
  reference,
  showDollar = false,
  nullLabel = DASH,
  testId,
  className,
}: ChangeChipProps) {
  const base = "text-xs leading-4 tabular-nums whitespace-nowrap";
  if (!usable(price) || !usable(reference) || reference === 0) {
    return (
      <span data-testid={testId} className={cn(base, INK.flat, className)}>
        {nullLabel}
      </span>
    );
  }
  const pct = round2(((price - reference) / reference) * 100);
  const sign = signOf(pct);
  const pctText = formatSignedPct(pct);
  const text = showDollar ? `${formatSignedMoney(round2(price - reference))} ${pctText}` : pctText;
  return (
    <span data-testid={testId} data-sign={sign} className={cn(base, INK[sign], className)}>
      {withGlyph(text, sign)}
    </span>
  );
}
