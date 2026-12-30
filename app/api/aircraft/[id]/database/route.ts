// Which database cycle is loaded in the airplane's GPS. Its own route because
// any member may record it (whoever carried the card out to the airplane),
// while everything else about an airplane is an admin's to change.
import { NextResponse } from "next/server";
import { AIRCRAFT_INCLUDE } from "@/lib/aircraft";
import { getSessionUser } from "@/lib/auth";
import { clubDateKey } from "@/lib/dates";
import { cycleError } from "@/lib/ifr";
import { prisma } from "@/lib/prisma";
import { serializeAircraft } from "@/lib/serialize";

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const { id } = await params;
  const from = (await req.json().catch(() => null))?.from;
  const error = cycleError(from, clubDateKey(new Date()));
  if (error) return NextResponse.json({ error }, { status: 400 });

  const existing = await prisma.aircraft.findUnique({ where: { id }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: "No such aircraft." }, { status: 404 });

  const updated = await prisma.aircraft.update({
    where: { id },
    data: { navDatabaseFrom: new Date(from) },
    include: AIRCRAFT_INCLUDE,
  });
  return NextResponse.json(serializeAircraft(updated));
}
