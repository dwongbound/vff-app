"use client";
// Oil, as one row: what the dipstick read (with a tiny Cold / Hot inside the
// box) and, to its right, what was poured in. Shared by Quick Log and the
// flight log's edit form; the forms with no reading show "Oil added" alone.
// The preflight card draws the same reading box on its own oil item. See
// lib/oilLevel.ts.
//
// No "Engine" label and no notes under the boxes (Dylan, 2026-12-26: "it should
// just say oil reading with a super small toggle, then on the right of it oil
// added"). The one line that can appear is a reading below the minimum.
import Choice from "@/components/common/Choice";
import Input from "@/components/common/Input";
import { OIL_MINIMUM_QTS } from "@/lib/oilLevel";

export interface OilReading {
  /** As the box holds it; "" = not read. */
  level: string;
  hot: boolean;
  onLevel: (next: string) => void;
  onHot: (next: boolean) => void;
}

export default function OilFields({
  reading,
  added,
  onAdded,
}: {
  /** Left out by the forms that only ask what went in. */
  reading?: OilReading;
  added: string;
  onAdded: (next: string) => void;
}) {
  return (
    <div className={reading ? "grid grid-cols-2 gap-3" : ""}>
      {reading && <OilReadingField {...reading} />}
      <Input
        label="Oil added"
        type="number"
        step="0.25"
        min="0"
        placeholder="0"
        value={added}
        onChange={(e) => onAdded(e.target.value)}
        className="pr-10"
        suffix={
          <span
            aria-hidden="true"
            className="pointer-events-none pr-2 text-sm text-gray-500 dark:text-gray-400"
          >
            qt
          </span>
        }
      />
    </div>
  );
}

function OilReadingField({ level, hot, onLevel, onHot }: OilReading) {
  const low = level !== "" && Number(level) < OIL_MINIMUM_QTS;
  return (
    <Input
      label="Oil reading"
      type="number"
      step="0.25"
      min="0"
      placeholder="qt"
      value={level}
      onChange={(e) => onLevel(e.target.value)}
      className="pr-24"
      suffix={
        <Choice
          label="Engine"
          variant="mini"
          options={[
            { value: "cold", label: "Cold" },
            { value: "hot", label: "Hot" },
          ]}
          value={hot ? "hot" : "cold"}
          onChange={(v) => onHot(v === "hot")}
        />
      }
      hint={
        low ? (
          <span className="text-amber-700 dark:text-amber-400">
            Below the {OIL_MINIMUM_QTS}-quart minimum
          </span>
        ) : undefined
      }
    />
  );
}
