import type { MetadataRoute } from "next";
import { canonicalSiteOrigin } from "@/config/site";
import { canonicalPagePath } from "@/lib/links";
import { getAllPages } from "@/lib/site";
import { interiorPage } from "@/lib/interior";
import { getPublicContent } from "@/lib/admin/public-content";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const seen = new Set<string>();
  const entries = await getPublicContent();

  const archive: MetadataRoute.Sitemap = getAllPages().flatMap((page) => {
    if (page.type === "placeholder" || page.html.includes("identity-content-pending")) return [];

    const canonicalPath = canonicalPagePath(page.path);
    if (interiorPage(canonicalPath)?.pending) return [];
    if (seen.has(canonicalPath)) return [];
    seen.add(canonicalPath);
    const entry = entries.get(canonicalPath);
    if (entry?.archived || entry?.doc?.noindex) return [];

    return [{
      url: new URL(canonicalPath, `${canonicalSiteOrigin}/`).toString(),
      ...(entry?.modified ? { lastModified: new Date(entry.modified) } : {}),
      changeFrequency: page.type === "home" ? "weekly" : "monthly",
      priority: page.type === "home" ? 1 : 0.6,
    }];
  });
  for (const entry of entries.values()) {
    if (!seen.has(entry.path) && entry.doc && !entry.doc.noindex) archive.push({
      url: new URL(entry.path, canonicalSiteOrigin).toString(),
      ...(entry.modified ? { lastModified: new Date(entry.modified) } : {}),
    });
  }
  return archive;
}
