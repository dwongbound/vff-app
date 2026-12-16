"use client";
// A photo that shows a circular spinner in its own box while the bytes are
// on their way, then fades in once they land (Dylan, 2026-12-16). Used by
// every photo from /api/photos: squawk, flight and finance thumbnails, and
// the full-screen viewer.
import { ImgHTMLAttributes, useState } from "react";

/** The spinner on its own: a ring with a gap, turning. */
export function PhotoSpinner({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      data-testid="photo-spinner"
      className={`h-6 w-6 animate-spin ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="9" className="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" />
    </svg>
  );
}

/**
 * An <img> that starts transparent over a spinner and fades in on load. The
 * box (`boxClassName`) is what holds the spinner, so give it the photo's size.
 * A failed load drops the spinner too, leaving the browser's own broken mark.
 */
export default function LoadingImage({
  boxClassName = "",
  spinnerClassName = "text-gray-400",
  className = "",
  onLoad,
  onError,
  alt,
  ...img
}: ImgHTMLAttributes<HTMLImageElement> & { boxClassName?: string; spinnerClassName?: string }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  return (
    <span className={`relative block ${boxClassName}`}>
      {state === "loading" && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <PhotoSpinner className={spinnerClassName} />
        </span>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- the bytes come
          from an authed API route, not a static asset */}
      <img
        {...img}
        alt={alt}
        // A cached photo can finish before React attaches onLoad (on
        // hydration), so a ref checks for one that's already complete.
        ref={(el) => {
          if (el && el.complete && el.naturalWidth > 0 && state === "loading") setState("loaded");
        }}
        onLoad={(e) => {
          setState("loaded");
          onLoad?.(e);
        }}
        onError={(e) => {
          setState("failed");
          onError?.(e);
        }}
        className={`transition-opacity duration-300 ease-out ${
          state === "loading" ? "opacity-0" : "opacity-100"
        } ${className}`}
      />
    </span>
  );
}
