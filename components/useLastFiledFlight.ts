"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchJsonArray } from "@/lib/api";
import type { ApiFlightSummary } from "@/lib/types";

/**
 * The airplane's newest FILED flight, for the start-meter prefill on Quick
 * Log and the post-flight form, plus a `reload` for when a filing lands.
 *
 * `filedAt` is filtered for rather than trusted to ordering: the list is
 * newest first, and an OPEN session is today's, so `flights[0]` is often "the
 * airplane is out" rather than "the last flight" — the trap Plane Status fell
 * into. Asking for a few and picking the first filed one is the cheap fix.
 */
export function useLastFiledFlight(aircraftId: string | null | undefined) {
  const [lastFiled, setLastFiled] = useState<ApiFlightSummary | null>(null);

  const reload = useCallback(async () => {
    if (!aircraftId) {
      setLastFiled(null);
      return;
    }
    const rows = await fetchJsonArray<ApiFlightSummary>(
      `/api/flights?aircraftId=${aircraftId}&limit=5`
    );
    setLastFiled(rows.find((r) => r.filedAt != null) ?? null);
  }, [aircraftId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { lastFiled, reload };
}
