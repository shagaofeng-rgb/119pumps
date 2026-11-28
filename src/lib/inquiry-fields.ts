export const inquiryLengths = { product: 350, otherModel: 150, email: 254, requirements: 3000 } as const;
export const otherProduct = "other";
export const inquiryReference = /^INQ-[A-F0-9]{20}$/;

export type InquiryFieldErrors = Partial<Record<keyof typeof inquiryLengths, string>>;
export type InquiryOptionGroup = { category: string; choices: { path: string; label: string }[] };
export type InquiryResponse =
  | { ok: true; reference: string }
  | { ok: false; error: string; fields?: InquiryFieldErrors };

export function isInquiryEmail(value: string) {
  if (value.length > inquiryLengths.email) return false;
  const parts = value.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length <= 64
    && /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)
    && !local.startsWith(".") && !local.endsWith(".") && !local.includes("..")
    && /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(domain);
}
