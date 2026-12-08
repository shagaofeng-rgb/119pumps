"use client";

import { useEffect, useState, type FormEvent } from "react";

type Mode = "login" | "challenge" | "enroll" | "verify" | "backup" | "recovery" | "forgot" | "reset" | "fresh";

async function authCall(path: string, body: Record<string, string | boolean> = {}) {
  const response = await fetch("/api/v1/auth" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

export function LoginForm({ initial, resetToken, ready }: { initial: Mode; resetToken?: string; ready: boolean }) {
  const [mode, setMode] = useState(initial);
  const [username, setUsername] = useState("");
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [factor, setFactor] = useState<{ secret: string; uri: string; recovery: string[] }>();

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const saved = localStorage.getItem("pumps-admin-username");
      if (saved) { setUsername(saved); setRemember(true); }
      setHydrated(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function change(next: Mode) {
    setMode(next);
    setShow(false);
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !ready) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const code = String(form.get("code") ?? "").trim();
    setMessage("");
    setPending(true);
    try {
      if (mode === "fresh" || mode === "recovery") {
        const { response } = await authCall("/sign-out");
        if (!response.ok) throw new Error("无法结束当前会话，请重试。");
        window.location.replace("/login");
        return;
      }
      if (mode === "login") {
        const id = username.trim().toLowerCase();
        const email = id.includes("@");
        const { response, data } = await authCall(email ? "/sign-in/email" : "/sign-in/username", {
          [email ? "email" : "username"]: id, password,
        });
        if (response.status === 429) throw new Error("尝试次数过多，请稍后再试。");
        if (response.status >= 500) throw new Error("登录服务暂不可用，请稍后再试。");
        if (!response.ok) throw new Error("用户名、邮箱或密码有误。");
        if (remember) localStorage.setItem("pumps-admin-username", id);
        else localStorage.removeItem("pumps-admin-username");
        if (data.twoFactorRedirect === true) change("challenge");
        else window.location.replace("/admin");
        return;
      }
      if (mode === "enroll") {
        const { response, data } = await authCall("/two-factor/enable", { password });
        if (!response.ok || typeof data.totpURI !== "string" || !data.totpURI.startsWith("otpauth://")) {
          throw new Error("无法开始验证设置。请检查当前密码。");
        }
        const uri = new URL(data.totpURI);
        setFactor({ secret: uri.searchParams.get("secret") ?? "", uri: data.totpURI,
          recovery: Array.isArray(data.backupCodes) ? data.backupCodes : [] });
        change("verify");
        return;
      }
      if (mode === "verify" || mode === "challenge" || mode === "backup") {
        const { response } = await authCall(mode === "backup" ? "/two-factor/verify-backup-code" : "/two-factor/verify-totp", { code });
        if (!response.ok) throw new Error(response.status === 429 ? "尝试次数过多，请稍后再试。" : "验证码无效或已过期。");
        if (mode === "verify") change("recovery");
        else window.location.replace("/admin");
        return;
      }
      if (mode === "forgot") {
        const { response } = await authCall("/request-password-reset", {
          email: String(form.get("email") ?? "").trim(), redirectTo: window.location.origin + "/login?view=reset",
        });
        if (response.status === 503) throw new Error("重置邮件尚未配置，请联系站点管理员。");
        if (!response.ok) throw new Error("现在无法处理重置请求，请稍后再试。");
        setMessage("如果该邮箱属于后台账号，您将收到重置链接。");
        return;
      }
      const { response } = await authCall("/reset-password", { token: resetToken ?? "", newPassword: password });
      if (!response.ok) throw new Error("链接无效或已过期，请重新申请。");
      change("login");
      setMessage("密码已更新，请重新登录。");
    } catch (error) {
      setMessage(error instanceof Error && error.name === "Error" ? error.message : "请求失败，请检查网络后重试。");
    } finally {
      setPending(false);
    }
  }

  const headings: Record<Mode, [string, string]> = {
    login: ["登录工作台", "使用已获授权的账号管理官网。"],
    challenge: ["两步验证", "输入验证器里当前的 6 位验证码。"],
    backup: ["使用恢复码", "输入一个尚未使用的恢复码。"],
    enroll: ["设置两步验证", "为管理员账号绑定验证器。"],
    verify: ["验证设置", "在验证器中添加账号，再输入当前验证码。"],
    recovery: ["保存恢复码", "将这些一次性恢复码保存在安全的地方，然后重新登录。"],
    forgot: ["重置密码", "输入后台账号绑定的邮箱。"],
    reset: ["设置新密码", "使用至少 12 个字符的新密码。"],
    fresh: ["重新验证", "请重新登录并完成两步验证。"],
  };
  const [title, description] = headings[mode];
  const wantsPassword = mode === "login" || mode === "enroll" || mode === "reset";
  const wantsCode = mode === "challenge" || mode === "verify" || mode === "backup";
  const submitText = mode === "login" ? "登录" : mode === "forgot" ? "发送重置链接" : mode === "reset" ? "更新密码"
    : mode === "enroll" ? "下一步" : mode === "recovery" || mode === "fresh" ? "重新登录" : "验证";
  return <section className="ops-login-card">
    <div className="ops-login-mark" aria-hidden="true">119</div>
    <h1>{title}</h1><p className="ops-muted">{description}</p>
    {ready ? <form onSubmit={submit} method="post" className="ops-form" key={mode}>
      <noscript><p className="ops-notice">请启用 JavaScript 后登录。</p></noscript>
      {mode === "login" && <label>用户名或邮箱<input name="identifier" autoComplete="username" required maxLength={254}
        value={username} onChange={(event) => setUsername(event.target.value)} /></label>}
      {mode === "forgot" && <label>邮箱<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>}
      {wantsPassword && <div className="ops-password-field"><label htmlFor="admin-password">{mode === "reset" ? "新密码" : "密码"}</label>
        <span className="ops-password"><input id="admin-password" name="password" type={show ? "text" : "password"} required
          autoComplete={mode === "reset" ? "new-password" : "current-password"} minLength={mode === "reset" ? 12 : 6} maxLength={128} />
          <button className="ops-text-button" type="button" onClick={() => setShow(!show)} aria-pressed={show}>{show ? "隐藏" : "显示"}</button>
        </span>
      </div>}
      {mode === "verify" && factor && <div className="ops-notice">
        <label>验证器设置密钥<input value={factor.secret} readOnly spellCheck={false} /></label>
        <a href={factor.uri}>在验证器中打开</a>
      </div>}
      {wantsCode && <label>{mode === "backup" ? "恢复码" : "验证码"}<input name="code"
        inputMode={mode === "backup" ? "text" : "numeric"} autoComplete="one-time-code" required minLength={6}
        maxLength={mode === "backup" ? 40 : 6} pattern={mode === "backup" ? undefined : "[0-9]{6}"} /></label>}
      {mode === "recovery" && factor && <ul className="ops-recovery">{factor.recovery.map((code) => <li key={code}><code>{code}</code></li>)}</ul>}
      {mode === "login" && <div className="ops-form-row"><label className="ops-check">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />记住用户名
      </label><button className="ops-text-button" type="button" onClick={() => change("forgot")}>忘记密码</button></div>}
      {message && <p className="ops-notice" role="status">{message}</p>}
      <button className="ops-primary" type="submit" disabled={pending || !hydrated}>{pending ? "处理中…" : submitText}</button>
      {mode === "challenge" && <button className="ops-text-button" type="button" onClick={() => change("backup")}>使用恢复码</button>}
      {(mode === "forgot" || mode === "backup") && <button className="ops-text-button" type="button" onClick={() => change(mode === "backup" ? "challenge" : "login")}>返回</button>}
    </form> : <p className="ops-notice" role="status">后台登录服务尚未就绪，请联系站点管理员。</p>}
  </section>;
}
