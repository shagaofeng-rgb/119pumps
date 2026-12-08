import "server-only";
import { createSign } from "node:crypto";
import { canonicalSiteOrigin } from "@/config/site";
import { AdminError, type AdminAccess } from "./access";
import { publicSiteSlug } from "./config.mjs";
import { adminDb, takeLimit } from "./db";
import { dateRange, type Filters } from "./filters";
import { inputText } from "./http";

export type GoogleProvider = "ga4" | "gsc";
type DataRow = { name: string; first: number; second: number; third?: number };
type Inspection = { url: string; verdict: string; coverage: string; crawl: string; canonical: string };
type Report = { range?: [string, string]; rows?: DataRow[]; keywords?: DataRow[]; pages?: DataRow[]; active?: number; inspection?: Inspection };
type GoogleRow = { property: string; provider: GoogleProvider; report_key: string; data: Report; synced_at: Date; attempted_at: Date; data_through: string | null; error_code: string | null };
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const scopes = { gsc: "https://www.googleapis.com/auth/webmasters.readonly", ga4: "https://www.googleapis.com/auth/analytics.readonly" };

function settings(site: string, provider: GoogleProvider) {
  if (site !== publicSiteSlug) return;
  const raw = process.env.ADMIN_GOOGLE_CREDENTIALS?.trim();
  const property = (provider === "ga4" ? process.env.ADMIN_GA4_PROPERTY : process.env.ADMIN_GSC_PROPERTY)?.trim();
  if (!raw || !property || (provider === "ga4" ? !/^\d{4,20}$/.test(property) : !["sc-domain:119pumps.com", canonicalSiteOrigin + "/"].includes(property))) return;
  try {
    const credential = JSON.parse(raw) as { type?: string; client_email?: string; private_key?: string };
    if (credential.type !== "service_account" || !credential.client_email || !credential.private_key) return;
    return { property, email: credential.client_email, privateKey: credential.private_key };
  } catch { return; }
}

class GoogleError extends Error {
  constructor(public code: string) { super(code); }
}

function statusCode(status: number) {
  if (status === 429) return "QUOTA";
  if (status === 403) return "ACCESS_DENIED";
  if (status === 401 || status === 400) return "AUTH_OR_REQUEST";
  return "UPSTREAM";
}

async function serviceToken(config: NonNullable<ReturnType<typeof settings>>, scope: string) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = [encode({ alg: "RS256", typ: "JWT" }), encode({ iss: config.email, scope, aud: tokenEndpoint, iat: now, exp: now + 300 })].join(".");
  const signature = createSign("RSA-SHA256").update(signed).sign(config.privateKey, "base64url");
  const response = await fetch(tokenEndpoint, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signed + "." + signature }),
  });
  if (!response.ok) throw new GoogleError(response.status === 429 ? "QUOTA" : "CREDENTIALS_REJECTED");
  const result = await response.json() as { access_token?: string };
  if (!result.access_token) throw new GoogleError("CREDENTIALS_REJECTED");
  return result.access_token;
}

async function googlePost<T>(url: string, token: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new GoogleError(statusCode(response.status));
  return await response.json() as T;
}

type GscResponse = { rows?: { keys: string[]; clicks: number; impressions: number; position: number }[] };
type GaResponse = { rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] };
const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;

async function gscReport(property: string, token: string, start: string, end: string): Promise<Report> {
  const endpoint = "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(property) + "/searchAnalytics/query";
  const get = async (dimension: string, limit: number) => {
    const result = await googlePost<GscResponse>(endpoint, token, { startDate: start, endDate: end,
      dimensions: [dimension], rowLimit: limit, type: "web", dataState: "final" });
    return (result.rows ?? []).map((row) => ({ name: row.keys[0].slice(0, 350), first: number(row.clicks),
      second: number(row.impressions), third: number(row.position) }));
  };
  const [rows, keywords, pages] = await Promise.all([get("date", 370), get("query", 40), get("page", 40)]);
  return { range: [start, end], rows: rows.sort((a, b) => a.name.localeCompare(b.name)), keywords, pages };
}

async function gaReport(property: string, token: string, start: string, end: string): Promise<Report> {
  const endpoint = "https://analyticsdata.googleapis.com/v1beta/properties/" + property;
  const [history, realtime] = await Promise.all([
    googlePost<GaResponse>(endpoint + ":runReport", token, {
      dateRanges: [{ startDate: start, endDate: end }], dimensions: [{ name: "date" }],
      metrics: [{ name: "sessions" }, { name: "screenPageViews" }], limit: 370, orderBys: [{ dimension: { dimensionName: "date" } }],
    }),
    googlePost<GaResponse>(endpoint + ":runRealtimeReport", token, { metrics: [{ name: "activeUsers" }] }),
  ]);
  return {
    range: [start, end], active: number(realtime.rows?.[0]?.metricValues?.[0]?.value),
    rows: (history.rows ?? []).map((row) => ({ name: (row.dimensionValues?.[0]?.value ?? "").replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3"),
      first: number(row.metricValues?.[0]?.value), second: number(row.metricValues?.[1]?.value) })).filter((row) => row.name),
  };
}

async function inspect(token: string, property: string, url: string): Promise<Report> {
  const data = await googlePost<{ inspectionResult?: { indexStatusResult?: Record<string, string> } }>(
    "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", token, { siteUrl: property, inspectionUrl: url, languageCode: "en-US" });
  const index = data.inspectionResult?.indexStatusResult;
  if (!index) throw new GoogleError("NO_INSPECTION_RESULT");
  return { inspection: { url, verdict: index.verdict ?? "", coverage: index.coverageState ?? "",
    crawl: index.lastCrawlTime ?? "", canonical: index.googleCanonical ?? "" } };
}

export async function googleState(site: AdminAccess["site"], provider: GoogleProvider) {
  const [row] = await adminDb()<GoogleRow[]>`select property,provider,report_key,data,synced_at,attempted_at,data_through::text,error_code
    from admin_google_reports where site_id=${site.id} and provider=${provider} and report_key='report'`;
  return { connected: Boolean(settings(site.slug, provider)), row };
}

export async function indexedSamples(site: string) {
  const db = adminDb();
  const [[summary], recent] = await Promise.all([
    db<{ checked: number; indexed: number; failed: number }[]>`select
      count(*) filter (where data ? 'inspection')::int as checked,
      count(*) filter (where data->'inspection'->>'verdict'='PASS')::int as indexed,
      count(*) filter (where error_code is not null)::int as failed
      from admin_google_reports where site_id=${site} and provider='gsc' and report_key like 'inspect:%'`,
    db<GoogleRow[]>`select property,provider,report_key,data,synced_at,attempted_at,data_through::text,error_code
      from admin_google_reports where site_id=${site} and provider='gsc' and report_key like 'inspect:%'
      order by attempted_at desc,report_key limit 20`,
  ]);
  return { ...summary, recent };
}

export async function syncGoogle(access: AdminAccess, provider: GoogleProvider, params: Filters, inspectUrl?: string) {
  const config = settings(access.site.slug, provider);
  if (!config) throw new AdminError(409, "GOOGLE_NOT_CONFIGURED", "请先在服务端配置已授权的 Google 属性。");
  let url = "";
  if (inspectUrl) {
    try {
      const parsed = new URL(inputText(inspectUrl, 500, true), canonicalSiteOrigin);
      if (parsed.origin !== canonicalSiteOrigin || parsed.search || parsed.hash || /\/(admin|login|api)(\/|$)/.test(parsed.pathname)) throw new Error();
      url = parsed.toString();
    } catch { throw new AdminError(400, "INVALID_INSPECTION_URL", "请填写当前官网的规范 URL。"); }
  }
  if (!await takeLimit(`google-${url ? "inspect" : "sync"}:${access.site.id}:${provider}`, url ? 8 : 2, url ? 3600 : 600)) {
    throw new AdminError(429, "SYNC_RATE_LIMIT", "同步请求过于频繁，请稍后再试。");
  }
  const key = url ? `inspect:${url}` : "report";
  const db = adminDb();
  const range = dateRange(params, access.site.timezone);
  let data: Report;
  try {
    const token = await serviceToken(config, scopes[provider]);
    data = url ? await inspect(token, config.property, url) :
      await (provider === "gsc" ? gscReport : gaReport)(config.property, token, range.start, range.end);
  } catch (error) {
    const code = error instanceof GoogleError ? error.code : "TRANSPORT";
    await db`insert into admin_google_reports (site_id,provider,property,report_key,data,error_code)
      values (${access.site.id},${provider},${config.property},${key},'{}'::jsonb,${code})
      on conflict (site_id,provider,report_key) do update set error_code=excluded.error_code,attempted_at=now()`;
    throw new AdminError(code === "QUOTA" ? 429 : 502, code, code === "QUOTA" ? "Google 配额暂时不足，请稍后重试。"
      : code === "CREDENTIALS_REJECTED" || code === "ACCESS_DENIED" ? "Google 凭据无效或没有该属性的权限。" : "Google 同步失败。已有报表可继续查看。");
  }
  await db.begin(async (tx) => {
    await tx`insert into admin_google_reports (site_id,provider,property,report_key,data,data_through)
      values (${access.site.id},${provider},${config.property},${key},${tx.json(data)},${data.rows?.at(-1)?.name || null}::text::date)
      on conflict (site_id,provider,report_key) do update set property=excluded.property,data=excluded.data,
        data_through=excluded.data_through,synced_at=now(),attempted_at=now(),error_code=null`;
    await tx`insert into admin_audit (site_id,actor_id,action,target)
      values (${access.site.id},${access.identity.user.id},${provider + (url ? ".inspected" : ".synced")},${url || config.property})`;
  });
  return { synced: true };
}
