import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { interiorPage, listingEntries, productCategory, productCategories, type InteriorPage } from "@/lib/interior";
import { adminDb } from "./db";
import { databaseUrl, publicSiteSlug } from "./config.mjs";
import { publicContentTag, type ContentDocument, type ContentKind } from "./cms-fields";

type Raw = {
  path: string; kind: ContentKind; legacy: boolean; published: ContentDocument | null;
  scheduled: ContentDocument | null; scheduled_ms: number | null; published_ms: number | null; archived: boolean;
};
export type PublicEntry = {
  path: string; kind: ContentKind; legacy: boolean; doc: ContentDocument | null; archived: boolean; modified: number | null;
};
export type PublicContent = Map<string, PublicEntry>;
const empty: PublicContent = new Map();

// CMS writes expire publicContentTag immediately. Only cache the public snapshot,
// never admin sessions, draft data, inquiry payloads or a clock-dependent decision.
const publicRows = unstable_cache(async () => {
  const rows = await adminDb()<Raw[]>`
    select c.path,c.kind,c.legacy,c.published,
      case when c.kind <> 'article' then c.scheduled end as scheduled,
      (extract(epoch from c.schedule_at)*1000)::float8 as scheduled_ms,
      (extract(epoch from c.published_at)*1000)::float8 as published_ms,
      c.archived_at is not null as archived
    from admin_content c join admin_sites s on s.id=c.site_id where s.slug=${publicSiteSlug}
      and (c.published is not null or (c.kind <> 'article' and c.scheduled is not null) or c.archived_at is not null)`;
  return [...rows];
}, ["119pumps-cms-public-v2", publicSiteSlug], { revalidate: 6 * 60 * 60, tags: [publicContentTag] });

export const getPublicContent = cache(async (): Promise<PublicContent> => {
  if (process.env.ADMIN_PUBLIC_CMS !== "true" || !databaseUrl()) return empty;
  const now = Date.now();
  const result: PublicContent = new Map();
  for (const row of await publicRows()) {
    const due = row.kind !== "article" && row.scheduled && row.scheduled_ms !== null && row.scheduled_ms <= now;
    const archived = row.archived && !due;
    const doc = due ? row.scheduled : archived ? null : row.published;
    if (doc || archived) result.set(row.path, {
      path: row.path, kind: row.kind, legacy: row.legacy, doc, archived,
      modified: due ? row.scheduled_ms : row.published_ms,
    });
  }
  return result;
});

export function publicView(entry: PublicEntry | undefined, original?: InteriorPage, entries?: PublicContent): InteriorPage | undefined {
  if (!entry?.doc) return entry?.archived ? undefined : original;
  const { doc } = entry;
  const base: InteriorPage = original ?? { p: entry.path, t: entry.kind === "category" ? "product-list" : entry.kind, name: doc.title };
  const category = doc.category ? entries?.get(doc.category) : undefined;
  const categoryName = category?.doc?.title ?? (doc.category ? interiorPage(doc.category)?.name : undefined);
  const photos = doc.image ? [...new Set([doc.image, ...(doc.gallery?.length ? doc.gallery : original?.photos?.slice(1) ?? [])])]
    : doc.gallery?.length ? doc.gallery : original?.photos;
  return { ...base, name: doc.title, photos, photoAlt: doc.alt || undefined,
    excerpt: doc.summary || base.excerpt, plainBody: doc.body || undefined, sourceUrl: doc.sourceUrl,
    specs: doc.specs?.length ? doc.specs : base.specs,
    categoryPath: doc.category || undefined, categoryName,
    date: base.date ?? (entry.kind === "article" && entry.modified ? new Date(entry.modified).toISOString().slice(0, 10) : undefined),
  };
}

export function publicEntries(base: InteriorPage[], entries: PublicContent, include: (entry: PublicEntry) => boolean) {
  const merged = new Map<string, InteriorPage>();
  for (const page of base) {
    const entry = entries.get(page.p);
    if (entry && !include(entry)) continue;
    const view = publicView(entry, page, entries);
    if (view) merged.set(view.p, view);
  }
  for (const entry of entries.values()) {
    if (!merged.has(entry.path) && include(entry)) {
      const view = publicView(entry, interiorPage(entry.path), entries);
      if (view) merged.set(view.p, view);
    }
  }
  return [...merged.values()];
}

export function publicListing(page: InteriorPage, entries: PublicContent) {
  const base = page.base ?? page.p;
  const original = listingEntries(page);
  return publicEntries(original, entries, (entry) => {
    if (original.some((item) => item.p === entry.path)) {
      return entry.kind !== "product" || base === "/products" || !entry.doc?.category || entry.doc.category === base;
    }
    if (page.base) return false;
    if (page.t === "news-list") return entry.kind === "article" && base === "/industry-news" && !entry.legacy;
    if (page.t !== "product-list" || entry.kind !== "product") return false;
    if (base === "/products") return !entry.legacy;
    if (entry.doc?.category !== base) return false;
    const old = interiorPage(entry.path);
    return !old || productCategory(old)?.p !== base;
  });
}

export function publicCategories(entries: PublicContent) {
  return publicEntries(productCategories, entries, (entry) => entry.kind === "category");
}
