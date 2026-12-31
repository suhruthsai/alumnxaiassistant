"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
import { ranges, type RangeKey } from "@/lib/dashboard/ranges.ts";

/** The old numbers stay on screen, slightly faded, until the new ones arrive. */
export function RangePicker({ value }: { value: RangeKey }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <div className="ranges" role="group" aria-label="Date range" data-busy={busy || undefined}>
      {ranges.map((r) => <button key={r.key} aria-pressed={r.key === value} onClick={() => start(() => router.push(`/dashboard?range=${r.key}`))}>{r.label}</button>)}
    </div>
  );
}

/** Keeps the numbers fresh while someone is looking. */
export function Live() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) router.refresh(); }, 30_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
