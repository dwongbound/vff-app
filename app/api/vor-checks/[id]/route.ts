// Take a VOR check off the log. There is no edit: a signature belongs to what
// was signed, so a typo is deleted and signed again, by whoever signed it (or
// an admin).
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const { id } = await params;
  const check = await prisma.vorCheck.findUnique({ where: { id }, select: { userId: true } });
  if (!check) return NextResponse.json({ error: "No such VOR check." }, { status: 404 });
  if (check.userId !== user.id && !user.isAdmin) {
    return NextResponse.json({ error: "Only whoever signed it can delete it." }, { status: 403 });
  }

  await prisma.vorCheck.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
