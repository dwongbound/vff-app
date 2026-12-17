"use client";

// A filed squawk's pictures, and the button that adds one (Dylan, 2026-12-16:
// "for any squawk even if it's already filed you should be able to add a
// picture from gallery or take one"). The file input has NO `capture`
// attribute, so iOS offers Photo Library / Take Photo / Choose File. Each
// photo is shrunk on the device first (lib/shrinkPhoto.ts), exactly as the
// filing form's PhotoUploader does, then sent straight to /api/photos.
//
// Two pieces, placed apart (Dylan, 2026-12-16: the big "+ Photo" box on its
// own row was a waste of space): `button` is a 44px camera icon that sits in
// the card's control row beside the status and pencil, and `strip` is the
// thumbnails, drawn only when there is something to show.
import { ReactNode, useRef, useState } from "react";
import LoadingDots from "@/components/common/LoadingDots";
import LoadingImage from "@/components/LoadingImage";
import PhotoViewer from "@/components/PhotoViewer";
import { usePhotoSupport } from "@/components/PhotoSupportProvider";
import { uploadPhotoFiles } from "@/lib/chargeUploads";
import { photoProblem } from "@/lib/photoTypes";
import { shrinkPhoto } from "@/lib/shrinkPhoto";
import type { ApiPhoto } from "@/lib/types";

/**
 * One squawk's photo controls. Returns `button` (null when photos are off)
 * and `strip` (null when there are no photos and nothing to report);
 * `onAdded` reloads the list after an upload.
 */
export function useSquawkPhotos(
  squawkId: string,
  photos: ApiPhoto[],
  onAdded: () => void
): { button: ReactNode; strip: ReactNode } {
  const { enabled } = usePhotoSupport();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which photo is open full screen, if any.
  const [viewing, setViewing] = useState<number | null>(null);

  // Storage switched off: nothing to show or add, and the button would only fail.
  if (!enabled) return { button: null, strip: null };

  /** Shrink, check and upload what was picked, then reload the card. */
  async function add(picked: File[]) {
    if (picked.length === 0) return;
    setBusy(true);
    setError(null);
    const ready: File[] = [];
    for (const file of picked) {
      const small = await shrinkPhoto(file);
      const problem = photoProblem(small);
      if (problem) {
        setError(problem);
        setBusy(false);
        return;
      }
      ready.push(small);
    }
    const result = await uploadPhotoFiles("squawk", squawkId, ready);
    setBusy(false);
    if (result.error) setError(result.error);
    if (result.uploaded.length > 0) onAdded();
  }

  const button = (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        aria-label="Add photo"
        title="Add photo"
        className="flex min-h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-gray-300
          text-indigo-600 transition-[background-color,scale] duration-150 ease-out hover:bg-gray-50
          active:scale-[0.97] disabled:opacity-60 dark:border-gray-600 dark:text-indigo-400 dark:hover:bg-gray-800"
      >
        {busy ? (
          <LoadingDots size="sm" />
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
          >
            <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
            <circle cx="12" cy="13.5" r="3.5" />
          </svg>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        aria-label="Add a photo to this squawk"
        onChange={(e) => {
          // Copy before clearing: the list is live and empties with the value.
          const picked = Array.from(e.target.files ?? []);
          e.target.value = "";
          void add(picked);
        }}
      />
    </>
  );

  const strip =
    photos.length === 0 && !error ? null : (
      <div className="space-y-2" data-testid="squawk-photos">
        <PhotoViewer photos={photos} openAt={viewing} onClose={() => setViewing(null)} label="Squawk photo" />
        {photos.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {photos.map((p, i) => (
              <button
                type="button"
                key={p.id}
                onClick={() => setViewing(i)}
                aria-label={`Open photo ${i + 1}`}
                className="block h-16 w-16 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700"
              >
                <LoadingImage
                  src={`/api/photos/${p.id}`}
                  alt={p.caption ?? "Squawk photo"}
                  loading="lazy"
                  boxClassName="h-full w-full"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );

  return { button, strip };
}
