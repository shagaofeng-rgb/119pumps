import { AdminError, requireAdmin } from "@/lib/admin/access";
import { apiData } from "@/lib/admin/db";
import { adminMutation, failureResponse } from "@/lib/admin/http";
import { getLead, updateLead } from "@/lib/admin/leads";

export async function GET(request: Request, { params }: RouteContext<"/api/v1/leads/[reference]">) {
  try {
    const { reference } = await params;
    const access = await requireAdmin(new URL(request.url).searchParams.get("site") ?? undefined, "leads");
    const lead = await getLead(access, reference);
    if (!lead) throw new AdminError(404, "LEAD_NOT_FOUND", "没有找到该询盘。");
    return apiData(lead);
  } catch (error) { return failureResponse(error); }
}

export async function PATCH(request: Request, { params }: RouteContext<"/api/v1/leads/[reference]">) {
  const { reference } = await params;
  return adminMutation(request, "leads", (access, body) => updateLead(access, reference, body));
}
