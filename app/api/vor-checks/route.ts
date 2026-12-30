// The airplane's VOR checks. Any member may read the log or sign a check: the
// rule asks for the person who made it, not for an officer.
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { clubDateKey } from "@/lib/dates";
import { vorCheckFromBody } from "@/lib/ifr";
import { prisma } from "@/lib/prisma";
import { serializeVorCheck } from "@/lib/serialize";

const SIGNER = { user: { select: { id: true, name: true, email: true } } } as const;

/** Years of monthly checks, so the newest passing one is always among them. */
const MAX_CHECKS = 200;

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const checks = await prisma.vorCheck.findMany({
    where: { aircraftId: new URL(req.url).searchParams.get("aircraftId") ?? "" },
    include: SIGNER,
    orderBy: [{ checkedOn: "desc" }, { createdAt: "desc" }],
    take: MAX_CHECKS,
  });
  return NextResponse.json(checks.map((c) => serializeVorCheck(c, user.id)));
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const aircraft = await prisma.aircraft.findUnique({
    where: { id: String(body.aircraftId ?? "") },
    select: { id: true },
  });
  if (!aircraft) return NextResponse.json({ error: "Unknown aircraft." }, { status: 400 });

  const check = vorCheckFromBody(body, clubDateKey(new Date()));
  if ("error" in check) return NextResponse.json({ error: check.error }, { status: 400 });

  const created = await prisma.vorCheck.create({
    data: {
      ...check.data,
      checkedOn: new Date(check.data.checkedOn),
      aircraftId: aircraft.id,
      userId: user.id,
    },
    include: SIGNER,
  });
  return NextResponse.json(serializeVorCheck(created, user.id), { status: 201 });
}
