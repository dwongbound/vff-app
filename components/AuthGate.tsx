"use client";
// Gates the whole app behind a confirmed, valid login so a logged-out (or
// "ghost") session never flashes the navbar/page before the redirect.
//
// Two cases it closes:
//   • unauthenticated — proxy.ts already redirects at the edge, but if a
//     client somehow reaches a protected page with no session we push to
//     /login and show the splash instead of chrome.
//   • ghost session — a NextAuth JWT stays valid even after its user row
//     disappears (account deleted, or a dev reseed rebuilt the table with new
//     ids). proxy.ts only inspects the token, so it lets the request through.
//     We probe /api/me once: a 401 means the token's user is gone → sign out.
//
// Providers mounts once for the whole app, so this gates only the first load —
// later client navigations keep `verified` and render instantly.
import { usePathname, useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { usePageLoading } from "@/components/LoadingProvider";
import { useMe } from "@/components/MeProvider";
import { forgetOfflineDataOnSignOut } from "@/lib/serviceWorker";

function isPublicPath(pathname: string): boolean {
  return pathname === "/login" || pathname.startsWith("/login/");
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status } = useSession();
  const { refreshMe } = useMe();
  const isPublic = isPublicPath(pathname);
  const signedIn = !isPublic && status !== "unauthenticated";
  // Flips true once /api/me confirms the session's user still exists.
  const [verified, setVerified] = useState(false);

  // Hold the SHARED splash rather than rendering one of our own. Two separate
  // <LoadingScreen>s — ours and the provider's — meant the boot showed one
  // splash, swapped it for an identical one (restarting the animation), and
  // only then revealed the page.
  const blocking = !isPublic && (!verified || status === "unauthenticated");
  usePageLoading(blocking);

  useEffect(() => {
    // Asked straight away rather than after /api/auth/session has answered:
    // proxy.ts only serves this page to somebody holding a session, so waiting
    // to be told so again just put one round trip in front of another.
    if (!signedIn) return;
    let cancelled = false;
    refreshMe()
      .then(({ status: httpStatus }) => {
        if (cancelled) return;
        if (httpStatus === 401) {
          // Token's user is gone — clear the cookie and send to /login.
          void forgetOfflineDataOnSignOut().then(() =>
            signOut({ callbackUrl: "/login" })
          );
          return;
        }
        setVerified(true);
      })
      .catch(() => {
        // Network hiccup — don't trap the user on the splash; a real ghost
        // still 401s on the next load.
        if (!cancelled) setVerified(true);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, refreshMe]);

  // Belt-and-suspenders for the no-session case (proxy.ts handles it at the
  // edge, but if we ever get here client-side, redirect rather than render).
  useEffect(() => {
    if (!isPublic && status === "unauthenticated") {
      router.replace("/login");
    }
  }, [status, isPublic, router]);

  if (isPublic) return <>{children}</>;

  // Render nothing until we're sure of a valid, logged-in user — the shared
  // overlay is already covering the screen (see `blocking` above). Once
  // verified we keep rendering through transient "loading" states — e.g. a
  // session update() after a profile save — so the page doesn't remount and
  // lose in-page state.
  if (blocking) return null;

  return <>{children}</>;
}
