import { adminDb } from "@/lib/admin/db";
import { roleNames, type AdminAccess } from "@/lib/admin/access";
import { atTime, pageFilter, type Filters } from "@/lib/admin/filters";
import { AdminAccount } from "./AdminAccount";
import { Empty, PageHeading, PageNav, Panel, Status } from "./Frame";
import { SaveForm } from "./SaveForm";

export function AccountPage({ access }: { access: AdminAccess }) {
  return <><PageHeading title="我的账号" /><div className="ops-grid"><Panel title={access.identity.user.name}>
    <p>{access.identity.user.email}</p><p>{roleNames[access.site.role]}</p>
    <Status tone={access.identity.user.twoFactorEnabled ? "ok" : "muted"}>{access.identity.user.twoFactorEnabled ? "验证器已绑定" : "两步验证未启用"}</Status>
    <AdminAccount sessions /><AdminAccount />
  </Panel><Panel title="修改密码"><SaveForm endpoint="/api/v1/auth/change-password">
    <label>当前密码<input type="password" name="currentPassword" autoComplete="current-password" required /></label>
    <label>新密码<input type="password" name="newPassword" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
    <div><button className="ops-primary">更新密码</button></div>
  </SaveForm></Panel></div></>;
}

export async function SettingsPage({ access }: { access: AdminAccess }) {
  const { site } = access;
  const members = await adminDb()<{ name: string; role: keyof typeof roleNames }[]>`
    select u.name,m.role from admin_memberships m join admin_auth_users u on u.id=m.user_id
    where m.site_id = ${site.id} order by u.name limit 50
  `;
  return <><PageHeading title="站点设置" description={site.domain} /><div className="ops-grid"><Panel title="基本信息">
    <SaveForm endpoint={`/api/v1/sites?site=${site.slug}`} method="PATCH">
      <label>站点名称<input name="name" defaultValue={site.name} maxLength={80} required /></label>
      <label>报表时区<input name="timezone" defaultValue={site.timezone} maxLength={70} required /></label>
      <div><button className="ops-primary">保存设置</button></div>
    </SaveForm>
  </Panel><Panel title="站点成员">
    <div className="ops-table-wrap"><table><thead><tr><th>账号</th><th>角色</th></tr></thead>
      <tbody>{members.map((member, i) => <tr key={i}><td>{member.name}</td><td>{roleNames[member.role]}</td></tr>)}</tbody>
    </table></div>
  </Panel></div></>;
}

export async function AuditPage({ access, params }: { access: AdminAccess; params: Filters }) {
  const { site } = access;
  const filter = pageFilter(params);
  const db = adminDb();
  const [rows, [total]] = await Promise.all([
    db<{ id: string; action: string; target: string | null; actor: string | null; created_at: Date }[]>`
      select a.id, a.action, a.target, u.name as actor, a.created_at from admin_audit a
      left join admin_auth_users u on u.id=a.actor_id where a.site_id=${site.id}
      order by a.created_at desc,a.id desc limit ${filter.size} offset ${filter.offset}
    `,
    db<{ count: number }[]>`select count(*)::int as count from admin_audit where site_id=${site.id}`,
  ]);
  return <><PageHeading title="操作记录" description="当前站点的设置、发布和询盘处理记录。" /><Panel title="审计日志">
    {rows.length ? <div className="ops-table-wrap"><table><thead><tr><th>时间</th><th>操作</th><th>对象</th><th>操作人</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id}><td>{atTime(row.created_at, site.timezone)}</td><td>{row.action}</td><td>{row.target ?? "—"}</td><td>{row.actor ?? "系统"}</td></tr>)}</tbody>
    </table></div> : <Empty />}
    <PageNav path="audit" site={site.slug} params={params} {...filter} total={total.count} />
  </Panel></>;
}
