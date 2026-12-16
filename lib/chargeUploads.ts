// Uploading a finance line's attachments, once the line exists. The same
// /api/photos route squawk and flight photos go through (subject "charge"),
// so the bytes land in the same storage and read back the same way.
import type { ApiPhoto } from "@/lib/types";

/**
 * Upload each file against the line, one at a time. Returns what landed and,
 * if anything was refused, the server's reason — the line itself is already
 * saved, so a failed upload is reported rather than undoing it.
 */
export async function uploadChargeFiles(
  chargeId: string,
  files: File[]
): Promise<{ uploaded: ApiPhoto[]; error: string | null }> {
  return uploadPhotoFiles("charge", chargeId, files);
}

/**
 * The same, for any subject the photo route takes. Squawks use it to add a
 * picture to one already filed (Dylan, 2026-12-16), straight to the route
 * rather than through the outbox: the member is looking at the card online.
 */
export async function uploadPhotoFiles(
  subject: "charge" | "squawk",
  subjectId: string,
  files: File[]
): Promise<{ uploaded: ApiPhoto[]; error: string | null }> {
  const uploaded: ApiPhoto[] = [];
  for (const file of files) {
    const form = new FormData();
    form.set("file", file);
    form.set("subject", subject);
    form.set("subjectId", subjectId);
    const res = await fetch("/api/photos", { method: "POST", body: form }).catch(() => null);
    if (!res || !res.ok) {
      const body = res ? await res.json().catch(() => null) : null;
      return {
        uploaded,
        error: (body as { error?: string } | null)?.error ?? "An attachment didn't upload.",
      };
    }
    uploaded.push((await res.json()) as ApiPhoto);
  }
  return { uploaded, error: null };
}
