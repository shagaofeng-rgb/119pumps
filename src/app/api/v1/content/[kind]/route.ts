import { requireAdmin } from "@/lib/admin/access";
import { cmsKind, cmsPermission, listContent, writeContent } from "@/lib/admin/cms";
import { apiData } from "@/lib/admin/db";
import { adminMutation, failureResponse } from "@/lib/admin/http";

export async function GET(request: Request, { params }: RouteContext<"/api/v1/content/[kind]">) {
  try {
    const kind = cmsKind((await params).kind);
    const filters = Object.fromEntries(new URL(request.url).searchParams);
    return apiData(await listContent(await requireAdmin(filters.site, cmsPermission(kind)), kind, filters));
  } catch (error) { return failureResponse(error); }
}

export async function POST(request: Request, { params }: RouteContext<"/api/v1/content/[kind]">) {
  try {
    const kind = cmsKind((await params).kind);
    return adminMutation(request, cmsPermission(kind), (access, body) => writeContent(access, kind, body), 65000);
  } catch (error) { return failureResponse(error); }
}
