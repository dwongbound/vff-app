"use client";
import { useEffect, useState } from "react";
import { fetchJsonArray } from "@/lib/api";
import { clubDateKey } from "@/lib/dates";
import type { ApiCheckout } from "@/lib/types";

/**
 * Today's signed-off preflight on this airplane, for a start reading somebody
 * has already taken off the panel (Quick Log and the post-flight form).
 *
 * Only TODAY's: a reading from last week is a number about a different flight,
 * and quietly prefilling it would be worse than leaving the box empty.
 */
export function useTodaysPreflight(aircraftId: string | null | undefined) {
  const [walk, setWalk] = useState<ApiCheckout | null>(null);
  useEffect(() => {
    if (!aircraftId) return;
    let live = true;
    fetchJsonArray<ApiCheckout>(
      `/api/checkouts?aircraftId=${aircraftId}&kind=PREFLIGHT&limit=5`
    ).then((rows) => {
      if (!live) return;
      const today = clubDateKey(new Date());
      setWalk(
        rows.find((r) => r.completedAt != null && clubDateKey(r.completedAt) === today) ??
          null
      );
    });
    return () => {
      live = false;
    };
  }, [aircraftId]);
  return walk;
}
