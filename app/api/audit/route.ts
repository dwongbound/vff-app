// The admins' audit of one airplane (rules in lib/audit.ts). Admins only.
//
// GET    /api/audit?aircraftId=  — every range's tach, fuel and oil findings.
// POST   /api/audit { aircraftId, keys } — mark a finding OK.
// DELETE /api/audit { aircraftId, keys } — take that back.
import { NextResponse } from "next/server";
import { auditKeysFromBody, auditReports, type AuditDipstick } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { can } from "@/lib/positions";
import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type Refusal = { refused: NextResponse };

const refuse = (error: string, status: number): Refusal => ({
  refused: NextResponse.json({ error }, { status }),
});

async function requireAdmin(): Promise<{ id: string } | Refusal> {
  const user = await getSessionUser();
  if (!user) return refuse("Not signed in.", 401);
  if (!can(user, "club:audit")) return refuse("Admins only.", 403);
  return user;
}

/** Any fuel credit an officer deleted or voided; see `creditGone`. */
const CREDIT_GONE = {
  where: { kind: "FUEL_CREDIT", OR: [{ voided: true }, { deletedAt: { not: null } }] },
  select: { id: true },
} satisfies Prisma.Flight$chargesArgs;

const NAME = { select: { name: true } } as const;

/** The newest dipstick reading, off a signed-off preflight or a filed flight. */
async function newestDipstick(aircraftId: string): Promise<AuditDipstick | null> {
  const [walk, flight] = await Promise.all([
    prisma.checkout.findFirst({
      where: { aircraftId, completedAt: { not: null }, oilQuarts: { not: null } },
      select: { completedAt: true, oilQuarts: true, oilHot: true, user: NAME },
      orderBy: { completedAt: "desc" },
    }),
    prisma.flight.findFirst({
      where: { aircraftId, filedAt: { not: null }, oilQuarts: { not: null } },
      select: { id: true, flownOn: true, endedAt: true, oilQuarts: true, oilHot: true, pilot: NAME },
      orderBy: [{ flownOn: "desc" }, { filedAt: "desc" }],
    }),
  ]);
  const readings: AuditDipstick[] = [];
  if (walk) {
    readings.push({
      who: walk.user.name,
      on: walk.completedAt!,
      quarts: walk.oilQuarts!,
      hot: walk.oilHot,
      flightId: null,
    });
  }
  if (flight) {
    readings.push({
      who: flight.pilot.name,
      on: flight.endedAt ?? flight.flownOn,
      quarts: flight.oilQuarts!,
      hot: flight.oilHot,
      flightId: flight.id,
    });
  }
  return readings.sort((a, b) => b.on.getTime() - a.on.getTime())[0] ?? null;
}

export async function GET(req: Request) {
  const admin = await requireAdmin();
  if ("refused" in admin) return admin.refused;
  const aircraftId = new URL(req.url).searchParams.get("aircraftId");
  if (!aircraftId) return refuse("Pick an airplane.", 400).refused;

  const now = new Date();
  const [flights, fills, bookings, dipstick, oks] = await Promise.all([
    prisma.flight.findMany({
      where: { aircraftId, filedAt: { not: null } },
      select: {
        id: true,
        userId: true,
        pilot: NAME,
        flownOn: true,
        tachStart: true,
        tachEnd: true,
        hobbsStart: true,
        hobbsEnd: true,
        fuelAddedGal: true,
        fuelCostCents: true,
        oilAddedQts: true,
        charges: CREDIT_GONE,
      },
    }),
    prisma.servicing.findMany({
      where: { aircraftId },
      select: {
        id: true,
        userId: true,
        user: NAME,
        servicedAt: true,
        fuelAddedGal: true,
        fuelCostCents: true,
        oilAddedQts: true,
        charges: CREDIT_GONE,
      },
    }),
    prisma.reservation.findMany({
      where: { aircraftId, status: "CONFIRMED", endsAt: { lte: now } },
      select: {
        userId: true,
        user: NAME,
        title: true,
        purpose: true,
        startsAt: true,
        endsAt: true,
        allDay: true,
        flight: { select: { id: true } },
      },
    }),
    newestDipstick(aircraftId),
    prisma.auditOk.findMany({
      where: { aircraftId },
      select: { key: true, createdAt: true, user: NAME },
    }),
  ]);

  return NextResponse.json(
    auditReports({
      flights: flights.map(({ pilot, flownOn, fuelAddedGal, fuelCostCents, oilAddedQts, charges, ...f }) => ({
        ...f,
        who: pilot.name,
        on: flownOn,
        fuelGal: fuelAddedGal,
        fuelCents: fuelCostCents,
        oilAdded: oilAddedQts,
        creditGone: charges.length > 0,
      })),
      fills: fills.map((s) => ({
        id: s.id,
        userId: s.userId,
        who: s.user.name,
        on: s.servicedAt,
        fuelGal: s.fuelAddedGal,
        fuelCents: s.fuelCostCents,
        oilAdded: s.oilAddedQts,
        creditGone: s.charges.length > 0,
      })),
      bookings: bookings.map(({ user, flight, ...b }) => ({
        ...b,
        who: user?.name ?? null,
        flown: flight !== null,
      })),
      dipstick,
      oks: oks.map((o) => ({ key: o.key, who: o.user.name, on: o.createdAt })),
      now,
    })
  );
}

/** The admin, the airplane and the keys a write names, or why not. */
async function readMark(req: Request) {
  const admin = await requireAdmin();
  if ("refused" in admin) return admin;
  const body = await req.json().catch(() => null);
  const keys = auditKeysFromBody(body);
  if (!keys) return refuse("Nothing to mark.", 400);
  const aircraft = await prisma.aircraft.findUnique({
    where: { id: String(body.aircraftId ?? "") },
    select: { id: true },
  });
  if (!aircraft) return refuse("Unknown aircraft.", 400);
  return { userId: admin.id, aircraftId: aircraft.id, keys };
}

export async function POST(req: Request) {
  const mark = await readMark(req);
  if ("refused" in mark) return mark.refused;
  const { userId, aircraftId, keys } = mark;
  await prisma.auditOk.createMany({
    data: keys.map((key) => ({ key, aircraftId, userId })),
    skipDuplicates: true,
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const mark = await readMark(req);
  if ("refused" in mark) return mark.refused;
  const { aircraftId, keys } = mark;
  await prisma.auditOk.deleteMany({ where: { aircraftId, key: { in: keys } } });
  return NextResponse.json({ ok: true });
}
