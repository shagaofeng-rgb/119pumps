import { AdminError, requireAdmin } from "@/lib/admin/access";
import { adminDb, apiData } from "@/lib/admin/db";
import { adminMutation, failureResponse, inputText } from "@/lib/admin/http";

export async function GET(request: Request) {
  try {
    const { identity } = await requireAdmin(new URL(request.url).searchParams.get("site") ?? undefined);
    return apiData(identity.sites.map(({ slug, name, timezone, role }) => ({ slug, name, timezone, role })));
  } catch (error) { return failureResponse(error); }
}

export async function PATCH(request: Request) {
  return adminMutation(request, "settings", async ({ identity, site }, body) => {
    const name = inputText(body.name, 80, true);
    const timezone = inputText(body.timezone, 70, true);
    try { new Intl.DateTimeFormat("zh-CN", { timeZone: timezone }); } catch {
      throw new AdminError(400, "INVALID_TIMEZONE", "请输入有效的 IANA 时区，例如 Asia/Shanghai。");
    }
    await adminDb().begin(async (tx) => {
      await tx`update admin_sites set name = ${name}, timezone = ${timezone} where id = ${site.id}`;
      await tx`insert into admin_audit (site_id,actor_id,action,target) values (${site.id},${identity.user.id},'site.updated',${site.slug})`;
    });
    return { name, timezone };
  });
}
