"use client";
import { useEffect, useState } from "react";
import { fetchJsonArray } from "@/lib/api";
import type { ApiMember } from "@/lib/types";

/**
 * The club's CFIs, for a "flown with" picker. NULL until they're known.
 *
 * Read the first time `wanted` turns true rather than on mount: most bookings
 * and flights aren't lessons, and the form otherwise never needs the roster.
 */
export function useInstructors(wanted: boolean): ApiMember[] | null {
  const [instructors, setInstructors] = useState<ApiMember[] | null>(null);
  useEffect(() => {
    if (!wanted || instructors !== null) return;
    let live = true;
    fetchJsonArray<ApiMember>("/api/members").then((rows) => {
      if (live) setInstructors(rows.filter((m) => m.positions.includes("INSTRUCTOR")));
    });
    return () => {
      live = false;
    };
  }, [wanted, instructors]);
  return instructors;
}
