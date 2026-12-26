// Reading the schedule without waiting on Google.
//
// An airplane with a Google Calendar linked is synced as it's read, and that
// sync is a round trip to Google, which used to sit between a member and the
// calendar. So the first read of a visit asks twice at once: for the club's
// own copy as it stands (`sync=0`, no Google) and for the synced answer. The
// copy is drawn if it gets here first, and the synced one always has the last
// word. Booking is unaffected: the server re-syncs before its conflict check.
import { fetchJsonList } from "./api";
import type { ApiReservation } from "./types";

/**
 * Read `url` (a GET /api/reservations with its query), calling `show` with the
 * club's copy as soon as it lands and resolving with the synced rows, or null
 * if that read failed.
 */
export async function readSchedule(
  url: string,
  show: (rows: ApiReservation[]) => void
): Promise<ApiReservation[] | null> {
  let settled = false;
  void fetchJsonList<ApiReservation>(`${url}&sync=0`).then((rows) => {
    if (!settled && rows) show(rows);
  });
  const synced = await fetchJsonList<ApiReservation>(url);
  settled = synced !== null;
  return synced;
}
