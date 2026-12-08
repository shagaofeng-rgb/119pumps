import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import postgres from "postgres";
import { databaseUrl } from "./config.mjs";

let connection: ReturnType<typeof postgres> | undefined;

export function adminDb() {
  const url = databaseUrl();
  if (!url) throw new Error("Database not configured");
  connection ??= postgres(url, {
    max: 3, prepare: false, idle_timeout: 15, connect_timeout: 5,
    ...(process.env.VERCEL === "1" ? { ssl: "verify-full" } : {}),
  });
  return connection;
}

export async function takeLimit(key: string, max: number, seconds: number) {
  const [row] = await adminDb()<{ hits: number }[]>`
    insert into admin_limits (key,hits,expires_at)
    values (${key}, 1, now() + ${seconds} * interval '1 second')
    on conflict (key) do update set
      hits = case when admin_limits.expires_at <= now() then 1 else admin_limits.hits + 1 end,
      expires_at = case when admin_limits.expires_at <= now() then excluded.expires_at else admin_limits.expires_at end
    returning hits
  `;
  return row.hits <= max;
}

export function privateKey(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function apiError(code: string, message: string, status: number) {
  return Response.json({ code, message, request_id: randomUUID() }, { status, headers: { "Cache-Control": "no-store" } });
}

export function apiData(data: unknown, status = 200) {
  return Response.json({ data }, { status, headers: { "Cache-Control": "no-store" } });
}

export function headerIp(headers: Headers) {
  return process.env.VERCEL === "1" ? (headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "unknown") : "local";
}
