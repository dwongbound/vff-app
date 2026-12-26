"use client";
// The dipstick reading: a level in quarts and Cold / Hot beside it.
// Shared by Quick Log and the flight log's edit form; the preflight card draws
// the same pair as fields on its own oil item. See lib/oilLevel.ts.
import Choice from "@/components/common/Choice";
import Input from "@/components/common/Input";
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
    <div className="grid grid-cols-2 gap-3">
      <Input
        label="Oil reading"
        type="number"
        step="0.25"
        min="0"
        placeholder="Quarts, like 5.5"
        value={level}
        onChange={(e) => onLevel(e.target.value)}
        hint={
          low ? (
            <span className="text-amber-700 dark:text-amber-400">
              Below the {OIL_MINIMUM_QTS}-quart minimum
            </span>
          ) : (
            "Off the dipstick. Optional."
          )
        }
      />
      <Choice
        label="Engine"
        variant="segmented"
        options={[
          { value: "cold", label: "Cold" },
          { value: "hot", label: "Hot" },
        ]}
        value={hot ? "hot" : "cold"}
        onChange={(v) => onHot(v === "hot")}
      />
    </div>
  );
}
