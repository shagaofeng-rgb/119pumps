import { AdminError, requireAdmin } from "@/lib/admin/access";
import { analyticsReport, overview, liveAnalytics, reportNames, type AnalyticsReport } from "@/lib/admin/analytics";
import { apiData } from "@/lib/admin/db";
import { dateRange } from "@/lib/admin/filters";
import { failureResponse } from "@/lib/admin/http";

export async function GET(request: Request, context: RouteContext<"/api/v1/analytics/[report]">) {
  try {
    const { report } = await context.params;
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const { site } = await requireAdmin(params.site, "analytics");
    const range = dateRange(params, site.timezone);
    if (report === "overview") return apiData(await overview(site.id, range));
    if (report === "live") return apiData(await liveAnalytics(site.id, params, params.visit));
    if (!Object.hasOwn(reportNames, report)) throw new AdminError(404, "NOT_FOUND", "没有找到该报表。");
    return apiData(await analyticsReport(site.id, range, report as AnalyticsReport, params));
  } catch (error) { return failureResponse(error); }
}
