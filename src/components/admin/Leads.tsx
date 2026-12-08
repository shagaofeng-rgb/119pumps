import Link from "next/link";
import { can, type AdminAccess } from "@/lib/admin/access";
import { atTime, one, type Filters } from "@/lib/admin/filters";
import { getLead, leadStates, listLeads } from "@/lib/admin/leads";
import { Empty, ListFilter, opsLink, PageHeading, PageNav, Panel, Status } from "./Frame";
import { SaveForm } from "./SaveForm";

export async function LeadsPage({ access, params }: { access: AdminAccess; params: Filters }) {
  const selected = one(params, "lead");
  const { site } = access;
  const [data, details] = await Promise.all([listLeads(access, params), selected ? getLead(access, selected) : undefined]);
  const status = one(params, "status") ?? "";
  const query = new URLSearchParams({ site: site.slug, format: "csv", q: data.q, status });
  return <><PageHeading title="询盘" description="查看网站提交的真实询盘，更新状态和跟进记录。">
    {can(site.role, "leadExport") && <a className="ops-button" href={`/api/v1/leads?${query}`}>导出筛选结果</a>}</PageHeading>
    <ListFilter site={site.slug} {...data}><label>状态<select name="status" defaultValue={status}><option value="">全部状态</option>
      {Object.entries(leadStates).map(([key, state]) => <option key={key} value={key}>{state}</option>)}
    </select></label></ListFilter>
    <Panel title="收件箱">
      {data.rows.length ? <div className="ops-table-wrap"><table><thead><tr><th>询盘编号</th><th>产品</th><th>邮箱</th><th>状态</th><th>负责人</th><th>来源</th><th>时间</th></tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.reference}><td><Link prefetch={false} href={opsLink("leads", site.slug, { ...params, lead: row.reference } as Record<string, string>)}>{row.reference}</Link></td>
          <td>{row.product_name}</td><td>{row.email}</td><td><Status tone={row.status === "new" ? "warn" : row.status === "won" ? "ok" : "muted"}>{leadStates[row.status]}</Status></td>
          <td>{row.owner_name ?? "待分配"}</td><td>{row.channel ?? "未关联"}</td><td>{atTime(row.created_at, site.timezone)}</td></tr>)}</tbody></table></div> : <Empty>当前暂无符合筛选条件的询盘。</Empty>}
      <PageNav path="leads" site={site.slug} params={params} {...data} /></Panel>
    {selected && (details ? <LeadDetails access={access} details={details} /> : <Panel title="询盘详情"><Empty>没有找到该询盘。</Empty></Panel>)}
  </>;
}

function LeadDetails({ access, details }: { access: AdminAccess; details: NonNullable<Awaited<ReturnType<typeof getLead>>> }) {
  const { lead, activities, owners } = details;
  const { site } = access;
  return <div className="ops-grid">
    <Panel title={lead.reference} action={<Status>{leadStates[lead.status]}</Status>}>
      <p>{lead.product_name} · {atTime(lead.created_at, site.timezone)}</p>
      <p>{lead.email} · {lead.channel ?? "来源未关联"}{lead.country ? ` · ${lead.country}` : ""}</p>
      <p className="ops-pre">{lead.requirements}</p>
      <p className="ops-muted">邮件通知 {lead.notification_accepted_at ? "已由发信服务受理" : lead.notification_last_error ? "发送失败，待处理" : "等待发信"}</p>
      <SaveForm key={lead.updated_at.toISOString()} endpoint={`/api/v1/leads/${lead.reference}?site=${site.slug}`} method="PATCH">
        <input type="hidden" name="updated_at" value={lead.updated_at.toISOString()} />
        <div className="ops-form-grid"><label>状态<select name="status" defaultValue={lead.status}>
          {Object.entries(leadStates).map(([key, state]) => <option key={key} value={key}>{state}</option>)}</select></label>
          {can(site.role, "leadAssign") && <label>负责人<select name="owner_id" defaultValue={lead.owner_id ?? ""}>
            <option value="">待分配</option>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
          </select></label>}
        </div><label>下次跟进<input type="date" name="follow_up_on" /></label>
        <label>跟进备注<textarea name="note" rows={3} maxLength={1500} /></label>
        <div><button className="ops-primary">保存跟进</button></div>
      </SaveForm></Panel>
    <Panel title="跟进记录">{activities.length ? <ol className="ops-timeline">{activities.map((log) => <li key={log.id}>
      <strong>{leadStates[log.status]} · {log.actor ?? "管理员"}</strong><p>{atTime(log.created_at, site.timezone)}</p>
      {log.note && <p className="ops-pre">{log.note}</p>}{log.follow_up_on && <p>下次跟进 {log.follow_up_on}</p>}
    </li>)}</ol> : <Empty>暂无跟进记录。</Empty>}</Panel>
  </div>;
}
