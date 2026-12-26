import "server-only";
import type { InquiryNotificationSettings, InquirySettings } from "@/config/identity";
import { inquiryDatabase } from "./inquiry-store";

type Notification = { reference: string; product_name: string; email: string; requirements: string };

async function sendNotification(settings: InquiryNotificationSettings, inquiry: Notification): Promise<{ id: string } | { error: string }> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `119pumps-inquiry/${inquiry.reference}`,
      },
      body: JSON.stringify({
        from: settings.from,
        to: [settings.to],
        reply_to: inquiry.email,
        subject: `119pumps enquiry ${inquiry.reference}`,
        text: `Enquiry ${inquiry.reference}\nProduct / model: ${inquiry.product_name}\nWork email: ${inquiry.email}\n\n${inquiry.requirements}`,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return { error: `http_${response.status}` };
    const result = await response.json() as { id?: unknown };
    return typeof result?.id === "string" && result.id.length > 0 && result.id.length <= 128
      ? { id: result.id }
      : { error: "invalid_provider_response" };
  } catch {
    return { error: "transport" };
  }
}

export async function notifyInquiry(settings: InquirySettings, notification: InquiryNotificationSettings, reference: string) {
  const db = inquiryDatabase(settings);
  // Claim one attempt at a time. Keep retries within the provider's 24-hour idempotency window.
  const [inquiry] = await db<Notification[]>`
    update pump_inquiries
    set notification_attempts = notification_attempts + 1,
        notification_first_attempt_at = coalesce(notification_first_attempt_at, now()),
        notification_retry_at = now() + interval '1 minute'
    where reference = ${reference}
      and notification_accepted_at is null and notification_retry_at <= now()
      and (notification_first_attempt_at is null or notification_first_attempt_at > now() - interval '23 hours')
    returning reference, product_name, email, requirements
  `;
  if (!inquiry) return "unavailable";

  const result = await sendNotification(notification, inquiry);
  if ("error" in result) {
    await db`update pump_inquiries set notification_last_error = ${result.error} where reference = ${reference}`;
    console.error("Inquiry notification failed", reference, result.error);
    return "failed";
  }

  await db`
    update pump_inquiries
    set notification_accepted_at = now(), notification_provider_id = ${result.id}, notification_last_error = null
    where reference = ${reference}
  `;
  return "accepted";
}
