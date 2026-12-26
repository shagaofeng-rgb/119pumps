import { timingSafeEqual } from "node:crypto";
import { getInquiryNotificationSettings, getInquirySettings } from "@/config/identity";
import { inquiryReference } from "@/lib/inquiry-fields";
import { readInquiryJson } from "@/lib/inquiry-http";
import { notifyInquiry } from "@/lib/inquiry-notifications";
import { inquiryDatabaseErrorCode } from "@/lib/inquiry-store";

export const maxDuration = 20;

export async function POST(request: Request) {
  const settings = getInquirySettings();
  const notification = getInquiryNotificationSettings();
  if (!settings || !notification || notification.retryToken.length < 32) return new Response(null, { status: 404 });
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${notification.retryToken}`);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 401 });
  }

  const body = await readInquiryJson(request);
  if ("error" in body) return Response.json({ error: body.error }, { status: body.status });
  const reference = (body.data as { reference?: unknown } | null)?.reference;
  if (typeof reference !== "string" || !inquiryReference.test(reference)) {
    return Response.json({ error: "A valid enquiry reference is required." }, { status: 400 });
  }

  try {
    const state = await notifyInquiry(settings, notification, reference);
    const status = state === "accepted" ? 200 : state === "unavailable" ? 409 : 503;
    return Response.json({ state }, { status });
  } catch (error) {
    console.error("Could not retry inquiry notification", reference, inquiryDatabaseErrorCode(error));
    return Response.json({ state: "failed" }, { status: 503 });
  }
}
