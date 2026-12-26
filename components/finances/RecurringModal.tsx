"use client";
// Recurring charges and the hourly rate — the Finance Officer's standing rules.
import { useCallback, useEffect, useState } from "react";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Choice from "@/components/common/Choice";
import FoldRow from "@/components/common/FoldRow";
import Input from "@/components/common/Input";
import MoneyInput from "@/components/common/MoneyInput";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import Select from "@/components/common/Select";
import { notifyAircraftChanged } from "@/components/AircraftProvider";
import { fetchJsonArray, sendJson } from "@/lib/api";
import { currentPeriod, formatMoney, isPayback } from "@/lib/finance";
import type { ApiAircraft, ApiMember, ApiRecurringCharge } from "@/lib/types";

/** The rules table's "Billed to" cell, in words. */
function recurringAppliesTo(rule: ApiRecurringCharge): string {
  if (rule.club) {
    if (rule.aircraft) return `The club · ${rule.aircraft.tailNumber} tach hours`;
    return "The club";
  }
  if (rule.member) return rule.member.name;
  return "Every member";
}

/** What each direction does, under the chips. */
const DIRECTION_HINTS = {
  charge: "Bills every member each month, or just one.",
  payback: "The club owes one member this much each month.",
  club: "Comes out of the club's account on each month's last day. Bills nobody.",
};

/** The rules table's amount cell: which way, how much, and per what. */
function recurringAmount(rule: ApiRecurringCharge): string {
  const money = formatMoney(Math.abs(rule.amountCents));
  if (rule.club && rule.aircraft) return `${money}/tach hr`;
  if (rule.club) return `${money}/mo`;
  if (isPayback(rule)) return `${money}/mo to them`;
  return `${money}/mo`;
}

/**
 * The standing monthly charges, and the price of an hour.
 *
 * The rate is per AIRPLANE — a club with a 172 and a Cherokee charges
 * differently for each — so the officer picks the airplane first and the field
 * follows it. This is the only place the rate can be set: it's a price, so it
 * doesn't belong in club settings next to the tail number and the fuel capacity.
 */
export default function RecurringModal({
  fleet,
  initialAircraftId,
  onClose,
  onChanged,
}: {
  fleet: ApiAircraft[];
  initialAircraftId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [rules, setRules] = useState<ApiRecurringCharge[] | null>(null);
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  // Which DIRECTION the money goes. A charge bills the club's members; a
  // PAYBACK credits one of them — the $50 a month for running the website, or
  // keeping the books. Same rule underneath, and the sign of `amountCents` is
  // the only difference (see `recurringKind` in lib/finance.ts) — but it is
  // asked as a direction rather than a minus sign, because a minus sign in a
  // money box is the sort of thing that gets lost, and losing it here means
  // billing somebody instead of paying them.
  const [payback, setPayback] = useState(false);
  // The third direction: the CLUB pays — the aircraft lease, the engine
  // reserve. Bills nobody; booked on the club's books on each month's last day.
  const [clubCost, setClubCost] = useState(false);
  // A club cost is flat per month ("") or per tach hour on an airplane (its id).
  const [perTachOn, setPerTachOn] = useState("");
  // First month the rule applies to, as the <input type="month"> holds it.
  const [startMonth, setStartMonth] = useState(currentPeriod());
  // Who it applies to. Blank = every member, which is the dues case and the
  // only one the form used to allow — a rule for ONE person was reachable
  // through the API and nowhere in the UI. A payback has to name somebody.
  const [ruleMemberId, setRuleMemberId] = useState("");
  const [roster, setRoster] = useState<ApiMember[] | null>(null);
  const [aircraftId, setAircraftId] = useState(
    initialAircraftId ?? fleet[0]?.id ?? ""
  );
  const chosen = fleet.find((a) => a.id === aircraftId) ?? null;
  const tailNumber = chosen?.tailNumber ?? "";
  const [rate, setRate] = useState(
    chosen?.hourlyRateCents != null ? (chosen.hourlyRateCents / 100).toFixed(2) : ""
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Switching airplane loads that airplane's rate into the field. Keyed on the
  // id rather than the object so the provider's periodic refetch — which hands
  // back a new object every time — doesn't wipe what's being typed.
  useEffect(() => {
    const next = fleet.find((a) => a.id === aircraftId);
    setRate(
      next?.hourlyRateCents != null ? (next.hourlyRateCents / 100).toFixed(2) : ""
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aircraftId]);

  const loadRules = useCallback(async () => {
    setRules(await fetchJsonArray<ApiRecurringCharge>("/api/finances/recurring"));
  }, []);

  // The roster, for the "billed to" picker. Every member can read it, and the
  // only people who can open this modal already hold `finance:manage`.
  useEffect(() => {
    fetchJsonArray<ApiMember>("/api/members").then(setRoster);
  }, []);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  /** What stops the new rule being added, or null. */
  function ruleProblem(): string | null {
    if (!label.trim()) return "Give it a name.";
    if (amount === "") return "Enter an amount.";
    if (!startMonth) return "Pick the month it starts.";
    if (payback && !clubCost && !ruleMemberId) return "Pick who gets paid.";
    return null;
  }

  /** Which of the three directions is picked, as the chips hold it. */
  function direction(): "charge" | "payback" | "club" {
    if (clubCost) return "club";
    return payback ? "payback" : "charge";
  }

  async function addRule() {
    const problem = ruleProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    const result = await sendJson("/api/finances/recurring", "POST", {
      label,
      // Always POSITIVE dollars plus a direction — the server combines them.
      amountDollars: amount,
      payback: !clubCost && payback,
      club: clubCost,
      aircraftId: clubCost && perTachOn ? perTachOn : null,
      memberId: clubCost ? null : ruleMemberId || null,
      // Mid-month noon, so no timezone can tip it into the month beside it.
      startsOn: `${startMonth}-15T12:00:00`,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not add that recurring charge.");
      return;
    }
    setLabel("");
    setAmount("");
    setPayback(false);
    setClubCost(false);
    setPerTachOn("");
    setStartMonth(currentPeriod());
    setRuleMemberId("");
    await loadRules();
    onChanged();
  }

  async function toggleRule(rule: ApiRecurringCharge) {
    setBusy(true);
    await sendJson(`/api/finances/recurring/${rule.id}`, "PATCH", {
      active: !rule.active,
    });
    setBusy(false);
    await loadRules();
    onChanged();
  }

  async function saveRate() {
    if (!aircraftId) return;
    setError(null);
    setBusy(true);
    const cents = Math.round(Number(rate) * 100);
    const result = await sendJson(`/api/aircraft/${aircraftId}`, "PATCH", {
      hourlyRateCents: Number.isFinite(cents) ? cents : null,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not change the rate.");
      return;
    }
    // The fleet's rate is cached in the provider, and every page shows it.
    notifyAircraftChanged();
  }

  return (
    <Modal open onClose={onClose} title="Monthly charges and rate"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Hourly rate</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Prices flights filed from now on. Past statements don&rsquo;t change.
          </p>
          {fleet.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              No airplanes in the fleet yet.
            </p>
          ) : (
            <Select
              label="Airplane"
              value={aircraftId}
              onChange={(e) => setAircraftId(e.target.value)}
            >
              {fleet.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.tailNumber}
                  {a.model ? ` — ${a.model}` : ""}
                  {a.hourlyRateCents != null
                    ? ` · ${formatMoney(a.hourlyRateCents)}/hr`
                    : " · no rate set"}
                </option>
              ))}
            </Select>
          )}
          <MoneyInput
            label={
              tailNumber ? `Dollars per tach hour — ${tailNumber}` : "Dollars per tach hour"
            }
            value={rate}
            onChange={setRate}
          />
          <div className="flex justify-end">
            <Button
              variant="secondary"
              onClick={saveRate}
              disabled={busy || !aircraftId || rate === ""}
            >
              Save
            </Button>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Every month</h3>
          {rules === null ? (
            <LoadingDots size="sm" />
          ) : rules.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              None yet.
            </p>
          ) : (
            // A list, not a table: four columns ran off a phone's edge and took
            // the Stop button with them.
            <ul className="divide-y divide-gray-200 border-t border-gray-200 text-sm dark:divide-gray-700 dark:border-gray-700">
              {rules.map((rule) => (
                <li key={rule.id} className="flex min-h-14 items-center gap-3 py-2">
                  <div className={`min-w-0 flex-1 ${rule.active ? "" : "opacity-60"}`}>
                    <p>
                      {rule.label}
                      {/* Chipped rather than left to be read off a minus sign:
                          which way the money goes is the row's main fact. */}
                      {rule.club && (
                        <span className="ml-2 align-middle">
                          <Badge tone="amber">Club pays</Badge>
                        </span>
                      )}
                      {!rule.club && isPayback(rule) && (
                        <span className="ml-2 align-middle">
                          <Badge tone="green">Payback</Badge>
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {recurringAppliesTo(rule)}
                      {!rule.active && " · stopped"}
                    </p>
                  </div>
                  <span
                    className={`tabular whitespace-nowrap font-medium ${
                      isPayback(rule) && !rule.club ? "text-green-700 dark:text-green-400" : ""
                    } ${rule.active ? "" : "opacity-60"}`}
                  >
                    {recurringAmount(rule)}
                  </span>
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    onClick={() => toggleRule(rule)}
                    disabled={busy}
                  >
                    {rule.active ? "Stop" : "Restart"}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <FoldRow title="New monthly charge" summary="Add">
            {/* Direction first, because it changes what every other field here
                means, and getting it wrong bills somebody instead of paying
                them. Named choices, never a minus sign. */}
            <Choice
              label="Which way"
              options={[
                { value: "charge", label: "Charge members" },
                { value: "payback", label: "Pay a member" },
                { value: "club", label: "Club pays" },
              ]}
              value={direction()}
              onChange={(v) => {
                setPayback(v === "payback");
                setClubCost(v === "club");
              }}
              hint={DIRECTION_HINTS[direction()]}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Name"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={
                  clubCost ? "Aircraft lease" : payback ? "Website upkeep" : "Monthly membership"
                }
              />
              <MoneyInput
                label={
                  clubCost && perTachOn
                    ? "Paid per tach hour"
                    : payback || clubCost
                      ? "Paid per month"
                      : "Amount per month"
                }
                value={amount}
                onChange={setAmount}
                placeholder={clubCost ? "1400.00" : payback ? "50.00" : "250.00"}
              />
            </div>

            {/* "Every member" is not offered for a payback: it would credit the
                whole club every month, which is far likelier to be a forgotten
                name than a rebate the club voted for. The server refuses it
                too — this select just never lets you get there. */}
            {clubCost ? (
              <Select
                label="Charged"
                value={perTachOn}
                onChange={(e) => setPerTachOn(e.target.value)}
              >
                <option value="">Per month</option>
                {fleet.map((a) => (
                  <option key={a.id} value={a.id}>
                    Per tach hour — {a.tailNumber}
                  </option>
                ))}
              </Select>
            ) : (
            <Select
              label={payback ? "Paid to" : "Billed to"}
              value={ruleMemberId}
              onChange={(e) => setRuleMemberId(e.target.value)}
            >
              {payback ? (
                <option value="">Choose a member…</option>
              ) : (
                <option value="">Every member</option>
              )}
              {(roster ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
            )}

            {/* The first month it applies to. Earlier months are booked on the
                next load, which is how a lease that began before the app is
                caught up. */}
            <Input
              label="Starts"
              type="month"
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
            />

            <div className="flex justify-end">
              <Button onClick={addRule} disabled={busy}>
                Add
              </Button>
            </div>
          </FoldRow>
        </section>

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {error}
          </p>
        )}

      </div>
    </Modal>
  );
}
