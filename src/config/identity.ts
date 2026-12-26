import "server-only";
import { isInquiryEmail } from "@/lib/inquiry-fields";
import { databaseUrl as configuredDatabaseUrl } from "@/lib/admin/config.mjs";

function approvedContactUrl(value: string | undefined) {
  try {
    const url = new URL(value?.trim() ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

const publicEmail = process.env.INQUIRY_PUBLIC_EMAIL?.trim() ?? "";
const publicTelephone = process.env.INQUIRY_PUBLIC_TELEPHONE?.trim() ?? "";
const telephoneDigits = publicTelephone.replace(/[^\d+]/g, "");

export const identity = {
  brandName: process.env.INQUIRY_PUBLIC_BRAND?.trim() || "119Pumps",
  legalName: process.env.INQUIRY_PUBLIC_COMPANY?.trim() ?? "",
  email: isInquiryEmail(publicEmail) ? publicEmail : "",
  emailHref: `mailto:${encodeURIComponent(publicEmail).replace(/%40/g, "@")}`,
  telephone: /^\+?[\d(). -]+$/.test(publicTelephone) && /^\+?\d{7,15}$/.test(telephoneDigits) ? publicTelephone : "",
  telephoneHref: `tel:${telephoneDigits}`,
  address: process.env.INQUIRY_PUBLIC_ADDRESS?.trim() ?? "",
  contactUrl: approvedContactUrl(process.env.INQUIRY_PUBLIC_CONTACT_URL),
  inquiryEndpoint: "/api/inquiries",
  panoramaUrl: "",
} as const;

export function getInquirySettings() {
  if (process.env.INQUIRY_ENABLED !== "true") return;

  const databaseUrl = configuredDatabaseUrl();
  const rateLimitKey = process.env.INQUIRY_RATE_LIMIT_KEY?.trim() ?? "";

  if (!databaseUrl || rateLimitKey.length < 32) return;
  try {
    const url = new URL(databaseUrl);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) return;
  } catch {
    return;
  }
  return { databaseUrl, rateLimitKey };
}

export function getInquiryNotificationSettings() {
  const apiKey = process.env.INQUIRY_RESEND_API_KEY?.trim();
  const from = process.env.INQUIRY_FROM_EMAIL?.trim() ?? "";
  const to = process.env.INQUIRY_RECIPIENT_EMAIL?.trim() ?? "";
  const retryToken = process.env.INQUIRY_NOTIFICATION_RETRY_TOKEN?.trim() ?? "";
  if (!apiKey || !isInquiryEmail(from) || !isInquiryEmail(to)) return;
  return { apiKey, from, to, retryToken };
}

export type InquirySettings = NonNullable<ReturnType<typeof getInquirySettings>>;
export type InquiryNotificationSettings = NonNullable<ReturnType<typeof getInquiryNotificationSettings>>;
