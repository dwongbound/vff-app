"use client";
// Autosave for the post-flight form. The device half of lib/postflightDraft.ts.
//
// Simpler than useCheckoutDraft by exactly one store: there is no server row to
// sync a post-flight entry to until it's filed, so there is no debounce, no
// in-flight request, and no resume race to settle. Every change goes straight
// to localStorage, synchronously, in the same tick as the keystroke.
//
// What it keeps from that hook is the part that matters: a guard so restoring
// a draft doesn't immediately write it back (only a changed form is written), a `frozen` flag so the
// submit isn't racing a save, and a `dirty` rule that refuses to save a form
// nobody has actually filled in.
import { deviceStore } from "./deviceStore";
import { useCallback, useEffect, useRef, useState } from "react";
import { pruneDrafts } from "@/lib/checkoutDraft";
import { checkoutFor } from "@/lib/checkouts";
import {
  clearPostflightDraft,
  postflightDraftHasProgress,
  readPostflightDraft,
  writePostflightDraft,
  type PostflightDraft,
  type PostflightForm,
} from "@/lib/postflightDraft";


export interface PostflightDraftState {
  /** What was picked up on load, if anything — drives the restore message. */
  restored: PostflightDraft | null;
  /** When the form was last written to the device. */
  savedAt: string | null;
  /** The device refused to store anything (private mode, full quota). */
  storageBlocked: boolean;
  /** Anything worth saving has been entered. */
  dirty: boolean;
  /** Throw the draft away. */
  reset: () => void;
  /** Forget it because the flight has been FILED — nothing to come back to. */
  finish: () => void;
  /** Stop saving while the flight is being submitted. */
  freeze: () => void;
  /** Start again after a submit that didn't take. */
  thaw: () => void;
}

/** Keys a stored draft carries beyond the form itself. */
const DRAFT_ONLY_KEYS = new Set(["aircraftId", "memberId", "turnoffVersion", "savedAt"]);

/**
 * The form's answers as one string, keys sorted at every level, so the form
 * and a draft read back from storage compare equal whatever order their keys
 * were written in.
 */
function formFingerprint(form: PostflightForm): string {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value).sort()) {
        if (DRAFT_ONLY_KEYS.has(key)) continue;
        out[key] = sorted((value as Record<string, unknown>)[key]);
      }
      return out;
    }
    return value;
  };
  return JSON.stringify(sorted(form));
}

export function usePostflightDraft({
  aircraftId,
  memberId,
  form,
  onRestore,
}: {
  aircraftId: string | null;
  memberId: string | null;
  form: PostflightForm;
  /** Seed the page from the stored copy. Called at most once per airplane. */
  onRestore: (draft: PostflightDraft) => void;
}): PostflightDraftState {
  const turnoffVersion = checkoutFor("TURNOFF").version;

  const [restored, setRestored] = useState<PostflightDraft | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  // Nothing may be written before the restore has run, or the form's opening
  // state would overwrite the very draft being loaded.
  const [ready, setReady] = useState(false);

  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  // The form as last written (or restored), to tell a change from a re-render.
  const lastWritten = useRef<string | null>(null);
  const frozen = useRef(false);

  const dirty = postflightDraftHasProgress(form);

  // Restore, once per airplane.
  useEffect(() => {
    if (!aircraftId || !memberId) return;
    setReady(false);
    lastWritten.current = null;

    // Housekeeping while we're here — both draft families, by age. Same call
    // the checkout pages make, and the reason the prefixes live together.
    pruneDrafts(deviceStore());

    const stored = readPostflightDraft(deviceStore(), {
      memberId,
      aircraftId,
      turnoffVersion,
    });
    if (stored) {
      setRestored(stored);
      setSavedAt(stored.savedAt);
      lastWritten.current = formFingerprint(stored);
      onRestoreRef.current(stored);
    }
    setReady(true);
  }, [aircraftId, memberId, turnoffVersion]);

  // The save itself. Synchronous, every change.
  useEffect(() => {
    if (!ready || !aircraftId || !memberId || frozen.current) return;
    if (!dirty) return;

    // Only a real change is written. The state seeded from the stored copy,
    // and a page effect that settles a field to the value already stored
    // (the landing fee once the fee table loads, a prefill arriving late), is
    // not one: writing it would only restamp the same answers, which the
    // sweep reads as "still in use" and which ends the "Picking up where you
    // left off" greeting before the member has touched anything. An earlier
    // skip-the-first-render flag missed the late effects, so the greeting
    // vanished on a slow page load.
    const fingerprint = formFingerprint(form);
    if (fingerprint === lastWritten.current) return;

    const draft: PostflightDraft = {
      ...form,
      aircraftId,
      memberId,
      turnoffVersion,
      savedAt: new Date().toISOString(),
    };
    const stored = writePostflightDraft(deviceStore(), draft);
    setStorageBlocked(!stored);
    lastWritten.current = fingerprint;
    if (stored) setSavedAt(draft.savedAt);
  }, [form, dirty, ready, aircraftId, memberId, turnoffVersion]);

  const forget = useCallback(() => {
    if (memberId && aircraftId) {
      clearPostflightDraft(deviceStore(), { memberId, aircraftId });
    }
    setRestored(null);
    setSavedAt(null);
    lastWritten.current = null;
  }, [memberId, aircraftId]);

  const reset = useCallback(() => {
    forget();
  }, [forget]);

  const finish = useCallback(() => {
    forget();
    // Saving comes back on: the member may well file a second flight today, and
    // the page has already cleared itself, so `dirty` is false until they type.
    frozen.current = false;
  }, [forget]);

  const freeze = useCallback(() => {
    frozen.current = true;
  }, []);

  const thaw = useCallback(() => {
    frozen.current = false;
  }, []);

  return { restored, savedAt, storageBlocked, dirty, reset, finish, freeze, thaw };
}
