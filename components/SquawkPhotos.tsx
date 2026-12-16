"use client";

// A filed squawk's pictures, and the button that adds one (Dylan, 2026-12-16:
// "for any squawk even if it's already filed you should be able to add a
// picture from gallery or take one"). The file input has NO `capture`
// attribute, so iOS offers Photo Library / Take Photo / Choose File. Each
// photo is shrunk on the device first (lib/shrinkPhoto.ts), exactly as the
// filing form's PhotoUploader does, then sent straight to /api/photos.
import { useRef, useState } from "react";
import LoadingDots from "@/components/common/LoadingDots";
import PhotoViewer from "@/components/PhotoViewer";
import { usePhotoSupport } from "@/components/PhotoSupportProvider";
import { uploadPhotoFiles } from "@/lib/chargeUploads";
import { photoProblem } from "@/lib/photoTypes";
import { shrinkPhoto } from "@/lib/shrinkPhoto";
import type { ApiPhoto } from "@/lib/types";

/** Thumbnails + "Add photo" for one squawk; `onAdded` reloads the list. */
export default function SquawkPhotos({
  squawkId,
  photos,
  onAdded,
}: {
  squawkId: string;
  photos: ApiPhoto[];
  onAdded: () => void;
}) {
  const { enabled } = usePhotoSupport();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which photo is open full screen, if any.
  const [viewing, setViewing] = useState<number | null>(null);

  // Storage switched off: nothing to show or add, and the button would only fail.
  if (!enabled) return null;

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

  return (
    <div className="space-y-2" data-testid="squawk-photos">
      <PhotoViewer photos={photos} openAt={viewing} onClose={() => setViewing(null)} label="Squawk photo" />
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((p, i) => (
          <button
            type="button"
            key={p.id}
            onClick={() => setViewing(i)}
            aria-label={`Open photo ${i + 1}`}
            className="block h-16 w-16 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- the bytes
                come from an authed API route, not a static asset */}
            <img
              src={`/api/photos/${p.id}`}
              alt={p.caption ?? "Squawk photo"}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </button>
        ))}
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className="flex h-16 min-w-16 items-center justify-center gap-1 rounded-lg border border-dashed
            border-gray-300 px-3 text-sm font-medium text-indigo-600 transition-[background-color,scale]
            duration-150 ease-out hover:bg-gray-50 active:scale-[0.97] disabled:opacity-60
            dark:border-gray-600 dark:text-indigo-400 dark:hover:bg-gray-800"
        >
          {busy ? <LoadingDots size="sm" /> : "+ Photo"}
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
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
