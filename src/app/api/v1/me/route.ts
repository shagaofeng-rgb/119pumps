import { AdminError, requireAdmin } from "@/lib/admin/access";
import { apiData, apiError } from "@/lib/admin/db";

export async function GET(request: Request) {
  try {
    const access = await requireAdmin(new URL(request.url).searchParams.get("site") ?? undefined);
    return apiData({ name: access.identity.user.name, role: access.site.role, site: access.site.slug });
  } catch (error) {
    if (error instanceof AdminError) return apiError(error.code, error.message, error.status);
    return apiError("BACKEND_UNAVAILABLE", "数据服务暂不可用。", 503);
  }
}
