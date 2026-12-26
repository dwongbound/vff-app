"use client";
// The Finances page's one-line refusal, in red.

export default function ErrorLine({ message }: { message: string }) {
  return (
    <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
      {message}
    </p>
  );
}
