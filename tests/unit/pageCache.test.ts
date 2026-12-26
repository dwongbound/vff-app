// The in-memory "what this page last showed" store: short-lived, emptied when
// the member changes, and never overwritten by a read that failed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REMEMBER_MS, fetchRemembered, forgetPages, recall, remember } from "@/lib/pageCache";
import { readSchedule } from "@/lib/schedule";
import { forgetOfflineDataIfUserChanged } from "@/lib/serviceWorker";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => forgetPages());
afterEach(() => vi.unstubAllGlobals());

describe("pageCache", () => {
  it("hands back what was remembered, until it's too old to show", () => {
    remember("flights:a", [1], 1_000);
    expect(recall("flights:a", 1_000 + REMEMBER_MS)).toEqual([1]);
    expect(recall("flights:a", 1_001 + REMEMBER_MS)).toBeNull();
    expect(recall("flights:b", 1_000)).toBeNull();
    expect(recall(null)).toBeNull();
  });

  it("keeps the last good rows when a read fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json([1, 2])));
    expect(await fetchRemembered("k", "/api/x")).toEqual([1, 2]);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await fetchRemembered("k", "/api/x")).toEqual([1, 2]);
    expect(await fetchRemembered("never-read", "/api/x")).toEqual([]);
    expect(recall("never-read")).toBeNull();
  });

  it("is emptied when a different member signs in", async () => {
    const store = new Map<string, string>([["vff:offline-user", "alex"]]);
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
    remember("ledger:mine", { owed: 100 });
    await forgetOfflineDataIfUserChanged("alex");
    expect(recall("ledger:mine")).toEqual({ owed: 100 });
    await forgetOfflineDataIfUserChanged("jordan");
    expect(recall("ledger:mine")).toBeNull();
  });
});

describe("readSchedule", () => {
  /** A fetch whose two answers are released by hand. */
  function stubSchedule() {
    const release: Record<string, (r: Response) => void> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (url: string) =>
          new Promise<Response>((resolve) => {
            release[url.endsWith("&sync=0") ? "copy" : "synced"] = resolve;
          })
      )
    );
    return release;
  }

  it("shows the club's copy while the synced answer is still coming", async () => {
    const release = stubSchedule();
    const show = vi.fn();
    const read = readSchedule("/api/reservations?aircraftId=a", show);
    release.copy(json([{ id: "old" }]));
    await vi.waitFor(() => expect(show).toHaveBeenCalledWith([{ id: "old" }]));
    release.synced(json([{ id: "new" }]));
    expect(await read).toEqual([{ id: "new" }]);
  });

  it("never lets a late copy replace the synced answer", async () => {
    const release = stubSchedule();
    const show = vi.fn();
    const read = readSchedule("/api/reservations?aircraftId=a", show);
    release.synced(json([{ id: "new" }]));
    await read;
    release.copy(json([{ id: "old" }]));
    await new Promise((r) => setTimeout(r, 5));
    expect(show).not.toHaveBeenCalled();
  });
});
