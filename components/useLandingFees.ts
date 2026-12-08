"use client";
// The club's landing-fee table for the forms that prefill a fee (post-flight,
// add flight). It lives in the Airport table (Club settings › Airports), so a
// form reads it once as it opens; until it lands — or when it can't — the table
// is empty and the fee box simply opens blank, which is the honest default for
// a figure the pilot can always type.
import { useEffect, useState } from "react";
import { fetchJsonArray } from "@/lib/api";
import { feeTableFrom, type FeeTable } from "@/lib/landingFees";

/** One shared empty table, so "not fetched yet" is the same object every render. */
const EMPTY: FeeTable = {};

/** Airport → fee in cents, as Club settings has it. Empty until fetched. */
export function useLandingFees(): FeeTable {
  return useLandingFeeTable() ?? EMPTY;
}

/**
 * The same table, but NULL until the fetch has answered — for a form that must
 * not act on "no fees" before it knows. The post-flight page restoring a draft
 * is the case: recomputing the fee against the not-yet-loaded table blanked the
 * restored fee and put it back a moment later, which counted as an edit.
 */
export function useLandingFeeTable(): FeeTable | null {
  const [table, setTable] = useState<FeeTable | null>(null);
  useEffect(() => {
    let live = true;
    fetchJsonArray<{ code: string; landingFeeCents: number | null }>("/api/airports").then(
      (rows) => {
        if (live) setTable(feeTableFrom(rows));
      }
    );
    return () => {
      live = false;
    };
  }, []);
  return table;
}
