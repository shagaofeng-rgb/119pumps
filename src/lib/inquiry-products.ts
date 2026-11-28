import "server-only";
import { contactPath, pagesOfType, productCategory } from "./interior";
import { inquiryLengths, type InquiryOptionGroup } from "./inquiry-fields";

const products = pagesOfType("product").filter((page) => !page.pending && !page.hidden);
const byPath = new Map(products.map((page) => [page.p, page]));
const counts = new Map<string, number>();
for (const { name } of products) {
  const key = name.toLowerCase();
  counts.set(key, (counts.get(key) ?? 0) + 1);
}
const byName = new Map(products.filter(({ name }) => counts.get(name.toLowerCase()) === 1)
  .map((product) => [product.name.toLowerCase(), product]));

const sortedProducts = products.toSorted((a, b) => a.name.localeCompare(b.name, "en"));
const groups = new Map<string, InquiryOptionGroup["choices"]>();
for (const product of sortedProducts) {
  const { p: path, name } = product;
  // A handful of archived titles are shared by separate catalog entries.
  const label = counts.get(name.toLowerCase()) === 1
    ? name
    : `${name} (${path.split("/").at(-1)?.replace(/\.html$/, "")})`;
  const category = productCategory(product)?.name ?? "Other equipment";
  const choices = groups.get(category) ?? [];
  choices.push({ path, label });
  groups.set(category, choices);
}
export const inquiryOptions: InquiryOptionGroup[] = [...groups].map(([category, choices]) => ({ category, choices }))
  .sort((a, b) => a.category.localeCompare(b.category, "en"));

export function inquiryProduct(path: string) {
  return byPath.get(path);
}

export function resolveInquiryProduct(value: string | string[] | undefined) {
  if (typeof value !== "string" || value.length > inquiryLengths.product) return;
  const key = value.trim();
  return byPath.get(key) ?? byName.get(key.toLowerCase());
}

export function productInquiryHref(page: { p: string; name: string }) {
  const value = byName.get(page.name.toLowerCase())?.p === page.p ? page.name : page.p;
  return `${contactPath}?product=${encodeURIComponent(value)}`;
}
