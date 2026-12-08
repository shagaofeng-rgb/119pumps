import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { enforceSite, identifyAdmin, AdminError } from "@/lib/admin/access";
import { authSettings } from "@/lib/admin/config.mjs";
import { LoginForm } from "@/components/admin/LoginForm";
import "../admin/admin.css";

export const metadata: Metadata = { title: "登录｜119pumps", robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const token = typeof params.token === "string" && /^[a-zA-Z0-9_-]{12,140}$/.test(params.token) ? params.token : undefined;
  let ready = Boolean(authSettings());
  const identity = ready ? await identifyAdmin().catch(() => { ready = false; return null; }) : null;
  let mode: "login" | "reset" | "forgot" | "enroll" | "fresh" = params.view === "reset" ? token ? "reset" : "forgot" : "login";
  if (identity && mode === "login" && identity.sites.length) {
    try {
      enforceSite(identity, typeof params.site === "string" ? params.site : undefined);
    } catch (error) {
      if (!(error instanceof AdminError)) throw error;
      if (error.code === "MFA_REQUIRED") mode = identity.user.twoFactorEnabled ? "fresh" : "enroll";
    }
    if (mode === "login") redirect("/admin/dashboard");
  }
  return <main className="ops ops-login" lang="zh-CN">
    <div className="ops-login-brand" aria-label="119pumps 官网运营后台">
      <Link href="/" className="ops-brand"><span>119</span>119PUMPS</Link>
      <div className="ops-login-intro"><h2>官网运营工作台</h2><p>产品、内容、访客和询盘集中管理。</p></div>
    </div>
    <div className="ops-login-main"><LoginForm initial={mode} ready={ready} resetToken={token} /></div>
  </main>;
}
