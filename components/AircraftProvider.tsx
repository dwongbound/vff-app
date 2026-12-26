"use client";
// The club's airplanes, loaded once and shared by every tab.
//
// The club flies one 172 today, so `selected` is almost always that airplane —
// but every page reads it from here rather than hard-coding, which is what
// makes adding a second airplane a data change instead of a rewrite. The
// choice is persisted so it survives a reload.
//
// It also carries the grounded state: any squawk at REVIEWED_GROUNDED
// puts a red banner across the app (see Navbar).
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fetchJsonList } from "@/lib/api";
import type { ApiAircraft } from "@/lib/types";

const STORAGE_KEY = "aircraftId";

/** Fired after a squawk is opened/resolved so the grounded banner re-reads. */
export const AIRCRAFT_CHANGED_EVENT = "aircraft-changed";

/**
 * Tell the app the airplane's state changed (new squawk, meters advanced).
 *
 * Always prefer this over calling `refreshAircraft()` directly from a page:
 * the provider already listens for the event, so doing both fires two
 * identical requests for one change.
 */
export function notifyAircraftChanged(): void {
  window.dispatchEvent(new Event(AIRCRAFT_CHANGED_EVENT));
}

interface AircraftCtx {
  /** null until the first successful fetch. */
  aircraft: ApiAircraft[] | null;
  /** True while we don't yet know the fleet — pages hold their splash on this. */
  loading: boolean;
  selected: ApiAircraft | null;
  selectAircraft: (id: string) => void;
  refreshAircraft: () => Promise<void>;
}

const Ctx = createContext<AircraftCtx | null>(null);

export default function AircraftProvider({ children }: { children: ReactNode }) {
  const [aircraft, setAircraft] = useState<ApiAircraft[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  // /api/aircraft needs a session. The provider mounts once for the whole app —
  // including on /login, where the fetch would 401 — so it keys off the session
  // status and (re)loads the moment sign-in completes. Without this the fleet
  // stays empty after logging in until a full page reload.
  //
  // On any other page the session is still being confirmed as this mounts, but
  // proxy.ts has already checked it to serve the page at all — so the fleet is
  // asked for at once instead of queueing behind that second answer.
  const { status } = useSession();
  const onLogin = usePathname() === "/login";
  const signedIn = status === "authenticated" || (status === "loading" && !onLogin);

  const refreshAircraft = useCallback(async () => {
    const fetched = await fetchJsonList<ApiAircraft>("/api/aircraft");
    // A failed refetch keeps the fleet we already have. Offline, "couldn't
    // ask" is not "the club has no airplane", and treating it as one blanked
    // every page the moment anything asked for a refresh. With nothing loaded
    // yet there's nothing to keep, so it settles on empty and the splash ends.
    if (fetched === null) {
      setAircraft((current) => current ?? []);
      return;
    }
    const rows = fetched;
    setAircraft(rows);
    // Settle the selection: the persisted airplane if it still exists,
    // otherwise the first active one.
    setSelectedId((current) => {
      if (current && rows.some((a) => a.id === current)) return current;
      const stored =
        typeof window === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
      if (stored && rows.some((a) => a.id === stored)) return stored;
      return rows.find((a) => a.active)?.id ?? rows[0]?.id ?? "";
    });
  }, []);

  useEffect(() => {
    if (!signedIn) {
      // Signed out: drop the fleet so a different member never sees the
      // previous one's selection.
      setAircraft(null);
      return;
    }
    refreshAircraft();
    const onChanged = () => refreshAircraft();
    window.addEventListener(AIRCRAFT_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AIRCRAFT_CHANGED_EVENT, onChanged);
  }, [signedIn, refreshAircraft]);

  const selectAircraft = useCallback((id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // private mode — the choice just won't persist
    }
  }, []);

  const selected = useMemo(
    () => aircraft?.find((a) => a.id === selectedId) ?? null,
    [aircraft, selectedId]
  );

  const value = useMemo(
    () => ({
      aircraft,
      // A club with zero airplanes is loaded, not loading — the pages need to
      // get past their splash to show the "seed one" message.
      loading: aircraft === null,
      selected,
      selectAircraft,
      refreshAircraft,
    }),
    [aircraft, selected, selectAircraft, refreshAircraft]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAircraft(): AircraftCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAircraft must be used within an AircraftProvider");
  return ctx;
}
