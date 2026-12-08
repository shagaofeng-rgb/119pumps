"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function AutoRefresh() {
  const router = useRouter();
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 12000);
    return () => window.clearInterval(timer);
  }, [enabled, router]);
  return <label className="ops-check"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />每 12 秒刷新</label>;
}
