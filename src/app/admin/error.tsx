"use client";

export default function AdminErrorPage({ reset }: { reset: () => void }) {
  return <main className="ops-standalone"><h1>工作台暂不可用</h1><p className="ops-muted">数据服务连接中断，请稍后重试。</p>
    <button className="ops-primary" type="button" onClick={reset}>重试</button></main>;
}
