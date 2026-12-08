export const publicSiteSlug = "119pumps";
export const authPath = "/api/v1/auth";

export function databaseUrl() {
  return process.env.ADMIN_DATABASE_URL?.trim() || process.env.INQUIRY_DATABASE_URL?.trim() || "";
}

export function authSettings() {
  const connection = databaseUrl();
  const secret = process.env.ADMIN_AUTH_SECRET?.trim();
  const configuredOrigin = process.env.ADMIN_AUTH_ORIGIN?.trim();
  if (!connection || !secret || secret.length < 32 || !configuredOrigin) return;
  try {
    const origin = new URL(configuredOrigin);
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
    if ((origin.protocol !== "https:" && !(local && origin.protocol === "http:")) || origin.origin !== configuredOrigin) return;
    return { connection, secret, origin: origin.origin, local };
  } catch {
    return;
  }
}

export function resetMailSettings() {
  const from = process.env.ADMIN_RESET_MAIL_FROM?.trim();
  const key = process.env.ADMIN_RESET_MAIL_API_KEY?.trim();
  return from && key ? { from, key } : undefined;
}
