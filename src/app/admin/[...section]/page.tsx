import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { AdminError, enforceSite, identifyAdmin } from "@/lib/admin/access";
import { dateRange, one } from "@/lib/admin/filters";
import { Frame, PageHeading, navigation, opsLink } from "@/components/admin/Frame";
import { AccountPage, AuditPage, SettingsPage } from "@/components/admin/Settings";
import { AnalyticsPage, Dashboard, LivePage } from "@/components/admin/Analytics";
import type { AnalyticsReport } from "@/lib/admin/analytics";
import { LeadsPage } from "@/components/admin/Leads";
import { CatalogPage, MediaPage } from "@/components/admin/Catalog";
import { GooglePage, SeoPage } from "@/components/admin/Google";

export default async function AdminPage({ params, searchParams }: PageProps<"/admin/[...section]">) {
  const [{ section }, filters] = await Promise.all([params, searchParams]);
  const key = section.join("/");
  const item = navigation.find((entry) => entry.key === key);
  if (!item) notFound();
  const identity = await identifyAdmin();
  if (!identity) redirect("/login");
  let access;
  try {
    access = enforceSite(identity, one(filters, "site"), item.requires);
  } catch (error) {
    if (!(error instanceof AdminError)) throw error;
    if (error.code === "MFA_REQUIRED") redirect("/login" + (one(filters, "site") ? "?site=" + encodeURIComponent(one(filters, "site") ?? "") : ""));
    return <main className="ops-standalone"><PageHeading title="需要访问权限" description={error.message} />
      {identity.sites[0] && <Link className="ops-button" href={opsLink("dashboard", identity.sites[0].slug)}>返回工作台</Link>}</main>;
  }
  const range = dateRange(filters, access.site.timezone);
  const report = key.startsWith("analytics/") || key === "conversions" ? section.at(-1) as AnalyticsReport : undefined;
  return <Frame access={access} current={key} range={key === "dashboard" || key === "google" || report ? range : undefined}>
    {key === "account" ? <AccountPage access={access} /> : key === "settings" ? <SettingsPage access={access} /> :
      key === "dashboard" ? <Dashboard access={access} range={range} /> : key === "live" ? <LivePage access={access} params={filters} /> :
      report ? <AnalyticsPage access={access} report={report} params={filters} range={range} /> :
      key === "leads" ? <LeadsPage access={access} params={filters} /> :
      key === "products" || key === "categories" || key === "content" ?
        <CatalogPage access={access} params={filters} kind={key === "products" ? "product" : key === "categories" ? "category" : "article"} /> :
      key === "media" ? <MediaPage access={access} params={filters} /> :
      key === "google" ? <GooglePage access={access} range={range} /> : key === "seo" ? <SeoPage access={access} /> :
      <AuditPage access={access} params={filters} />}
  </Frame>;
}
