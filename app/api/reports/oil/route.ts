// GET /api/reports/oil?aircraftId=…&months=N — quarts of oil put into one
// airplane, month by month: filed flights' post-flight oil plus fill-ups from
// Add Fuel. Shaped by lib/oilReport.ts. Open to any signed-in member, like the
// flight log it sits on. `months` defaults to 24, at most 120, counting this
// month.
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { currentPeriod, periodStart, shiftPeriod } from "@/lib/finance";
import { oilReport, type OilEntry } from "@/lib/oilReport";

const DEFAULT_MONTHS = 24;
const MAX_MONTHS = 120;

/** `?months=` as a whole number in range, or the default for anything else. */
function monthsFrom(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_MONTHS;
  return Math.min(parsed, MAX_MONTHS);
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const params = new URL(req.url).searchParams;
  const aircraftId = params.get("aircraftId");
  if (!aircraftId) return NextResponse.json({ error: "Pick an airplane." }, { status: 400 });
  const months = monthsFrom(params.get("months"));
  const since = periodStart(shiftPeriod(currentPeriod(), -(months - 1)));

  const [flights, fills] = await Promise.all([
    prisma.flight.findMany({
      where: { aircraftId, filedAt: { not: null }, flownOn: { gte: since }, oilAddedQts: { gt: 0 } },
      select: { flownOn: true, oilAddedQts: true, pilot: { select: { name: true } } },
    }),
    prisma.servicing.findMany({
      where: { aircraftId, servicedAt: { gte: since }, oilAddedQts: { gt: 0 } },
      select: { servicedAt: true, oilAddedQts: true, user: { select: { name: true } } },
    }),
  ]);

  const entries: OilEntry[] = [
    ...flights.map((f) => ({
      on: f.flownOn,
      who: f.pilot.name,
      quarts: f.oilAddedQts ?? 0,
      source: "flight" as const,
    })),
    ...fills.map((s) => ({
      on: s.servicedAt,
      who: s.user.name,
      quarts: s.oilAddedQts ?? 0,
      source: "servicing" as const,
    })),
  ];
  return NextResponse.json({ months: oilReport(entries, months) });
}
