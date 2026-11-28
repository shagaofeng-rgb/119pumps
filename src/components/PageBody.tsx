import type { SitePage } from "@/lib/site";
import { normalizeLegacyHtmlLinks } from "@/lib/links";
import productReview from "@/data/product-verification.json";
import { Hero } from "./Hero";
import { LegacyInteractions } from "./LegacyInteractions";

export function PageBody({ page }: { page: SitePage }) {
  const html = normalizeLegacyHtmlLinks(page.html)
    .replace(/<a href="\/products\/diesel-fire-pump\/68\.html"[^>]*>.*?<\/a>/g,
      `<a href="${productReview.path}"><p class="pic"><img alt="" loading="lazy" src="/assets/product-placeholder.svg"></p><p class="text">${productReview.name}</p></a>`);
  return <><Hero /><div className="legacy-content home-content" dangerouslySetInnerHTML={{ __html: html }} /><LegacyInteractions path={page.path} /></>;
}
