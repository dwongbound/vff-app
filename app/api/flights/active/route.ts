// GET /api/flights/active — "have I got an airplane out?", for the app-wide
// banner that takes a member back to the flight they haven't finished.
//
// `{ flight: ApiActiveFlight | null }`: the caller's newest open (unfiled)
// flight on ANY airplane, however old (Dylan, 2026-12-02: any flight that's
// not closed gets a banner). How old matters to WHERE the banner points, not
// whether it shows: the post-flight form only joins a session inside
// `SESSION_WINDOW_HOURS` (`findOpenSession`), so an older one is closed out
// from the log instead — `isResumable` in lib/flightSession.ts.
//
// Its own route rather than `GET /api/flights?open=1` because the banner runs
// on every page: it wants one small row and its cards, not a log summary.
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { ApiActiveFlight } from "@/lib/types";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const row = await prisma.flight.findFirst({
    where: { userId: user.id, filedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      aircraft: { select: { id: true, tailNumber: true } },
      checkouts: { where: { completedAt: { not: null } }, select: { kind: true } },
    },
  });

  const flight: ApiActiveFlight | null = row
    ? {
        id: row.id,
        aircraft: row.aircraft,
        openedAt: row.createdAt.toISOString(),
        cards: [...new Set(row.checkouts.map((c) => c.kind))],
      }
    : null;
  return NextResponse.json({ flight });
}
