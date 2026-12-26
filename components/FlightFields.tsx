"use client";
// The groups of boxes every flight form shares: Add a flight, the log's
// correction window, and Post-flight. They used to be three hand-laid copies
// of the same twenty inputs, each with its own idea of what a card toggle or
// an instructor tick looks like.
//
// The rule that shapes them: ask for a thing once. "Landed at" already says how
// many landings there were and where the flight ended, so there are no separate
// Landings / From / To boxes; an entry from before airports were recorded is
// the one case that still gets them (`TypedLandingFields`).
import Choice from "@/components/common/Choice";
import FoldRow from "@/components/common/FoldRow";
import Input from "@/components/common/Input";
import Select from "@/components/common/Select";
import Stepper from "@/components/common/Stepper";
import SwitchRow from "@/components/common/SwitchRow";
import FuelFields from "@/components/FuelFields";
import type { ReactNode } from "react";
import type { useInstructors } from "@/components/useInstructors";
import type { FuelEntry, FuelField } from "@/lib/fuel";
import { fuelAndOilSummary } from "@/lib/fuel";

export interface MeterStrings {
  tachStart: string;
  tachEnd: string;
  hobbsStart: string;
  hobbsEnd: string;
}

/** Start and end side by side, tach over Hobbs. */
export function MeterFields({
  meters,
  onChange,
  tachStartHint,
  hobbsStartHint,
  tachStartError,
  tachEndError,
  required = false,
}: {
  meters: MeterStrings;
  onChange: (patch: Partial<MeterStrings>) => void;
  tachStartHint?: string;
  hobbsStartHint?: string;
  tachStartError?: string | null;
  tachEndError?: string | null;
  required?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Input
        label="Tach start"
        required={required}
        type="number"
        step="0.01"
        value={meters.tachStart}
        onChange={(e) => onChange({ tachStart: e.target.value })}
        hint={tachStartHint}
        error={tachStartError}
      />
      <Input
        label="Tach end"
        required={required}
        type="number"
        step="0.01"
        value={meters.tachEnd}
        onChange={(e) => onChange({ tachEnd: e.target.value })}
        error={tachEndError}
      />
      <Input
        label="Hobbs start"
        type="number"
        step="0.1"
        placeholder="Optional"
        value={meters.hobbsStart}
        onChange={(e) => onChange({ hobbsStart: e.target.value })}
        hint={hobbsStartHint}
      />
      <Input
        label="Hobbs end"
        type="number"
        step="0.1"
        placeholder="Optional"
        value={meters.hobbsEnd}
        onChange={(e) => onChange({ hobbsEnd: e.target.value })}
      />
    </div>
  );
}

/** The count and the two ends, for an old entry with no airports on file. */
export function TypedLandingFields({
  landings,
  departure,
  arrival,
  onChange,
}: {
  landings: string;
  departure: string;
  arrival: string;
  onChange: (patch: { landings?: string; departure?: string; arrival?: string }) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <Input
        label="Landings"
        type="number"
        inputMode="numeric"
        min="0"
        step="1"
        value={landings}
        onChange={(e) => onChange({ landings: e.target.value })}
      />
      <Input
        label="From"
        value={departure}
        onChange={(e) => onChange({ departure: e.target.value })}
        className="uppercase"
      />
      <Input
        label="To"
        value={arrival}
        onChange={(e) => onChange({ arrival: e.target.value })}
        className="uppercase"
      />
    </div>
  );
}

export function NightLandings({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Stepper label="Night landings" hint="Full stop only" value={value} onChange={onChange} />
  );
}

export function LandingFeeField({
  value,
  onChange,
  usual = false,
}: {
  value: string;
  onChange: (value: string) => void;
  /** The box is still showing the club's own figure for these airports. */
  usual?: boolean;
}) {
  return (
    <Input
      label="Landing fee"
      type="number"
      step="0.01"
      min="0"
      prefix="$"
      placeholder="None"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      hint={usual ? "The usual fee. Change it if you paid something else." : undefined}
    />
  );
}

/**
 * Was a CFI on board, and who. The name is what puts the entry in their
 * Teaching list to sign, so it's asked for the moment the switch goes on.
 */
export function InstructorField({
  withInstructor,
  onWithInstructor,
  instructorId,
  onInstructorId,
  instructors,
  booked,
}: {
  withInstructor: boolean;
  onWithInstructor: (value: boolean) => void;
  instructorId: string;
  onInstructorId: (id: string) => void;
  instructors: ReturnType<typeof useInstructors>;
  /** The CFI the chosen booking already names; the server carries it across. */
  booked?: string | null;
}) {
  return (
    <div className="space-y-2">
      <SwitchRow checked={withInstructor} onChange={onWithInstructor} label="With an instructor" />
      {withInstructor && booked && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {booked}, from the booking. They sign it afterwards.
        </p>
      )}
      {withInstructor && !booked && (
        <div>
          <Select
            label="Instructor (optional)"
            value={instructorId}
            onChange={(e) => onInstructorId(e.target.value)}
          >
            <option value="">Not recorded</option>
            {(instructors ?? []).map((cfi) => (
              <option key={cfi.id} value={cfi.id}>
                {cfi.name}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            {instructors && instructors.length === 0
              ? "No CFIs yet. An admin adds the role from Members."
              : "They sign it afterwards."}
          </p>
        </div>
      )}
    </div>
  );
}

/** Whose card paid, which is the only thing that decides whether it's owed back. */
export function PaidWith({
  personal,
  onChange,
}: {
  personal: boolean;
  onChange: (personal: boolean) => void;
}) {
  return (
    <Choice
      label="Paid with"
      variant="segmented"
      options={[
        { value: "mine", label: "My card" },
        { value: "club", label: "Club card" },
      ]}
      value={personal ? "mine" : "club"}
      onChange={(v) => onChange(v === "mine")}
      hint={personal ? "The club owes you the total." : "Nobody is owed anything."}
    />
  );
}

/** What went back into the airplane, folded away until there's something to say. */
export function FuelAndOilFold({
  fuel,
  onFuel,
  paidPersonally,
  onPaidPersonally,
  oil,
  onOil,
  reading = null,
  children,
}: {
  fuel: FuelEntry;
  onFuel: (field: FuelField, value: string) => void;
  paidPersonally: boolean;
  onPaidPersonally: (value: boolean) => void;
  oil: string;
  onOil: (value: string) => void;
  /** The dipstick reading in words, for the forms that carry one. */
  reading?: string | null;
  /** Anything more that belongs in the group (the dipstick boxes). */
  children?: ReactNode;
}) {
  const wentIn = fuelAndOilSummary(fuel, oil);
  const summary = wentIn ?? (reading && `Read ${reading}`);
  return (
    <FoldRow title="Fuel and oil" summary={summary ?? "None"} defaultOpen={summary !== null}>
      <FuelFields entry={fuel} onChange={onFuel} />
      <PaidWith personal={paidPersonally} onChange={onPaidPersonally} />
      <OilField value={oil} onChange={onOil} />
      {children}
    </FoldRow>
  );
}

export function OilField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return <Stepper label="Oil added" unit="qt" step={0.5} value={value} onChange={onChange} />;
}
