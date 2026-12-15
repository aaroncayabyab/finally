// frontend/components/ChangeChip.tsx
// RED skeleton: contract only (implemented in the GREEN step).
export type ChangeChipProps = {
  price: number | null | undefined;
  reference: number | null | undefined;
  showDollar?: boolean;
  nullLabel?: string;
  testId?: string;
  className?: string;
};

export function ChangeChip({ testId, className }: ChangeChipProps) {
  return <span data-testid={testId} className={className} />;
}
