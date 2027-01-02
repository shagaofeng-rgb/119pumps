import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InteriorShell } from "@/components/interior/Shell";
import { InteriorContent } from "@/components/interior/Content";
import { canonicalSiteOrigin } from "@/config/site";
import { archiveMetadata, archivePageIsPending } from "@/lib/archive-seo";
import { canonicalPagePath } from "@/lib/links";
import { getAllPages, getPage } from "@/lib/site";
import { contactPath, interiorPage, listingEntries, productCategory } from "@/lib/interior";
import { getPublicContent, publicView } from "@/lib/admin/public-content";

type Props = { params: Promise<{ slug: string[] }> };

// Archive pages are prerendered. New CMS paths render on demand after publishing.
export const dynamicParams = true;

export function generateStaticParams() {
  const seen = new Set<string>();
  return getAllPages().filter((page) => !["/", "/search", "/panorama", contactPath].includes(page.path)).map((page) => ({ slug: page.path.split("/").filter(Boolean) })).filter(({ slug }) => {
    const key = slug.join("/");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = getPage("/" + slug.join("/"));
  const canonicalPath = canonicalPagePath(page?.path ?? "/" + slug.join("/"));
  const entries = await getPublicContent();
  const entry = entries.get(canonicalPath);
  const view = publicView(entry, interiorPage(canonicalPath), entries);
  if (!view || (!page && !entry?.doc)) return {};
  if (entry?.doc) return {
    title: entry.doc.seoTitle || entry.doc.title,
    description: entry.doc.seoDescription || entry.doc.summary || page?.description || undefined,
    alternates: { canonical: new URL(canonicalPath, canonicalSiteOrigin).toString() },
    ...(entry.doc.noindex ? { robots: { index: false, follow: true } } : {}),
    ...(entry.doc.image ? { openGraph: { images: [entry.doc.image] } } : {}),
  };
  if (!page) return {};
  const pending = archivePageIsPending(page, view);
  const editorial = archiveMetadata[canonicalPath];
  const isResourceHub = ["/service.html", "/company-profile.html"].includes(canonicalPath);
  let title = page.title || view.name;
  let description = page.description || view.excerpt || undefined;
  if (view?.t === "product") {
    title = view.name;
    const category = productCategory(view)?.name;
    const materials = view.sections?.length ? "View product images, specifications and technical information." : "View the product images and available specifications.";
    description = `${view.name}${category && !view.name.toLowerCase().includes(category.toLowerCase()) ? ` in ${category}` : ""}. ${view.verificationNote ?? materials}`;
  } else if (view && ["product-list", "faq-list", "news-list", "index", "gallery"].includes(view.t)) {
    title = view.t === "gallery" && canonicalPath !== "/gellary" ? `${view.name} Photos` : view.name;
    const firstItems = listingEntries(view).slice(0, 2).map((entry) => entry.name).join("; ");
    if (firstItems) description = `${view.name}. Includes ${firstItems}.`.slice(0, 180);
  }
  return {
    title: editorial?.title ?? title,
    ...(canonicalPath === "/industry-news/mobile-pump-upstream-of-drain-restriction.html" ? { openGraph: { type: "article" as const, title, description, images: [new URL("/editorial/mobile-pump-upstream-of-drain-restriction.webp", canonicalSiteOrigin).toString()] } } : {}),
    ...(canonicalPath === "/industry-news/split-case-mobile-pump-fleet-maintenance.html" ? { openGraph: { type: "article" as const, title, description, images: [new URL("/editorial/split-case-mobile-pump-fleet-maintenance.webp", canonicalSiteOrigin).toString()] } } : {}),
    ...(canonicalPath === "/industry-news/zwc-irrigation-pump-watering-hours.html" ? { openGraph: { type: "article" as const, title, description, images: [new URL("/editorial/zwc-irrigation-pump-watering-hours.webp", canonicalSiteOrigin).toString()] } } : {}),
    ...(canonicalPath === "/industry-news/flood-dewatering-pump-flow-head-pair.html" ? { openGraph: { type: "article" as const, title, description, images: [new URL("/editorial/flood-dewatering-pump-flow-head-pair.webp", canonicalSiteOrigin).toString()] } } : {}),
    ...(canonicalPath === "/industry-news/sprinkler-pump-start-controls-replacement-scope.html" ? { openGraph: { type: "article" as const, title, description, images: [new URL("/editorial/sprinkler-pump-start-controls-replacement-scope.webp", canonicalSiteOrigin).toString()] } } : {}),
    ...(canonicalPath === "/industry-news/trailer-pump-dispatch-ready-hose-kits.html" ? { openGraph: { type: "article" as const, title, description, images: [new URL("/editorial/trailer-pump-dispatch-ready-hose-kits.webp", canonicalSiteOrigin).toString()] } } : {}),
    description: pending ? "Information and related resources." : editorial?.description ?? description,
    alternates: { canonical: new URL(editorial?.canonical ?? canonicalPath, canonicalSiteOrigin).toString() },
    ...(pending ? { robots: { index: false, follow: isResourceHub } } : {}),
  };
}

export default async function ContentPage({ params }: Props) {
  const { slug } = await params;
  const page = getPage("/" + slug.join("/"));
  const path = canonicalPagePath(page?.path ?? "/" + slug.join("/"));
  const entries = await getPublicContent();
  const entry = entries.get(path);
  const view = publicView(entry, interiorPage(path), entries);
  if (!view || (!page && !entry?.doc)) notFound();
  return <InteriorShell page={view}><InteriorContent page={view} entries={entries} /></InteriorShell>;
}
