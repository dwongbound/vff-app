"use client";
// A photo opened full screen (Dylan, 2026-12-16): black backdrop, the photo
// fitted to the screen, an "x" top right to close, and a sideways swipe (or
// the arrow keys / side buttons on a desktop) to move between the photos of
// the same squawk, flight or finance line. Escape closes it too.
//
// Rendered into <body> so it covers everything, a Modal included — it is
// opened from inside the flight detail and finance edit modals.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useScrollLock } from "@/components/useScrollLock";
import { hapticTap } from "@/lib/haptics";
import { dragOffset, stepIndex, swipeStep } from "@/lib/photoViewer";
import { PhotoSpinner } from "@/components/LoadingImage";

export interface ViewerPhoto {
  id: string;
  caption?: string | null;
}

/**
 * Full-screen viewer. `openAt` is the index of the photo to show, or null
 * when closed; `onClose` is called by the x, Escape, or a tap on the backdrop.
 */
export default function PhotoViewer({
  photos,
  openAt,
  onClose,
  label = "Photo",
}: {
  photos: ViewerPhoto[];
  openAt: number | null;
  onClose: () => void;
  label?: string;
}) {
  const open = openAt !== null && photos.length > 0;
  const [index, setIndex] = useState(0);
  const [dx, setDx] = useState(0);
  // Which photo ids have finished loading, so turning back to one doesn't spin again.
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  useScrollLock(open);

  // Each opening starts on the photo that was tapped.
  useEffect(() => {
    if (openAt !== null) setIndex(stepIndex(openAt, 0, photos.length));
  }, [openAt, photos.length]);

  /** Notes that a photo's bytes have arrived (or failed), ending its spinner. */
  function markLoaded(id: string) {
    setLoaded((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }

  /** Turns to the next (+1) or previous (-1) photo, if there is one. */
  function go(step: number) {
    const next = stepIndex(index, step, photos.length);
    if (next !== index) {
      setIndex(next);
      hapticTap();
    }
  }

  // Keys: Escape closes, arrows turn. Listened for in the CAPTURE phase and
  // stopped there, so a Modal underneath doesn't also close on the Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === "ArrowRight") {
        go(1);
      } else if (e.key === "ArrowLeft") {
        go(-1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!open || typeof document === "undefined") return null;
  const photo = photos[index];
  const many = photos.length > 1;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${label} ${index + 1} of ${photos.length}`}
      data-testid="photo-viewer"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/95 backdrop-blur-sm"
      // React bubbles a portal's events to the component that rendered it (a
      // finance row, a Modal), so every event stops here.
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
        const t = e.touches[0];
        start.current = { x: t.clientX, y: t.clientY, t: Date.now() };
      }}
      onTouchMove={(e) => {
        e.stopPropagation();
        if (!start.current || !many) return;
        const t = e.touches[0];
        const moveX = t.clientX - start.current.x;
        // Follow the finger only while the drag is sideways.
        if (Math.abs(moveX) > Math.abs(t.clientY - start.current.y)) {
          setDx(dragOffset(moveX, index, photos.length));
        }
      }}
      onTouchEnd={(e) => {
        e.stopPropagation();
        const s = start.current;
        start.current = null;
        setDx(0);
        if (!s || !many) return;
        const t = e.changedTouches[0];
        const step = swipeStep(t.clientX - s.x, t.clientY - s.y, Date.now() - s.t, window.innerWidth);
        if (step !== 0) go(step);
      }}
    >
      {!loaded.has(photo.id) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <PhotoSpinner className="h-10 w-10 text-white/80" />
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- the bytes come
          from an authed API route, not a static asset */}
      <img
        key={photo.id}
        ref={(el) => {
          // Already in the cache: no load event will come.
          if (el && el.complete && el.naturalWidth > 0 && !loaded.has(photo.id)) markLoaded(photo.id);
        }}
        onLoad={() => markLoaded(photo.id)}
        onError={() => markLoaded(photo.id)}
        src={`/api/photos/${photo.id}`}
        alt={photo.caption ?? label}
        onClick={(e) => e.stopPropagation()}
        draggable={false}
        style={{
          transform: `translateX(${dx}px)`,
          transition: dx === 0 ? "transform 200ms ease-out, opacity 300ms ease-out" : "opacity 300ms ease-out",
          opacity: loaded.has(photo.id) ? 1 : 0,
        }}
        className="max-h-full max-w-full select-none object-contain"
      />

      <button
        type="button"
        aria-label="Close photo"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="absolute right-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/15
          text-xl text-white backdrop-blur transition-[background-color,scale] duration-150 ease-out
          hover:bg-white/25 active:scale-95"
        style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        ✕
      </button>

      {many && (
        <>
          <div
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full bg-white/15 px-3 py-1 text-sm text-white backdrop-blur"
            style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
          >
            {index + 1} / {photos.length}
          </div>
          {/* Side buttons for a mouse; on a touch screen the swipe does it. */}
          {index > 0 && (
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.stopPropagation();
                go(-1);
              }}
              className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/25 pointer-fine:flex"
            >
              ‹
            </button>
          )}
          {index < photos.length - 1 && (
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.stopPropagation();
                go(1);
              }}
              className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/25 pointer-fine:flex"
            >
              ›
            </button>
          )}
        </>
      )}
    </div>,
    document.body
  );
}
