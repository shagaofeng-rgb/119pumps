import { authPath, authSettings, resetMailSettings } from "@/lib/admin/config.mjs";
import { getAdminAuth } from "@/lib/admin/access";
import { adminDb, apiError, headerIp, privateKey, takeLimit } from "@/lib/admin/db";
import { boundedJson, failureResponse } from "@/lib/admin/http";

const readable = new Set(["/get-session", "/list-sessions"]);
const writable = new Set([
  "/sign-in/email", "/sign-in/username", "/sign-out", "/revoke-session", "/revoke-other-sessions",
  "/change-password", "/request-password-reset", "/reset-password",
  "/two-factor/enable", "/two-factor/verify-totp", "/two-factor/verify-backup-code",
]);

async function handle(request: Request) {
  const settings = authSettings();
  const auth = getAdminAuth();
  if (!settings || !auth) return apiError("AUTH_UNAVAILABLE", "后台登录尚未配置。", 503);
  const path = new URL(request.url).pathname.slice(authPath.length);
  if (request.method === "GET" ? !readable.has(path) && !/^\/reset-password\/[a-zA-Z0-9_-]+$/.test(path) : !writable.has(path)) {
    return apiError("NOT_FOUND", "没有找到该接口。", 404);
  }
  if (request.method === "POST" && request.headers.get("origin") !== settings.origin) {
    return apiError("ORIGIN_DENIED", "请从后台登录页发起请求。", 403);
  }
  if (path === "/request-password-reset" && !resetMailSettings()) {
    return apiError("MAIL_UNAVAILABLE", "重置邮件尚未配置，请联系站点管理员。", 503);
  }
  try {
    const login = path === "/sign-in/email" || path === "/sign-in/username";
    let loginKey: string | undefined;
    if (login || path === "/request-password-reset") {
      const body = await boundedJson(request.clone(), 4096);
      const identifier = body.email ?? body.username;
      if (typeof identifier !== "string" || identifier.length > 254) return apiError("INVALID_REQUEST", "登录信息格式错误。", 400);
      const ip = headerIp(request.headers);
      const purpose = login ? "login" : "reset";
      loginKey = privateKey(identifier.trim().toLowerCase(), settings.secret);
      const [account, source] = await Promise.all([
        takeLimit(`${purpose}:${loginKey}`, login ? 12 : 4, 15 * 60),
        takeLimit(`${purpose}-ip:${privateKey(ip, settings.secret)}`, login ? 45 : 12, 15 * 60),
      ]);
      if (!account || !source) return apiError("LIMIT_EXCEEDED", "尝试次数过多，请稍后再试。", 429);
    }
    if (path === "/reset-password" || path === "/change-password") {
      const body = await boundedJson(request.clone(), 4096);
      if (typeof body.newPassword !== "string" || body.newPassword.length < 12 || body.newPassword.length > 128) {
        return apiError("INVALID_PASSWORD", "新密码须为 12–128 个字符。", 400);
      }
    }
    const response = await auth.handler(request);
    if (login && loginKey) {
      await adminDb()`insert into admin_audit (action,target) values (${response.ok ? "login.password_accepted" : "login.failed"}, ${loginKey})`;
    }
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) { return failureResponse(error); }
}

export const GET = handle;
export const POST = handle;
