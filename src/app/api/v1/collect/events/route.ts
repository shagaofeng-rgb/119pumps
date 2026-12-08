import { AdminError } from "@/lib/admin/access";
import { adminDb, apiData, headerIp, privateKey, takeLimit } from "@/lib/admin/db";
import { boundedJson, failureResponse, uuid } from "@/lib/admin/http";
import { authSettings, publicSiteSlug } from "@/lib/admin/config.mjs";
import { attribution, choiceCookie, cleanPagePath, eventTypes } from "@/lib/admin/analytics-fields";
import { NextRequest } from "next/server";

const eventNames = new Set<string>(eventTypes);
const device = (ua: string) => /ipad|tablet/i.test(ua) ? "平板" : /mobile|iphone|android/i.test(ua) ? "手机" : ua ? "桌面" : "未知";
const amount = (input: unknown) => typeof input === "number" && Number.isFinite(input) ? Math.min(120000, Math.max(0, Math.round(input))) : 0;

export async function POST(request: NextRequest) {
  try {
    const settings = authSettings();
    if (!settings || process.env.ADMIN_PUBLIC_ANALYTICS !== "true") return new Response(null, { status: 404 });
    const origin = request.headers.get("origin");
    const hostname = request.headers.get("host");
    if (origin !== settings.origin && origin !== `https://${hostname}`) throw new AdminError(403, "ORIGIN_DENIED", "来源校验失败。");
    if (request.cookies.get(choiceCookie)?.value !== "allow-v1" || request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") {
      throw new AdminError(403, "CONSENT_REQUIRED", "统计采集需要访客同意。");
    }
    const ua = request.headers.get("user-agent") ?? "";
    if (/bot\b|spider|crawler|headless|curl|wget/i.test(ua)) return apiData({ accepted: 0 });
    const body = await boundedJson(request, 18000);
    if (typeof body.session !== "string" || !uuid.test(body.session) || typeof body.visitor !== "string" || !uuid.test(body.visitor) ||
      !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 16) {
      throw new AdminError(400, "INVALID_EVENTS", "事件格式错误。");
    }
    const now = Date.now();
    const session = body.session;
    const visitor = body.visitor;
    const countryHeader = process.env.VERCEL === "1" ? request.headers.get("x-vercel-ip-country") : undefined;
    const country = countryHeader && /^[A-Z]{2}$/.test(countryHeader) ? countryHeader : "未知";
    const events = body.events.map((event: Record<string, unknown> | null) => {
      const path = cleanPagePath(event?.path);
      const date = Number(event?.time);
      const type = event?.type;
      if (!event || !path || typeof event.id !== "string" || !uuid.test(event.id) ||
        typeof event.view !== "string" || !uuid.test(event.view) ||
        typeof type !== "string" || !eventNames.has(type) || !Number.isFinite(date) || date < now - 86400000 || date > now + 300000) {
        throw new AdminError(400, "INVALID_EVENT", "事件格式错误。");
      }
      return { id: event.id, view_id: event.view, path, type, occurred_at: new Date(Math.min(date, now)),
        target_path: cleanPagePath(event.target) ?? null,
        placement: typeof event.placement === "string" && /^[a-z_-]{1,35}$/.test(event.placement) ? event.placement : null,
        duration_ms: amount(event.duration), visible_ms: amount(event.visible) };
    });
    if (!await takeLimit("collect:" + privateKey(headerIp(request.headers), settings.secret), 220, 60)) {
      throw new AdminError(429, "RATE_LIMIT", "事件发送过于频繁。");
    }
    const db = adminDb();
    const [site] = await db<{ id: string }[]>`select id from admin_sites where slug=${publicSiteSlug}`;
    if (!site) return new Response(null, { status: 404 });
    const { channel, campaign } = attribution(body);
    const added = await db.begin(async (tx) => {
      await tx`
        insert into admin_visits (site_id,id,visitor_id,landing_path,current_path,country,device,channel,campaign)
        values (${site.id},${session},${visitor},${events[0].path},${events[0].path},${country},${device(ua)},${channel},${campaign})
        on conflict (site_id,id) do nothing
      `;
      const [owner] = await tx`select visitor_id from admin_visits where site_id=${site.id} and id=${session} for update`;
      if (owner?.visitor_id !== visitor) throw new AdminError(403, "SESSION_MISMATCH", "会话无法验证。");
      const rows = await tx`insert into admin_events ${tx(events.map((event) => ({ ...event, site_id: site.id, session_id: session })))}
        on conflict (site_id,id) do nothing returning path,type`;
      if (rows.length) {
        const latestPage = rows.findLast((row) => row.type === "page_view");
        await tx`update admin_visits set last_seen_at=now(), current_path=coalesce(${latestPage?.path ?? null},current_path)
          where site_id=${site.id} and id=${session}`;
      }
      return rows.length;
    });
    return apiData({ accepted: added });
  } catch (error) { return failureResponse(error); }
}
