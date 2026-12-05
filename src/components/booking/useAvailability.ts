"use client";

import { useEffect, useState } from "react";
import { getAvailabilityAction } from "@/app/s/[host]/actions";
import type { AvailabilityQueryInput, AvailabilityResult } from "@/lib/booking-contract";

interface Loaded {
  key: string;
  data?: AvailabilityResult;
  failed?: boolean;
}

/**
 * Fetches availability for `query` (null = don't fetch). Every mount and every
 * retry asks the server again, so data is never stale after a conflict.
 */
export function useAvailability(query: AvailabilityQueryInput | null) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const queryJson = query ? JSON.stringify(query) : null;
  const key = queryJson ? `${attempt}|${queryJson}` : null;

  useEffect(() => {
    if (!key) return;
    let live = true;
    const q = JSON.parse(key.slice(key.indexOf("|") + 1)) as AvailabilityQueryInput;
    getAvailabilityAction(q).then(
      (data) => {
        if (live) setLoaded({ key, data });
      },
      () => {
        if (live) setLoaded({ key, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [key]);

  const current = loaded && loaded.key === key ? loaded : null;
  return {
    data: current?.data,
    failed: Boolean(current?.failed),
    loading: key !== null && current === null,
    retry: () => setAttempt((a) => a + 1),
  };
}
