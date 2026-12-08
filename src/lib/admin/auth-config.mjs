import { betterAuth } from "better-auth";
import { twoFactor, username } from "better-auth/plugins";
import pg from "pg";
import { authPath, resetMailSettings } from "./config.mjs";

/** @param {{ connection: string, secret: string, origin: string, local: boolean }} settings */
export function makeAdminAuth(settings, createAccount = false) {
  const pool = new pg.Pool({
    connectionString: settings.connection,
    max: 3,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 15000,
    ...(settings.local ? {} : { ssl: { rejectUnauthorized: true } }),
  });
  const resetMail = resetMailSettings();
  const auth = betterAuth({
    appName: "119pumps",
    baseURL: settings.origin,
    basePath: authPath,
    secret: settings.secret,
    database: pool,
    user: { modelName: "admin_auth_users" },
    account: { modelName: "admin_auth_accounts", accountLinking: { enabled: false } },
    verification: { modelName: "admin_auth_verifications" },
    session: {
      modelName: "admin_auth_sessions",
      expiresIn: 60 * 60 * 8,
      updateAge: 60 * 60 * 2,
      additionalFields: { mfaVerified: { type: "boolean", defaultValue: false, input: false } },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: !createAccount,
      autoSignIn: false,
      minPasswordLength: 6,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 900,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: resetMail ? async ({ user, url }) => {
        try {
          const response = await fetch("https://api.resend.com/emails", {
            method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(7000),
            headers: { Authorization: `Bearer ${resetMail.key}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: resetMail.from, to: [user.email], subject: "119pumps 管理后台密码重置",
              text: `请在 15 分钟内使用这个链接重置密码：\n${url}\n如未申请重置，可忽略此邮件。`,
            }),
          });
          if (!response.ok) console.error("Admin reset mail provider rejected request", response.status);
        } catch {
          console.error("Admin reset mail could not be sent");
        }
      } : undefined,
    },
    advanced: {
      cookiePrefix: "pumps-admin",
      useSecureCookies: !settings.local,
      ipAddress: { ipAddressHeaders: [settings.local ? "x-unused-local-client-ip" : "x-vercel-forwarded-for"] },
    },
    rateLimit: {
      enabled: true,
      modelName: "admin_auth_rate_limits",
      storage: "database",
      window: 60,
      max: 80,
      customRules: { "/sign-in/email": { window: 60, max: 10 }, "/sign-in/username": { window: 60, max: 10 } },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => ({
            data: { ...session, mfaVerified: ctx?.path === "/two-factor/verify-totp" || ctx?.path === "/two-factor/verify-backup-code" },
          }),
        },
      },
    },
    plugins: [username(), twoFactor({ issuer: "119pumps", twoFactorTable: "admin_auth_factors" })],
    telemetry: { enabled: false },
    logger: { level: "warn", log: () => {} },
  });
  return { auth, pool };
}
