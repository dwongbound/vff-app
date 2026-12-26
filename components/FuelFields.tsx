"use client";
// The three fuel boxes — gallons, price per gallon, total — wherever fuel is
// entered: the post-flight form, Quick Log, Add Fuel, the add-a-flight modal
// and the log's correction modal.
//
// One component rather than three `Input`s per page, because the arithmetic
// between them (lib/fuel.ts) is the whole feature and five copies of it is
// five chances to disagree about what a member typed. Type any two and the
// third fills itself in, tinted, with a line saying which one was worked out.
//
// They sit on ONE row at every width, because that's the sum they are: gallons
// times price is the total. What to do with them is said once, under the row.
import Input from "@/components/common/Input";
import { derivedField, type FuelEntry, type FuelField } from "@/lib/fuel";

const LABELS: Record<FuelField, string> = {
  gallons: "Gallons",
  price: "Per gallon",
  total: "Fuel total",
};

const FIELDS: FuelField[] = ["gallons", "price", "total"];

export default function FuelFields({
  entry,
  onChange,
}: {
  entry: FuelEntry;
  onChange: (field: FuelField, value: string) => void;
}) {
  const derived = derivedField(entry);

  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {FIELDS.map((field) => (
          <Input
            key={field}
            label={LABELS[field]}
            type="number"
            step={field === "gallons" ? "0.1" : "0.01"}
            min="0"
            prefix={field === "gallons" ? undefined : "$"}
            value={entry[field]}
            onChange={(e) => onChange(field, e.target.value)}
            className={derived === field ? "border-dashed" : ""}
          />
        ))}
      </div>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        {derived
          ? `${LABELS[derived]} worked out for you.`
          : "Type any two and the third fills in."}
      </p>
    </div>
  );
}
