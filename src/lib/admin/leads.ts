import "server-only";
import { inquiryReference } from "@/lib/inquiry-fields";
import { AdminError, can, type AdminAccess } from "./access";
import { adminDb } from "./db";
import { pageFilter, one, validDay, type Filters } from "./filters";
import { inputText } from "./http";

export const leadStates = {
  new: "新询盘", verified: "已核验", contacted: "已联系", qualified: "有效线索",
  quoted: "已报价", negotiating: "洽谈中", won: "已成交", lost: "已失单", invalid: "无效",
} as const;
type LeadState = keyof typeof leadStates;

type LeadRow = {
  reference: string; created_at: Date; updated_at: Date; product_name: string; product_path: string | null;
  email: string; status: LeadState; owner_id: string | null; owner_name: string | null;
  requirements: string; notification_accepted_at: Date | null; notification_last_error: string | null;
  analytics_session: string | null; channel: string | null; country: string | null;
};

function leadScope(access: AdminAccess, params: Filters) {
  const db = adminDb();
  const q = pageFilter(params).q;
  const pattern = "%" + q + "%";
  const requested = one(params, "status");
  const status = requested && Object.hasOwn(leadStates, requested) ? requested : undefined;
  const own = access.site.role === "sales";
  return db`p.site_id=${access.site.id}
    ${own ? db`and p.owner_id=${access.identity.user.id}` : db``}
    ${status ? db`and p.status=${status}` : db``}
    ${q ? db`and (p.reference ilike ${pattern} or p.email ilike ${pattern} or p.product_name ilike ${pattern})` : db``}`;
}

export async function listLeads(access: AdminAccess, params: Filters) {
  const db = adminDb();
  const filter = pageFilter(params);
  const scope = leadScope(access, params);
  const [rows, [count]] = await Promise.all([
    db<Pick<LeadRow, "reference" | "email" | "product_name" | "owner_name" | "status" | "created_at" | "channel">[]>`
      select p.reference,p.email,p.product_name,p.status,p.created_at,u.name as owner_name,v.channel
      from pump_inquiries p left join admin_auth_users u on u.id=p.owner_id
      left join admin_visits v on v.site_id=p.site_id and v.id=p.analytics_session
      where ${scope} order by p.created_at desc,p.reference limit ${filter.size} offset ${filter.offset}`,
    db<{ count: number }[]>`select count(*)::int as count from pump_inquiries p where ${scope}`,
  ]);
  return { rows, ...filter, total: count.count };
}

export async function getLead(access: AdminAccess, reference: string) {
  if (!inquiryReference.test(reference)) return;
  const db = adminDb();
  const [lead] = await db<LeadRow[]>`
    select p.reference,p.created_at,p.updated_at,p.product_name,p.product_path,p.email,p.status,p.owner_id,
      p.requirements,p.notification_accepted_at,p.notification_last_error,p.analytics_session,u.name as owner_name,v.channel,v.country
    from pump_inquiries p left join admin_auth_users u on u.id=p.owner_id
    left join admin_visits v on v.site_id=p.site_id and v.id=p.analytics_session
    where p.reference=${reference} and ${leadScope(access,{})}`;
  if (!lead) return;
  const [activities, owners] = await Promise.all([
    db<{ id: string; note: string; created_at: Date; follow_up_on: string | null; status: LeadState; actor: string | null }[]>`
      select a.id,a.note,a.created_at,a.follow_up_on::text,a.status,u.name as actor
      from admin_inquiry_activity a left join admin_auth_users u on u.id=a.actor_id
      where a.site_id=${access.site.id} and a.reference=${reference}
      order by a.created_at desc,a.id desc limit 50`,
    can(access.site.role, "leadAssign") ? db<{ id: string; name: string }[]>`
      select u.id,u.name from admin_memberships m join admin_auth_users u on u.id=m.user_id
      where m.site_id=${access.site.id} and m.role in ('sales','site_admin','super_admin') order by u.name limit 100` : [],
  ]);
  return { lead, activities, owners };
}

export async function updateLead(access: AdminAccess, reference: string, body: Record<string, unknown>) {
  const status = inputText(body.status, 20, true);
  const note = inputText(body.note, 1500);
  const next = inputText(body.follow_up_on, 10);
  const expected = inputText(body.updated_at, 40, true);
  const assign = can(access.site.role, "leadAssign");
  const owner = assign ? inputText(body.owner_id, 100) : "";
  if (!inquiryReference.test(reference) || !Object.hasOwn(leadStates, status) || (next && !validDay(next))) {
    throw new AdminError(400, "INVALID_LEAD", "请核对询盘编号、状态和跟进日期。");
  }
  const db = adminDb();
  return db.begin(async (tx) => {
    const [current] = await tx<{ updated_at: Date; owner_id: string | null }[]>`
      select p.updated_at,p.owner_id from pump_inquiries p where p.reference=${reference} and ${leadScope(access,{})} for update`;
    if (!current) throw new AdminError(404, "LEAD_NOT_FOUND", "没有找到该询盘。");
    if (current.updated_at.toISOString() !== expected) throw new AdminError(409, "VERSION_CONFLICT", "这条询盘已更新，请重新打开后再保存。");
    if (owner) {
      const [member] = await tx`select role from admin_memberships
        where site_id=${access.site.id} and user_id=${owner} and role in ('sales','site_admin','super_admin')`;
      if (!member) throw new AdminError(400, "INVALID_OWNER", "负责人必须是此站点的销售或管理员。");
    }
    await tx`update pump_inquiries set status=${status}, owner_id=${assign ? owner || null : current.owner_id}, updated_at=now()
      where site_id=${access.site.id} and reference=${reference}`;
    await tx`insert into admin_inquiry_activity (site_id,reference,actor_id,note,status,follow_up_on)
      values (${access.site.id},${reference},${access.identity.user.id},${note},${status},${next || null}::text::date)`;
    await tx`insert into admin_audit (site_id,actor_id,action,target)
      values (${access.site.id},${access.identity.user.id},'inquiry.updated',${reference})`;
    return { reference, status };
  });
}

export function csvValue(input: unknown) {
  let value = String(input ?? "");
  if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}

export async function exportLeads(access: AdminAccess, params: Filters) {
  const db = adminDb();
  const rows = await db<Pick<LeadRow, "reference" | "product_name" | "email" | "status" | "created_at" | "owner_name">[]>`
    select p.reference,p.product_name,p.email,p.status,p.created_at,u.name as owner_name from pump_inquiries p
    left join admin_auth_users u on u.id=p.owner_id where ${leadScope(access, params)}
    order by p.created_at desc,p.reference limit 5001`;
  if (rows.length > 5000) throw new AdminError(422, "EXPORT_TOO_LARGE", "导出数量超过 5,000 条，请缩小筛选范围。");
  await db`insert into admin_audit (site_id,actor_id,action,target)
    values (${access.site.id},${access.identity.user.id},'inquiry.exported',${String(rows.length)})`;
  return "\uFEFF" + [
    ["Reference", "Product", "Email", "Status", "Owner", "Created UTC"],
    ...rows.map((row) => [row.reference, row.product_name, row.email, row.status, row.owner_name, row.created_at.toISOString()]),
  ].map((row) => row.map(csvValue).join(",")).join("\r\n");
}
