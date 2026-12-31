"use client";
// Audit: the admins' check that every tach hour was logged and that the fuel
// and oil numbers look right (Dylan, 2026-12-31). The rules are lib/audit.ts;
// this page lays out what GET /api/audit found.
import { useCallback, useEffect, useState } from "react";
import { notifyAircraftChanged, useAircraft } from "@/components/AircraftProvider";
import { AuditBars, AuditStripChart } from "@/components/audit/AuditCharts";
import AuditCard from "@/components/audit/AuditCard";
import FindingModal from "@/components/audit/FindingModal";
import Card from "@/components/common/Card";
import Choice from "@/components/common/Choice";
import FlightEntryModal from "@/components/FlightEntryModal";
import { usePageLoading } from "@/components/LoadingProvider";
import { useMe } from "@/components/MeProvider";
import { SHIELD_ICON } from "@/components/Navbar";
import { usePullToRefresh } from "@/components/PullToRefresh";
import { fetchJsonObject } from "@/lib/api";
import {
  USUAL_GPH,
  type AuditFinding,
  type AuditGap,
  type AuditRange,
  type AuditReport,
  type AuditReports,
} from "@/lib/audit";
import { recall, remember } from "@/lib/pageCache";

const RANGES: { value: AuditRange; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "3 months" },
  { value: "all", label: "All" },
];

const cacheKey = (aircraftId: string | null) => `audit:${aircraftId}`;

export default function AuditPage() {
  const { me } = useMe();
  const { selected, loading: fleetLoading } = useAircraft();
  const allowed = me?.capabilities.includes("club:audit") ?? false;
  const aircraftId = allowed ? (selected?.id ?? null) : null;

  const [reports, setReports] = useState<AuditReports | null>(() => recall(cacheKey(aircraftId)));
  const [failed, setFailed] = useState(false);
  const [range, setRange] = useState<AuditRange>("all");
  // By id, so the window follows its finding through a refetch.
  const [openId, setOpenId] = useState<string | null>(null);
  const [filling, setFilling] = useState<AuditGap | null>(null);

  const load = useCallback(async () => {
    if (!aircraftId) return;
    const fresh = await fetchJsonObject<AuditReports>(`/api/audit?aircraftId=${aircraftId}`);
    setFailed(fresh === null);
    if (fresh) setReports(remember(cacheKey(aircraftId), fresh));
  }, [aircraftId]);

  useEffect(() => {
    load();
  }, [load]);
  usePullToRefresh(load);
  usePageLoading(
    me === null || fleetLoading || (aircraftId !== null && reports === null && !failed)
  );

  if (!me || fleetLoading) return null;
  // The server refuses regardless; this is for whoever types the address.
  if (!allowed) return <Shell>The audit is for club admins.</Shell>;
  if (!selected) return <Shell>Add an airplane in Club settings first.</Shell>;
  if (!reports) return failed ? <Shell>Couldn&rsquo;t load the audit. Pull down to retry.</Shell> : null;

  const report = reports[range];
  const open = findingById(report, openId);
  const openFinding = (finding: AuditFinding) => setOpenId(finding.id);

  return (
    <div className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Title />
        <div className="sm:w-72 [&_legend]:sr-only">
          <Choice
            label="Period"
            variant="segmented"
            options={RANGES}
            value={range}
            onChange={setRange}
          />
        </div>
      </header>

      <AuditCard title="Tach" card={report.tach} onOpen={openFinding}>
        {report.tach.strip && (
          <AuditStripChart strip={report.tach.strip} onOpen={(id) => setOpenId(id)} />
        )}
      </AuditCard>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AuditCard title="Fuel" card={report.fuel} onOpen={openFinding}>
          <AuditBars name="Fuel" unit="gal per tach hour" bars={report.fuel.bars} usual={USUAL_GPH} />
        </AuditCard>
        <AuditCard title="Oil" card={report.oil} onOpen={openFinding}>
          <AuditBars
            name="Oil"
            unit="tach hours per quart"
            bars={report.oil.bars}
            caption="Tach hours flown for each quart added"
          />
        </AuditCard>
      </div>

      <FindingModal
        finding={open}
        aircraftId={selected.id}
        onClose={() => setOpenId(null)}
        onMarked={async () => {
          await load();
          setOpenId(null);
        }}
        onAddFlight={(gap) => {
          setOpenId(null);
          setFilling(gap);
        }}
      />
      {filling && (
        <FlightEntryModal
          open
          aircraft={selected}
          missed={filling}
          onClose={() => setFilling(null)}
          onSaved={() => {
            setFilling(null);
            load();
            notifyAircraftChanged();
          }}
        />
      )}
    </div>
  );
}

function findingById(report: AuditReport, id: string | null): AuditFinding | null {
  if (id === null) return null;
  const all = [report.tach, report.fuel, report.oil].flatMap((c) => [...c.findings, ...c.okd]);
  return all.find((f) => f.id === id) ?? null;
}

function Title() {
  return (
    <div className="flex items-center gap-3">
      <h1 className="text-xl font-bold">Audit</h1>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-yellow-400 px-2.5 py-1 text-sm font-medium text-yellow-950">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="h-4 w-4"
        >
          <path d={SHIELD_ICON} />
        </svg>
        Admins only
      </span>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <Title />
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-300">{children}</p>
      </Card>
    </div>
  );
}
