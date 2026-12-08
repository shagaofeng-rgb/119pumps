"use client";

import { useState } from "react";

export function AdminAccount({ sessions = false }: { sessions?: boolean }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function act() {
    setPending(true);
    try {
      const response = await fetch("/api/v1/auth/" + (sessions ? "revoke-other-sessions" : "sign-out"), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!response.ok) throw new Error();
      if (sessions) setMessage("已撤销其他设备上的会话。");
      else window.location.replace("/login");
    } catch {
      setMessage("操作未完成，请重试。");
    } finally { setPending(false); }
  }
  return <div className="ops-account-action">
    <button className={sessions ? "ops-button" : "ops-text-button"} type="button" onClick={act} disabled={pending}>
      {pending ? "处理中…" : sessions ? "退出其他设备" : "退出登录"}
    </button>
    {message && <p role="status">{message}</p>}
  </div>;
}
