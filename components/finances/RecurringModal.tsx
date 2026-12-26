"use client";
// Recurring charges and the hourly rate — the Finance Officer's standing rules.
import { useCallback, useEffect, useState } from "react";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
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

  async function addRule() {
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
    <Modal open onClose={onClose} title="Recurring charges & rate" size="lg">
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Hourly rate</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Charged per tach hour on every filed flight. Changing it prices
            future flights — statements already issued keep the rate they were
            billed at.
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
          {/* Field on its own line, action beneath it. Sitting a Button next
              to an Input in an items-end flex looks aligned until one of them
              grows a hint or an error, at which point the labels stagger. */}
          <MoneyInput
            label={
              tailNumber ? `Dollars per tach hour — ${tailNumber}` : "Dollars per tach hour"
            }
            value={rate}
            onChange={setRate}
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              onClick={saveRate}
              disabled={busy || !aircraftId || rate === ""}
            >
              Save
            </Button>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Monthly charges &amp; paybacks</h3>
          {rules === null ? (
            <LoadingDots size="sm" />
          ) : rules.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              None yet — add one below. A charge bills every member each month;
              a payback credits one member each month.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                    <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                      Charge
                    </th>
                    <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                      Billed to
                    </th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                      Amount
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {rules.map((rule) => (
                    <tr key={rule.id} className={rule.active ? "" : "opacity-60"}>
                      <td className="py-2 pr-3">
                        {rule.label}
                        {/* A payback is chipped rather than left to be read off
                            a minus sign in the amount column. Which direction
                            the money goes is the most important thing about
                            the row, and a leading "−" is one glyph. */}
                        {rule.club ? (
                          <span className="ml-2 align-middle">
                            <Badge tone="amber">Club pays</Badge>
                          </span>
                        ) : (
                          isPayback(rule) && (
                            <span className="ml-2 align-middle">
                              <Badge tone="green">Payback</Badge>
                            </span>
                          )
                        )}
                        {!rule.active && (
                          <span className="ml-2 text-xs uppercase tracking-wide text-gray-400">
                            stopped
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-gray-500 dark:text-gray-400">
                        {recurringAppliesTo(rule)}
                      </td>
                      <td
                        className={`tabular whitespace-nowrap py-2 pr-3 text-right font-medium ${
                          isPayback(rule) && !rule.club ? "text-green-700 dark:text-green-400" : ""
                        }`}
                      >
                        {recurringAmount(rule)}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          onClick={() => toggleRule(rule)}
                          disabled={busy}
                          className="text-xs font-medium text-gray-500 hover:underline disabled:opacity-50 dark:text-gray-400"
                        >
                          {rule.active ? "Stop" : "Restart"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Both fields the same shape, on a grid, with the action on its own
              row — the old side-by-side row staggered because only one of them
              carried a hint. */}
          <div className="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-700">
            {/* Direction first, because it changes what every other field in
                this form means — and because getting it wrong bills somebody
                instead of paying them. Two buttons rather than a checkbox
                labelled "payback": a checkbox has an unlabelled state, and the
                unlabelled state here is "money leaves the club". */}
            <div className="flex flex-wrap gap-2">
              {[
                { payback: false, club: false, label: "Charge members" },
                { payback: true, club: false, label: "Pay a member" },
                { payback: false, club: true, label: "Club pays" },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  onClick={() => {
                    setPayback(option.payback);
                    setClubCost(option.club);
                  }}
                  aria-pressed={payback === option.payback && clubCost === option.club}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    payback === option.payback && clubCost === option.club
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <p className="text-xs text-gray-500 dark:text-gray-400">
              {clubCost
                ? "A cost the club pays out of its own account — the aircraft lease, the engine reserve. It bills nobody: on the last day of each month, one line goes on the club's books (per tach hour: that month's filed tach hours × the rate)."
                : payback
                ? "A monthly payback credits one member's statement, starting this month — the club paying somebody to run the website, mow the tiedown or keep the books. Stopping it later leaves the months it already paid alone."
                : "A monthly charge bills every member, starting this month — or one member, if you name them below."}
            </p>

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
                hint={
                  payback || clubCost
                    ? "Enter it as a positive amount — the direction is the toggle above."
                    : undefined
                }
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
              <Button
                size="sm"
                variant="secondary"
                onClick={addRule}
                disabled={
                  busy ||
                  !label.trim() ||
                  amount === "" ||
                  !startMonth ||
                  (payback && !clubCost && !ruleMemberId)
                }
              >
                {payback && !clubCost ? "Add payback" : "Add"}
              </Button>
            </div>
          </div>
        </section>

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
