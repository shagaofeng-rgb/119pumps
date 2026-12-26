import { after, type NextRequest } from "next/server";
import { getInquiryNotificationSettings, getInquirySettings } from "@/config/identity";
import { canonicalSiteOrigin } from "@/config/site";
import type { InquiryResponse } from "@/lib/inquiry-fields";
import { readInquiryJson } from "@/lib/inquiry-http";
import { notifyInquiry } from "@/lib/inquiry-notifications";
import { inquiryDatabaseErrorCode, inquiryRetrySeconds, inquirySource, saveInquiry, validateInquiry } from "@/lib/inquiry-store";
import { choiceCookie, visitCookie, visitorCookie } from "@/lib/admin/analytics-fields";
import { adminDb } from "@/lib/admin/db";
import { uuid } from "@/lib/admin/http";

export const maxDuration = 20;

function reply(data: InquiryResponse, status: number, headers?: Record<string, string>) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function POST(request: NextRequest) {
  const settings = getInquirySettings();
  const unavailable = "Online enquiries are temporarily unavailable. Please try again later.";
  if (!settings) return reply({ ok: false, error: unavailable }, 503);

  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol === "https" || forwardedProtocol === "http" ? `${forwardedProtocol}:` : url.protocol;
  // The adapter can construct request.url with an internal hostname.
  if (origin && ![url.origin, `${protocol}//${host}`, canonicalSiteOrigin].includes(origin)) {
    return reply({ ok: false, error: "Submit the enquiry from the contact page." }, 403);
  }

  const body = await readInquiryJson(request);
  if ("error" in body) return reply({ ok: false, error: body.error }, body.status);
  const checked = await validateInquiry(body.data).catch(() => undefined);
  if (!checked) return reply({ ok: false, error: unavailable }, 503);
  if ("fields" in checked) {
    return reply({ ok: false, error: "Check the highlighted fields and try again.", fields: checked.fields }, 400);
  }
  const source = inquirySource(request, settings.rateLimitKey);
  if (!source) return reply({ ok: false, error: unavailable }, 503);

  let saved;
  try {
    saved = await saveInquiry(settings, checked.data, source);
  } catch (error) {
    console.error("Inquiry storage failed", inquiryDatabaseErrorCode(error));
    return reply({ ok: false, error: "We couldn’t confirm your enquiry. Your details are still in the form. Please try again." }, 503);
  }
  if (!saved) {
    return reply({ ok: false, error: "Too many enquiries in a short time. Please wait 15 minutes and try again." },
      429, { "Retry-After": String(inquiryRetrySeconds) });
  }

  const { reference, duplicate } = saved;
  const track = process.env.ADMIN_PUBLIC_ANALYTICS === "true" && !duplicate &&
    request.cookies.get(choiceCookie)?.value === "allow-v1" && request.headers.get("sec-gpc") !== "1" && request.headers.get("dnt") !== "1";
  const visit = track && request.cookies.get(visitCookie)?.value;
  const visitor = track && request.cookies.get(visitorCookie)?.value;
  if (visit && visitor && uuid.test(visit) && uuid.test(visitor)) after(async () => {
    try {
      await adminDb()`update pump_inquiries p set analytics_session=v.id from admin_visits v
        where p.reference=${reference} and v.site_id=p.site_id and v.id=${visit} and v.visitor_id=${visitor}
          and v.last_seen_at>now()-interval '30 minutes'`;
    } catch { console.error("Inquiry analytics association could not be recorded"); }
  });
  const notification = getInquiryNotificationSettings();
  if (notification) after(async () => {
    try {
      await notifyInquiry(settings, notification, reference);
    } catch (error) {
      console.error("Could not update inquiry notification", reference, inquiryDatabaseErrorCode(error));
    }
  });
  return reply({ ok: true, reference }, duplicate ? 200 : 201);
}
