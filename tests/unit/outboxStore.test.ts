import { describe, expect, it } from "vitest";
import { fromStoredJob, toStoredJob } from "@/lib/outboxStore";
import type { OutboxJob } from "@/lib/outbox";

/** A one-photo job, the shape a squawk with a picture freezes into. */
function photoJob(file: Blob): OutboxJob {
  return {
    id: "job1",
    userId: "u1",
    createdAt: "2026-12-16T17:07:00.000Z",
    label: "Squawk",
    steps: [
      {
        id: "s1",
        type: "json",
        method: "POST",
        url: "/api/squawks",
        body: { title: "Missing cowling screw" },
        requestId: "r1",
      },
      {
        id: "p1",
        type: "photo",
        subject: "squawk",
        subjectId: { ref: "s1", path: "id" },
        file,
        fileName: "photo.jpg",
        requestId: "r2",
      },
    ],
    results: {},
    skipped: {},
  } as unknown as OutboxJob;
}

describe("outbox photos in IndexedDB", () => {
  it("stores a photo as bytes, not as a Blob", async () => {
    const stored = await toStoredJob(photoJob(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })));
    const photo = stored.steps[1] as { file: unknown };
    expect(photo.file).not.toBeInstanceOf(Blob);
    expect((photo.file as { bytes: ArrayBuffer }).bytes.byteLength).toBe(3);
  });

  it("reads back a fresh Blob with the same bytes and type", async () => {
    const stored = await toStoredJob(photoJob(new Blob([new Uint8Array([9, 8, 7, 6])], { type: "image/png" })));
    const back = fromStoredJob(stored);
    const file = (back.steps[1] as { file: Blob }).file;
    expect(file).toBeInstanceOf(Blob);
    expect(file.type).toBe("image/png");
    expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual([9, 8, 7, 6]);
  });

  it("leaves JSON steps and already-live Blobs alone", async () => {
    const job = photoJob(new Blob([new Uint8Array([1])]));
    expect(fromStoredJob(job).steps[1]).toBe(job.steps[1]);
    expect((await toStoredJob(job)).steps[0]).toBe(job.steps[0]);
  });
});
