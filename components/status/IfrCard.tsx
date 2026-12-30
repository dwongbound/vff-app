"use client";
// Plane Status › Overview's IFR card: is the VOR check in date, is the GPS
// database, and the button that renews each. Never a grounding: an airplane
// with both run out still flies VFR, so the worst it gets is amber.
import { useState, type ReactNode } from "react";
import { notifyAircraftChanged } from "@/components/AircraftProvider";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import IfrGauge from "@/components/status/IfrGauge";
import NavDatabaseModal from "@/components/status/NavDatabaseModal";
import VorCheckModal from "@/components/status/VorCheckModal";
import VorLogDrawer from "@/components/status/VorLogDrawer";
import { clubDateKey } from "@/lib/dates";
import { VOR_KINDS, databaseStatus, shortDay, vorStatus, type IfrStatus } from "@/lib/ifr";
import type { ApiAircraft, ApiVorCheck } from "@/lib/types";

const RECENT = 3;

export default function IfrCard({
  aircraft,
  checks,
  onLogged,
}: {
  aircraft: ApiAircraft;
  /** Newest first. */
  checks: ApiVorCheck[];
  /** A check was signed or taken off: read the log again. */
  onLogged: () => void;
}) {
  const [open, setOpen] = useState<"check" | "database" | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const today = clubDateKey(new Date());
  const vor = vorStatus(checks, today);
  const database = databaseStatus(aircraft.navDatabaseFrom, today);
  const current = vor.current && database.current;

  return (
    <Card padded={false} data-testid="ifr-card" className="overflow-hidden">
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">IFR</h2>
          <Badge tone={current ? "green" : "amber"}>{current ? "Current" : "Not current"}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-5 lg:grid-cols-3 lg:gap-8">
          <Half label="VOR check" status={vor}>
            <Button variant="secondary" className="min-h-11 w-full" onClick={() => setOpen("check")}>
              Log check
            </Button>
          </Half>
          <Half label="Database" status={database}>
            <Button variant="secondary" className="min-h-11 w-full" onClick={() => setOpen("database")}>
              Update
            </Button>
          </Half>
          {/* Only where there's a third column to spare. */}
          <div className="hidden lg:block">
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Recent checks</p>
            <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">
              {checks.slice(0, RECENT).map((c) => (
                <li key={c.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    {shortDay(c.checkedOn, today)} · {VOR_KINDS[c.kind].label}
                  </span>
                  <span className="font-semibold">{c.errorDeg}°</span>
                </li>
              ))}
              {checks.length === 0 && (
                <li className="py-2 text-sm text-gray-500 dark:text-gray-400">None yet.</li>
              )}
            </ul>
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setLogOpen(true)}
        className="flex min-h-11 w-full items-center justify-between border-t border-gray-200 px-4 text-sm font-medium transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-700/50"
      >
        VOR log
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
          className="h-4 w-4 text-gray-500 dark:text-gray-400"
        >
          <path d="M6 3l5 5-5 5" />
        </svg>
      </button>

      {/* First, so the check form opens on top of it. */}
      <VorLogDrawer
        open={logOpen}
        checks={checks}
        status={vor}
        today={today}
        covered={open !== null}
        onClose={() => setLogOpen(false)}
        onAdd={() => setOpen("check")}
        onChanged={onLogged}
      />
      <VorCheckModal
        open={open === "check"}
        aircraftId={aircraft.id}
        lastKind={checks[0]?.kind}
        onClose={() => setOpen(null)}
        onLogged={onLogged}
      />
      <NavDatabaseModal
        open={open === "database"}
        aircraft={aircraft}
        onClose={() => setOpen(null)}
        onSaved={notifyAircraftChanged}
      />
    </Card>
  );
}

function Half({
  label,
  status,
  children,
}: {
  label: string;
  status: IfrStatus;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-3">
      <div className="space-y-2">
        <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</h3>
        <IfrGauge label={label} status={status} />
      </div>
      {children}
    </div>
  );
}
