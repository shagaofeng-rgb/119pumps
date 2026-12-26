import { archiveBodyHtml, purchasingGuidePath, type InteriorPage } from "@/lib/interior";
import { publicCategories, publicListing, publicView, type PublicContent } from "@/lib/admin/public-content";
import { Product } from "./Product";
import { ApplicationListing, Catalog, Directory, ResourceListing } from "./Listing";
import { Gallery, Reading } from "./Reading";
import { EnquiryGuide, Pending } from "./Information";
import { Heading, Notice, Section } from "./ui";

export function InteriorContent({ page, entries }: { page: InteriorPage; entries?: PublicContent }) {
  if (page.p === purchasingGuidePath) return <EnquiryGuide page={page} />;
  if (page.pending || page.t === "placeholder") return <Pending page={page} />;
  const listing = entries?.size ? publicListing(page, entries) : undefined;
  switch (page.t) {
    case "product": return <Product page={page} categoryOverride={page.categoryPath ? publicView(entries?.get(page.categoryPath)) : undefined} />;
    case "product-list": return <Catalog page={page} items={listing} categories={entries?.size ? publicCategories(entries) : undefined} />;
    case "case-list": return <ApplicationListing page={page} />;
    case "faq-list": case "news-list": return <ResourceListing page={page} items={listing} />;
    case "case": case "faq": case "article": return <Reading page={page} />;
    case "gallery": return <Gallery page={page} />;
    case "index": return <Directory page={page} cms={entries} />;
    default: return <><Heading page={page} kicker="Information" />
      <Section>{page.body ? <div className="rich" dangerouslySetInnerHTML={{ __html: archiveBodyHtml(page.body) }} /> : <Notice>Source content is pending.</Notice>}</Section></>;
  }
}
