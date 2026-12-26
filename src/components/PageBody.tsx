import type { SitePage } from "@/lib/site";
import { archiveImage } from "@/lib/archive-images";
import { archiveBodyHtml } from "@/lib/interior";
import productReview from "@/data/product-verification.json";
import { Hero } from "./Hero";
import { LegacyInteractions } from "./LegacyInteractions";

export function PageBody({ page }: { page: SitePage }) {
  const html = archiveBodyHtml(page.html)
    .replace(/(<img\b[^>]*\bsrc=")(\/assets\/[^"]+)(")/gi, (_match, start: string, src: string, end: string) => start + archiveImage(src) + end)
    .replace(/<a href="\/products\/diesel-fire-pump\/68\.html"[^>]*>.*?<\/a>/g,
      `<a href="${productReview.path}"><p class="pic"><img alt="" loading="lazy" src="/assets/product-placeholder.svg"></p><p class="text">${productReview.name}</p></a>`);
  return <><Hero /><div className="legacy-content home-content" dangerouslySetInnerHTML={{ __html: html }} /><LegacyInteractions path={page.path} /></>;
}
