import { requireAdmin } from "@/lib/admin/access";
import { apiData } from "@/lib/admin/db";
import { failureResponse } from "@/lib/admin/http";
import { exportLeads, listLeads } from "@/lib/admin/leads";

export async function GET(request: Request) {
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const access = await requireAdmin(params.site, params.format === "csv" ? "leadExport" : "leads");
    if (params.format === "csv") {
      return new Response(await exportLeads(access, params), { headers: {
        "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="inquiries.csv"',
        "Cache-Control": "private, no-store",
      } });
    }
    return apiData(await listLeads(access, params));
  } catch (error) { return failureResponse(error); }
}
