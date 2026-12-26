// The signed-in member's own profile: read it, and edit the parts they own.
// A 401 here is how AuthGate detects a "ghost" session (valid JWT, deleted
// user) and signs it out.
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions, getSessionUser } from "@/lib/auth";
import { capabilitiesFor, type Position } from "@/lib/positions";
import { prisma } from "@/lib/prisma";
import { parseInviteEmail } from "@/lib/calendarInvites";
import { googleConfigured } from "@/lib/googleCalendar";
import type { ApiMe } from "@/lib/types";

function toApi(u: {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  isAdmin: boolean;
  positions: string[];
  clubMember: boolean;
  certificate: string | null;
  totalTimeHours: number | null;
  medicalExpiresOn: Date | null;
  flightReviewOn: Date | null;
  tourSeenAt: Date | null;
  calendarInvites: boolean;
  calendarInviteEmail: string | null;
}): ApiMe {
  const positions = u.positions as Position[];
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    isAdmin: u.isAdmin,
    positions,
    clubMember: u.clubMember,
    // Resolved here so the client never re-derives permissions: admins hold
    // every capability, and that rule lives in exactly one place. Membership
    // goes in alongside the offices because it grants capabilities too — an
    // instructor-only account has no booking form and no statement.
    capabilities: [
      ...capabilitiesFor({
        isAdmin: u.isAdmin,
        positions,
        clubMember: u.clubMember,
      }),
    ],
    certificate: u.certificate,
    totalTimeHours: u.totalTimeHours,
    medicalExpiresOn: u.medicalExpiresOn?.toISOString() ?? null,
    flightReviewOn: u.flightReviewOn?.toISOString() ?? null,
    tourSeenAt: u.tourSeenAt?.toISOString() ?? null,
    calendarInvites: u.calendarInvites,
    calendarInviteEmail: u.calendarInviteEmail,
    googleConfigured: googleConfigured(),
  };
}

const SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  isAdmin: true,
  positions: true,
  clubMember: true,
  certificate: true,
  totalTimeHours: true,
  medicalExpiresOn: true,
  flightReviewOn: true,
  tourSeenAt: true,
  calendarInvites: true,
  calendarInviteEmail: true,
} as const;

export async function GET() {
  // One read, not two: this is the request every app open waits on, and
  // getSessionUser() would fetch the same row a moment before we did. The
  // `removedAt` check is its rule — a removed member's session is over.
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  if (!id) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const me = await prisma.user.findFirst({
    where: { id, removedAt: null },
    select: SELECT,
  });
  if (!me) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  return NextResponse.json(toApi(me));
}

export async function PATCH(req: Request) {
  const session = await getSessionUser();
  if (!session) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  // isAdmin is deliberately NOT editable here — promoting a member is an admin
  // action, not a self-service one.
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if ("phone" in body) data.phone = body.phone ? String(body.phone).trim() : null;
  if ("certificate" in body) {
    data.certificate = body.certificate ? String(body.certificate).trim() : null;
  }
  // Total time is self-declared: the club can't see a member's logbook, and it
  // decides which column of the operating rules applies to them.
  if ("totalTimeHours" in body) {
    const hours = Number(body.totalTimeHours);
    if (body.totalTimeHours === null || body.totalTimeHours === "") {
      data.totalTimeHours = null;
    } else if (!Number.isFinite(hours) || hours < 0) {
      return NextResponse.json({ error: "Total time has to be a number." }, { status: 400 });
    } else {
      data.totalTimeHours = hours;
    }
  }
  // The tour is marked seen with a flag, not a timestamp: the client says
  // "I've shown it" and the server decides when that was. Sending `false`
  // clears it, which is what "show me the tour again" does.
  if ("tourSeen" in body) {
    data.tourSeenAt = body.tourSeen ? new Date() : null;
  }

  // Calendar invites: the switch, and where they go. Both apply from the next
  // time each booking's event is written — see googleCalendarSync.ts, which
  // also takes the member off the old address then.
  if ("calendarInvites" in body) {
    if (typeof body.calendarInvites !== "boolean") {
      return NextResponse.json({ error: "Invalid calendar invite setting." }, { status: 400 });
    }
    data.calendarInvites = body.calendarInvites;
  }
  if ("calendarInviteEmail" in body) {
    const account = await prisma.user.findUnique({
      where: { id: session.id },
      select: { email: true },
    });
    const parsed = parseInviteEmail(body.calendarInviteEmail, account?.email ?? null);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    data.calendarInviteEmail = parsed.value;
  }

  // Date-only fields arrive as "YYYY-MM-DD" from <input type="date">.
  for (const field of ["medicalExpiresOn", "flightReviewOn"] as const) {
    if (!(field in body)) continue;
    if (!body[field]) {
      data[field] = null;
      continue;
    }
    const parsed = new Date(String(body[field]));
    if (Number.isNaN(parsed.getTime())) {
      return NextResponse.json({ error: `Invalid date for ${field}.` }, { status: 400 });
    }
    data[field] = parsed;
  }

  const me = await prisma.user.update({
    where: { id: session.id },
    data,
    select: SELECT,
  });

  return NextResponse.json(toApi(me));
}
