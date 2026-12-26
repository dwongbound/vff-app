"use client";
// Photo picker used by the post-flight form, the checkouts, and squawks.
//
// It holds Files locally and does NOT upload on pick: the row a photo attaches
// to (flight, squawk, checkout) usually doesn't exist yet when you're taking
// the picture. The parent form hands the File[] to the outbox with the rest of
// the submission (lib/outbox.ts), which uploads each one against the row the
// submission creates — which is why this is a controlled component over File[].
//
// No `capture` attribute (Dylan, 2026-12-11): with it iOS opens the camera
// straight away and offers no way to the camera roll. Without it the phone
// asks Photo Library / Take Photo / Choose File, so a picture taken earlier
// (a receipt, the Hobbs meter) can be picked as easily as a new one.
//
// Each picked photo is SHRUNK on the device before it's kept (lib/shrinkPhoto.ts:
// about 2000 px, JPEG), so the outbox, the upload and the bucket all carry a few
// hundred KB rather than a 4 MB camera original.
import { useEffect, useState } from "react";
import {
  NoImageSupport,
  usePhotoSupport,
} from "@/components/PhotoSupportProvider";
import { photoContentType, photoProblem } from "@/lib/photoTypes";
import { shrinkPhoto } from "@/lib/shrinkPhoto";

export default function PhotoUploader({
  files,
  onChange,
  label = "Photos",
  hint,
  compact = false,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  label?: string;
  hint?: string;
  /** One button that names itself, instead of a heading over a photo tile. */
  compact?: boolean;
}) {
  const { enabled } = usePhotoSupport();
  const [error, setError] = useState<string | null>(null);
  // True while picked photos are being shrunk (a second or so on a phone).
  const [preparing, setPreparing] = useState(false);
  // Object URLs for the thumbnails, revoked on unmount so we don't leak blobs.
  const [previews, setPreviews] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  async function addFiles(picked: File[]) {
    // The SAME rule the upload route applies (lib/photoTypes.ts), so a file
    // the server would refuse is refused here, now, rather than by the outbox
    // after the member has left the airplane. The TYPE is checked before
    // shrinking and the SIZE after, so a big camera original that shrinks
    // under the limit is kept.
    const next: File[] = [];
    const problems: string[] = [];
    setPreparing(true);
    for (const file of picked) {
      if (photoContentType(file) === null) {
        problems.push(photoProblem(file) ?? "");
        continue;
      }
      const kept = await shrinkPhoto(file);
      const problem = photoProblem(kept);
      if (problem) problems.push(problem);
      else next.push(kept);
    }
    setPreparing(false);
    setError(problems.length > 0 ? problems.join(" ") : null);
    if (next.length > 0) onChange([...files, ...next]);
  }

  // Nowhere to put the bytes. Say so INSTEAD of the picker rather than
  // disabling it: a greyed-out camera invites a tap, and the failure this
  // avoids is a photo taken at the airplane and then lost on upload. Every
  // form that offers photos goes through this component, so one branch here
  // covers the post-flight form, both checkouts and the squawk modal.
  if (!enabled) {
    return (
      <div>
        <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
          {label}
        </span>
        <NoImageSupport />
      </div>
    );
  }

  return (
    <div>
      {!compact && (
        <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
          {label}
        </span>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {previews.map((src, i) => (
          <div key={src} className="relative h-20 w-20 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
            {/* eslint-disable-next-line @next/next/no-img-element -- a blob:
                URL can't go through next/image, and these are local previews */}
            <img src={src} alt={files[i]?.name ?? "Photo"} className="h-full w-full object-cover" />
            <button
              type="button"
              onClick={() => onChange(files.filter((_, index) => index !== i))}
              aria-label={`Remove ${files[i]?.name ?? "photo"}`}
              className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-xs text-white"
            >
              ✕
            </button>
          </div>
        ))}

        <label
          className={
            compact
              ? "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-gray-300 px-3 text-indigo-600 transition hover:bg-gray-50 dark:border-gray-600 dark:text-indigo-400 dark:hover:bg-gray-800"
              : "flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-gray-300 text-gray-500 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-gray-600 dark:text-gray-400"
          }
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className={compact ? "h-5 w-5" : "h-6 w-6"} aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z"
            />
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
          </svg>
          <span className={compact ? "text-sm font-medium" : "text-[10px] font-medium"}>
            {compact ? label : "Photo"}
          </span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              // Copy the list first: resetting the input empties it.
              const picked = e.target.files ? Array.from(e.target.files) : [];
              // Reset so picking the same file twice still fires onChange.
              e.target.value = "";
              void addFiles(picked);
            }}
          />
        </label>
      </div>

      {preparing ? (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Preparing photo…</p>
      ) : error ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>
      ) : null}
    </div>
  );
}

