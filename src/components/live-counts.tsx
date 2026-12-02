"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { NavCounts } from "./app-nav";

/**
 * Keeps the member area current without a reload: while the tab is visible it
 * asks for the navigation counts every so often (and as soon as you come back
 * to the tab). When anything has changed it refreshes the page's server data,
 * which updates the badges, the conversation list and the dashboard together.
 * Client state — such as a half-typed message — is kept.
 */
export function LiveCounts({ counts, intervalMs }: { counts: NavCounts; intervalMs: number }) {
  const router = useRouter();
  const shown = useRef(JSON.stringify(counts));

  useEffect(() => {
    shown.current = JSON.stringify(counts);
  }, [counts]);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const check = async () => {
      if (stopped || busy || document.hidden) return;
      busy = true;
      try {
        const res = await fetch("/api/unread", { cache: "no-store" });
        if (res.status === 401) {
          stopped = true;
          return;
        }
        if (!res.ok) return;
        const { counts: latest } = (await res.json()) as { counts: NavCounts };
        if (!stopped && JSON.stringify(latest) !== shown.current) {
          shown.current = JSON.stringify(latest);
          router.refresh();
        }
      } catch {
        /* offline for a moment — try again next time */
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(check, intervalMs);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs, router]);

  return null;
}
