"use client";

import { useState } from "react";

export function CopyPath({ path }: { path: string }) {
  const [state, setState] = useState("");
  return <div><code>{path}</code>{" "}<button type="button" className="ops-text-button" onClick={async () => {
    try { await navigator.clipboard.writeText(path); setState("已复制"); } catch { setState("请手动复制路径"); }
  }}>复制</button><span role="status">{state}</span></div>;
}
