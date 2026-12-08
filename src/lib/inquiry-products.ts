import "server-only";
import { cache } from "react";
import { contactPath, pagesOfType, productCategory, type InteriorPage } from "./interior";
import { getPublicContent, publicEntries } from "./admin/public-content";
import { inquiryLengths, type InquiryOptionGroup } from "./inquiry-fields";

const products = pagesOfType("product").filter((page) => !page.pending && !page.hidden);
function catalog(entries: InteriorPage[]) {
  const byPath = new Map(entries.map((page) => [page.p, page]));
  const counts = new Map<string, number>();
  for (const { name } of entries) {
    const key = name.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const byName = new Map(entries.filter(({ name }) => counts.get(name.toLowerCase()) === 1)
    .map((product) => [product.name.toLowerCase(), product]));
  const groups = new Map<string, InquiryOptionGroup["choices"]>();
  for (const product of entries.toSorted((a, b) => a.name.localeCompare(b.name, "en"))) {
    const { p: path, name } = product;
    const label = counts.get(name.toLowerCase()) === 1 ? name : `${name} (${path.split("/").at(-1)?.replace(/\.html$/, "")})`;
    const category = product.categoryName ?? productCategory(product)?.name ?? "Other equipment";
    const choices = groups.get(category) ?? [];
    choices.push({ path, label });
    groups.set(category, choices);
  }
  const options = [...groups].map(([category, choices]) => ({ category, choices }))
    .sort((a, b) => a.category.localeCompare(b.category, "en"));
  return { byPath, byName, options };
}

const archivedCatalog = catalog(products);
const currentCatalog = cache(async () => {
  const entries = await getPublicContent();
  return entries.size ? catalog(publicEntries(products, entries, (entry) => entry.kind === "product")) : archivedCatalog;
});

export async function inquiryProduct(path: string) {
  return (await currentCatalog()).byPath.get(path);
}

export async function inquiryChoices(value: string | string[] | undefined) {
  const { byPath, byName, options } = await currentCatalog();
  const key = typeof value === "string" && value.length <= inquiryLengths.product ? value.trim() : "";
  return { model: byPath.get(key) ?? byName.get(key.toLowerCase()), options };
}

export function productInquiryHref(page: { p: string; name: string }) {
  const value = archivedCatalog.byName.get(page.name.toLowerCase())?.p === page.p ? page.name : page.p;
  return `${contactPath}?product=${encodeURIComponent(value)}`;
}
