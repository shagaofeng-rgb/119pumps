export const eventTypes = [
  "page_view", "page_engagement", "page_exit", "navigation_click", "navigation_complete",
  "product_view", "category_view", "search_site", "whatsapp_click", "email_click", "phone_click",
  "address_click", "download_click", "cta_click", "quote_request", "form_view", "form_start",
  "form_submit_attempt", "form_submit_error", "web_vital",
] as const;
export type EventType = (typeof eventTypes)[number];
export const trackedClicks = ["whatsapp_click", "email_click", "phone_click", "address_click", "download_click", "cta_click", "quote_request"] as const;
export const choiceCookie = "pumps_analytics_choice";
export const visitCookie = "pumps_analytics_visit";
export const visitorCookie = "pumps_analytics_visitor";

export function cleanPagePath(input: unknown) {
  if (typeof input !== "string" || input.length > 1800) return;
  try {
    const path = decodeURIComponent(input.split(/[?#]/)[0]).replace(/\/{2,}/g, "/").replace(/(.+)\/$/, "$1");
    if (!/^\/[\p{L}\p{N}\p{Pd}._~/-]*$/u.test(path) || path.length > 350 || /^\/(api|admin|login)(\/|$)/.test(path)) return;
    return path;
  } catch { return; }
}

function utm(value: unknown) {
  return typeof value === "string" && /^[a-z0-9_. -]{1,80}$/i.test(value.trim()) && !/\d{7,}/.test(value)
    ? value.trim().toLowerCase() : "";
}

export function attribution(input: Record<string, unknown>) {
  const source = utm(input.source);
  const medium = utm(input.medium);
  const campaign = utm(input.campaign);
  const host = typeof input.referrer === "string" ? input.referrer.toLowerCase() : "";
  const refers = (domain: string) => host === domain || host.endsWith("." + domain);
  const paid = /^(cpc|ppc|paid|paid_social|paid-search|paid-social|sem)$/.test(medium);
  if (/^(fb|facebook)$/.test(source) || (!source && refers("facebook.com"))) return { channel: paid ? "Facebook Paid" : "Facebook", campaign };
  if (/^(ig|instagram)$/.test(source) || (!source && refers("instagram.com"))) return { channel: paid ? "Instagram Paid" : "Instagram", campaign };
  if (source === "google" || (!source && /^([a-z0-9-]+\.)*google\.[a-z.]{2,12}$/.test(host))) {
    return { channel: paid ? "Google Paid" : "Google Organic", campaign };
  }
  if (/^(email|newsletter)$/.test(medium) || source === "newsletter") return { channel: "Email", campaign };
  if (source === "linkedin" || refers("linkedin.com")) return { channel: "LinkedIn", campaign };
  if (source === "youtube" || refers("youtube.com")) return { channel: "YouTube", campaign };
  return { channel: source ? "Campaign" : host ? "Referral" : "Direct / Unknown", campaign };
}
