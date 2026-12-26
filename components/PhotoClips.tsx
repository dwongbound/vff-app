"use client";
// One paperclip per photo beside a line of text, each opening it full screen:
// a finance line's attachments, a fill-up's receipt.
import { useState } from "react";
import PhotoViewer from "@/components/PhotoViewer";
import type { ApiPhoto } from "@/lib/types";

export default function PhotoClips({ photos, label }: { photos: ApiPhoto[]; label: string }) {
  // Which one is open full screen, if any.
  const [viewing, setViewing] = useState<number | null>(null);
  if (photos.length === 0) return null;
  return (
    <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs">
      {photos.map((p, i) => (
        <button
          type="button"
          key={p.id}
          onClick={(e) => {
            e.stopPropagation();
            setViewing(i);
          }}
          aria-label={`${label} ${i + 1}`}
          title={p.caption ?? `${label} ${i + 1}`}
          className="hover:opacity-70"
        >
          📎
        </button>
      ))}
      <PhotoViewer photos={photos} openAt={viewing} onClose={() => setViewing(null)} label={label} />
    </span>
  );
}
