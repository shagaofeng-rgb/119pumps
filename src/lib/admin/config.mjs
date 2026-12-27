export const publicSiteSlug = "119pumps";
export const authPath = "/api/v1/auth";
const loopbackHosts = ["127.0.0.1", "localhost", "[::1]"];

export function databaseUrl() {
  return process.env.ADMIN_DATABASE_URL?.trim() || process.env.INQUIRY_DATABASE_URL?.trim() || "";
}

export function authSettings() {
  const connection = databaseUrl();
  const secret = process.env.ADMIN_AUTH_SECRET?.trim();
  const previewUrl = process.env.VERCEL === "1" && process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_URL : undefined;
  const previewOrigin = previewUrl && /^[a-z0-9-]+\.vercel\.app$/i.test(previewUrl) ? `https://${previewUrl}` : undefined;
  const configuredOrigin = process.env.ADMIN_AUTH_ORIGIN?.trim() || previewOrigin;
  if (!connection || !secret || secret.length < 32 || !configuredOrigin) return;
  try {
    const origin = new URL(configuredOrigin);
    const local = loopbackHosts.includes(origin.hostname);
    if ((origin.protocol !== "https:" && !(local && origin.protocol === "http:")) || origin.origin !== configuredOrigin) return;
    const exemptUserId = process.env.ADMIN_LOCAL_MFA_EXEMPT_USER_ID?.trim();
    const database = exemptUserId && local && process.env.NODE_ENV === "development" && process.env.VERCEL !== "1" && URL.canParse(connection)
      ? new URL(connection) : undefined;
    const localMfaExemptUserId = database && loopbackHosts.includes(database.hostname) &&
      !database.searchParams.has("host") && !database.searchParams.has("hostaddr") ? exemptUserId : undefined;
    return { connection, secret, origin: origin.origin, local, localMfaExemptUserId };
  } catch {
    return;
  }
}

/**
 * A password-only account is scoped to one existing site membership.
 * An enrolled authenticator always takes precedence over configuration.
 * @param {{id:string, twoFactorEnabled?:boolean|null}} user
 * @param {{role:string, slug:string, domain:string}} site
 */
export function requiresAdminMfa(user, site) {
  if (site.role !== "site_admin" && site.role !== "super_admin") return false;
  if (user.twoFactorEnabled || !user.id) return true;
  const settings = authSettings();
  if (settings?.localMfaExemptUserId === user.id) return false;
  const passwordOnlyId = process.env.ADMIN_PASSWORD_ONLY_USER_ID?.trim();
  const passwordOnly = process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production" &&
    site.slug === publicSiteSlug && site.role === "site_admin" &&
    settings?.origin === `https://${site.domain}` && passwordOnlyId === user.id;
  return !passwordOnly;
}

export function resetMailSettings() {
  const from = process.env.ADMIN_RESET_MAIL_FROM?.trim();
  const key = process.env.ADMIN_RESET_MAIL_API_KEY?.trim();
  return from && key ? { from, key } : undefined;
}
