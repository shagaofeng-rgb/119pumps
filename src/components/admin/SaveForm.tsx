"use client";

import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

const subscribe = () => () => {};
const onClient = () => true;
const onServer = () => false;

export function SaveForm({ endpoint, children, method = "POST", next, multipart = false }: {
  endpoint: string; children: ReactNode; method?: string; next?: string; multipart?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const ready = useSyncExternalStore(subscribe, onClient, onServer);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const form = new FormData(event.currentTarget, button);
    if (button instanceof HTMLButtonElement && button.dataset.confirm && !window.confirm(button.dataset.confirm)) return;
    setPending(true);
    setFeedback(undefined);
    try {
      const response = await fetch(endpoint, {
        method, headers: multipart ? undefined : { "Content-Type": "application/json" },
        body: multipart ? form : JSON.stringify(Object.fromEntries(form)),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setFeedback({ text: typeof data.message === "string" ? data.message : "操作未完成，请重试。", failed: true });
        return;
      }
      setFeedback({ text: "已保存。", failed: false });
      if (next) router.push(next);
      router.refresh();
    } catch {
      setFeedback({ text: "网络连接中断，请重试。", failed: true });
    } finally { setPending(false); }
  }
  return <form className="ops-form" onSubmit={submit} method="post" action={endpoint}>
    <fieldset className="ops-form" disabled={pending || !ready}>{children}</fieldset>
    <div aria-live="polite">{pending ? "处理中…" : feedback && <p className="ops-notice" role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>}</div>
  </form>;
}
