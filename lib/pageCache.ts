// What each page last showed, kept in memory so coming back to a tab is instant.
//
// Every tab used to open on the splash and wait for its reads, even when you
// had left it four seconds earlier. Now a page opens on what it last showed and
// re-reads in the background, so the reads still happen on every visit and the
// fresh answer replaces the remembered one as soon as it lands.
//
// Three limits, all deliberate:
//
//   - MEMORY ONLY. Nothing here is written to the device, so a reload or a
//     sign-out (which reloads) starts empty. A change of member empties it too
//     (lib/serviceWorker.ts), so one member never sees another's statement.
//   - FIVE MINUTES. Past that a page waits for the live answer as it always
//     did. An app left open overnight must not say "airworthy" from yesterday,
//     even for the moment it takes to re-read.
//   - DISPLAY PAGES ONLY. The forms that prefill meter readings (Quick Log,
//     post-flight, the checkout cards) don't use this: a remembered session or
//     tach reading there could end up in what gets filed.
import { fetchJsonList } from "./api";

export const REMEMBER_MS = 5 * 60 * 1000;

const remembered = new Map<string, { value: unknown; at: number }>();

/** What was last shown under this key, or null if there's nothing recent. */
export function recall<T>(key: string | null, now = Date.now()): T | null {
  const hit = key === null ? undefined : remembered.get(key);
  if (!hit || now - hit.at > REMEMBER_MS) return null;
  return hit.value as T;
}

/** Keep `value` under `key` and hand it back, so it can wrap a setState. */
export function remember<T>(key: string, value: T, now = Date.now()): T {
  remembered.set(key, { value, at: now });
  return value;
}

/** Forget everything — sign-out, or a different member. */
export function forgetPages(): void {
  remembered.clear();
}

/**
 * Read a list and remember it. A FAILED read isn't remembered: it hands back
 * the last good rows if they're recent, and otherwise [], which is what
 * `fetchJsonArray` has always given a page that couldn't load.
 */
export async function fetchRemembered<T>(key: string, url: string): Promise<T[]> {
  const rows = await fetchJsonList<T>(url);
  if (rows === null) return recall<T[]>(key) ?? [];
  return remember(key, rows);
}
