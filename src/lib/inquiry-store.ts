import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import postgres from "postgres";
import type { InquirySettings } from "@/config/identity";
import { inquiryLengths, isInquiryEmail, otherProduct, type InquiryFieldErrors } from "./inquiry-fields";
import { inquiryProduct } from "./inquiry-products";

type Inquiry = { productPath: string | null; productName: string; email: string; requirements: string };

export async function validateInquiry(input: unknown): Promise<{ data: Inquiry } | { fields: InquiryFieldErrors }> {
  const body = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const text = (value: unknown) => typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
  const product = text(body.product);
  const model = text(body.otherModel);
  const email = text(body.email);
  const requirements = text(body.requirements);
  const chosen = product.startsWith("/") && product.length <= inquiryLengths.product ? await inquiryProduct(product) : undefined;
  const fields: InquiryFieldErrors = {};

  if (!chosen && product !== otherProduct) fields.product = "Choose a product or select Not sure / other model.";
  if (product === otherProduct && (model.length > inquiryLengths.otherModel || /[\n\t\0]/.test(model))) {
    fields.otherModel = "Enter a model on one line, up to 150 characters.";
  }
  if (!isInquiryEmail(email)) fields.email = "Enter a valid work email address.";
  if (!requirements || requirements.length > inquiryLengths.requirements || requirements.includes("\0")) {
    fields.requirements = "Enter project requirements within 3,000 characters.";
  }
  if (Object.keys(fields).length) return { fields };
  return {
    data: {
      productPath: chosen?.p ?? null,
      productName: chosen?.name ?? (model || "Model to be confirmed"),
      email,
      requirements,
    },
  };
}

let connection: ReturnType<typeof postgres> | undefined;

export function inquiryDatabase(settings: InquirySettings) {
  connection ??= postgres(settings.databaseUrl, {
    max: 2, prepare: false, connect_timeout: 5, idle_timeout: 20,
    ...(process.env.VERCEL === "1" ? { ssl: "verify-full" } : {}),
  });
  return connection;
}

export function inquirySource(request: Request, key: string) {
  // Vercel sets this header at the platform edge. Keep a shared bucket on local runs.
  const address = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    : "local";
  if (!address || (process.env.VERCEL === "1" && !isIP(address))) return;
  return createHmac("sha256", key).update(address.toLowerCase()).digest("hex");
}

export const inquiryRetrySeconds = 15 * 60;

export function inquiryDatabaseErrorCode(error: unknown) {
  if (!(error instanceof Error) || !("code" in error) || typeof error.code !== "string") return "unknown";
  return /^[A-Z0-9_]{1,32}$/.test(error.code) ? error.code : "unknown";
}

export async function saveInquiry(settings: InquirySettings, inquiry: Inquiry, source: string) {
  const db = inquiryDatabase(settings);
  const email = inquiry.email.toLowerCase();
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([email, inquiry.productPath ?? inquiry.productName, inquiry.requirements])).digest("hex");
  return db.begin("isolation level read committed", async (tx) => {
    await tx`set local statement_timeout = '5s'`;
    // Both limits and deduplication must see commits from concurrent submissions.
    await tx`select pg_advisory_xact_lock(11901, hashtext(${source}))`;
    await tx`select pg_advisory_xact_lock(11902, hashtext(${email}))`;
    const [existing] = await tx<{ reference: string }[]>`
      select reference from pump_inquiries
      where lower(email) = ${email} and fingerprint = ${fingerprint}
        and created_at >= now() - interval '24 hours'
      order by created_at desc limit 1
    `;
    if (existing) return { ...existing, duplicate: true };

    const [counts] = await tx<{ email_count: number; source_count: number }[]>`
      select
        (select count(*)::int from pump_inquiries where lower(email) = ${email}
          and created_at >= now() - interval '15 minutes') as email_count,
        (select count(*)::int from pump_inquiries where source_hash = ${source}
          and created_at >= now() - interval '15 minutes') as source_count
    `;
    if (counts.email_count >= 3 || counts.source_count >= 8) return null;

    const reference = `INQ-${randomBytes(10).toString("hex").toUpperCase()}`;
    await tx`
      insert into pump_inquiries (reference, product_path, product_name, email, requirements, fingerprint, source_hash)
      values (${reference}, ${inquiry.productPath}, ${inquiry.productName}, ${inquiry.email}, ${inquiry.requirements}, ${fingerprint}, ${source})
    `;
    return { reference, duplicate: false };
  });
}
