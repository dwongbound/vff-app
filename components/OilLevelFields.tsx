"use client";
// The dipstick reading: a level in quarts and a Cold / Hot switch under it.
// Shared by Quick Log and the flight log's edit form; the preflight card draws
// the same pair as fields on its own oil item. See lib/oilLevel.ts.
import Input from "@/components/common/Input";
import Toggle from "@/components/common/Toggle";
import { OIL_MINIMUM_QTS } from "@/lib/oilLevel";

export default function OilLevelFields({
  level,
  hot,
  onLevel,
  onHot,
}: {
  /** As the box holds it; "" = not read. */
  level: string;
  hot: boolean;
  onLevel: (next: string) => void;
  onHot: (next: boolean) => void;
}) {
  const low = level !== "" && Number(level) < OIL_MINIMUM_QTS;
  return (
    <div className="space-y-2">
      <Input
        label="Oil reading (quarts)"
        type="number"
        step="0.25"
        min="0"
        value={level}
        onChange={(e) => onLevel(e.target.value)}
        hint={
          low ? (
            <span className="text-amber-700 dark:text-amber-400">
              Below the {OIL_MINIMUM_QTS}-quart minimum
            </span>
          ) : (
            "Optional. Off the dipstick, like 5.5"
          )
        }
      />
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm">Engine</span>
        <Toggle checked={hot} onChange={onHot} offLabel="Cold" onLabel="Hot" label="Engine hot" />
      </div>
    </div>
  );
}
