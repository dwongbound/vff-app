// Serve or delete one photo.
//
// GET streams the bytes out of storage behind the session check — this is what
// lets the bucket stay private. Club photos (a scraped wingtip, a fuel
// receipt) are all readable by any signed-in member; deleting is restricted to
// whoever uploaded it, or an admin. A FINANCE LINE's attachment is money, so it
// follows Finances' privacy rule instead: the line's member, whoever filed it,
// or a club-wide finance reader (`canSeeChargeAttachment`).
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStorage, storageStatus } from "@/lib/storage";
import { canSeeChargeAttachment } from "@/lib/chargeAttachments";
import { can } from "@/lib/positions";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  // Rows outlive the bucket. Without this the <img> tags on an old flight all
  // fire at a route that throws, which reads as the app being broken rather
  // than as photos being switched off.
  const storage = storageStatus();
  if (!storage.configured) {
    return NextResponse.json(
      { error: storage.reason ?? "Photo storage is unavailable." },
      { status: 503 }
    );
  }

  const { id } = await params;
  const photo = await prisma.photo.findUnique({
    where: { id },
    select: {
      key: true,
      contentType: true,
      uploadedById: true,
      charge: { select: { memberId: true, createdById: true } },
    },
  });
  if (!photo) return NextResponse.json({ error: "No such photo." }, { status: 404 });
  if (photo.charge && photo.uploadedById !== user.id && !canSeeChargeAttachment(user, photo.charge)) {
    return NextResponse.json({ error: "No such photo." }, { status: 404 });
  }

  const object = await getStorage().get(photo.key);
  if (!object) {
    // The row outlived its bytes (bucket wiped, local dir not persisted).
    return NextResponse.json({ error: "Photo bytes are missing." }, { status: 404 });
  }

  return new NextResponse(object.bytes as unknown as BodyInit, {
    headers: {
      "Content-Type": object.contentType || photo.contentType,
      "Content-Length": String(object.bytes.byteLength),
      // Private: it's behind auth, so only the member's own browser may cache
      // it — never a shared proxy. Immutable because a photo id never points
      // at different bytes.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const { id } = await params;
  const photo = await prisma.photo.findUnique({
    where: { id },
    select: { id: true, key: true, uploadedById: true, chargeId: true },
  });
  if (!photo) return NextResponse.json({ error: "No such photo." }, { status: 404 });
  // The Finance Officer may also take an attachment off a line — tidying the
  // books is their job.
  const officer = photo.chargeId !== null && can(user, "finance:manage");
  if (photo.uploadedById !== user.id && !user.isAdmin && !officer) {
    return NextResponse.json({ error: "That isn't your photo." }, { status: 403 });
  }

  // Bytes first: if storage fails we keep the row, so nothing is orphaned in
  // the direction that would leave an unreachable object behind.
  await getStorage().delete(photo.key);
  await prisma.photo.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
