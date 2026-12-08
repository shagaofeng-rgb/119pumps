import Link from "next/link";
import { can, type AdminAccess } from "@/lib/admin/access";
import { adminDb } from "@/lib/admin/db";
import { atTime, type DateRange } from "@/lib/admin/filters";
import { googleState, indexedSamples, type GoogleProvider } from "@/lib/admin/google";
import { Bars } from "./Analytics";
import { DateFilter, Empty, opsLink, PageHeading, Panel, Status } from "./Frame";
import { SaveForm } from "./SaveForm";

const titles = { ga4: "Google Analytics 4", gsc: "Google Search Console" };
const errors: Record<string, string> = {
  QUOTA: "配额暂时不足", ACCESS_DENIED: "属性授权不足", CREDENTIALS_REJECTED: "凭据已失效或配置错误",
  TRANSPORT: "连接失败", AUTH_OR_REQUEST: "认证或请求失败", NO_INSPECTION_RESULT: "Google 未返回索引检查结果",
};

async function SourcePanel({ access, provider, range }: { access: AdminAccess; provider: GoogleProvider; range: DateRange }) {
  const { site } = access;
  const { connected, row } = await googleState(site, provider);
  const data = row?.data;
  const search = new URLSearchParams({ site: site.slug, range: "custom", from: range.start, to: range.end });
  return <Panel title={titles[provider]} action={<Status tone={row?.error_code ? "warn" : row?.data.rows ? "ok" : "muted"}>
    {row?.error_code ? errors[row.error_code] ?? "同步失败" : !connected ? "未连接" : row?.data.rows ? "已同步" : "待同步"}
  </Status>}>
    {data?.range ? <><p className="ops-muted">请求期间 {data.range[0]} 至 {data.range[1]} · 数据截至 {row.data_through ?? "暂无"} · 同步 {atTime(row.synced_at, site.timezone)}</p>
      {provider === "ga4" && data.active !== undefined && <p>同步时近 30 分钟活跃用户 <strong>{data.active}</strong></p>}
      <Bars values={(data.rows ?? []).slice(-30).map((value) => ({ name: value.name, total: value.first }))} unit={provider === "ga4" ? "会话" : "点击"} />
      {provider === "gsc" && <div className="ops-grid">
        <GoogleRows rows={data.keywords ?? []} label="热门关键词" />
        <GoogleRows rows={data.pages ?? []} label="搜索曝光页面" />
      </div>}
    </> : <Empty>此数据源暂无已同步报表。</Empty>}
    {connected && can(site.role, "integrations") && <SaveForm endpoint={`/api/v1/google/${provider}?${search}`}>
      <div><button className="ops-button">同步{provider === "ga4" ? " GA4" : " Search Console"}</button></div>
    </SaveForm>}
  </Panel>;
}

function GoogleRows({ rows, label }: { rows: { name: string; first: number; second: number; third?: number }[]; label: string }) {
  return <section className="ops-stack"><h3>{label}</h3>{rows.length ? <div className="ops-table-wrap"><table>
    <thead><tr><th>名称</th><th>点击</th><th>展示</th><th>CTR</th><th>平均排名</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.name}><td>{row.name}</td><td>{row.first}</td><td>{row.second}</td>
      <td>{row.second ? (row.first / row.second * 100).toFixed(1) + "%" : "—"}</td><td>{row.third?.toFixed(1) ?? "—"}</td></tr>)}</tbody>
  </table></div> : <Empty />}</section>;
}

export function GooglePage({ access, range }: { access: AdminAccess; range: DateRange }) {
  return <><PageHeading title="Google 数据" description="第三方报表使用 Google 属性的统计口径和数据日期。" />
    <DateFilter site={access.site.slug} range={range} />
    <SourcePanel access={access} provider="ga4" range={range} />
    {can(access.site.role, "seo") && <SourcePanel access={access} provider="gsc" range={range} />}
  </>;
}

export async function SeoPage({ access }: { access: AdminAccess }) {
  const { site } = access;
  const db = adminDb();
  const [samples, consoleState, pages] = await Promise.all([
    indexedSamples(site.id), googleState(site, "gsc"),
    db<{ id: string; path: string; kind: string; title: string; noindex: boolean; generic: boolean }[]>`
      with live as (
        select id,path,kind,case when schedule_at<=now() then scheduled when archived_at is null then published end as doc
        from admin_content where site_id=${site.id}
      ) select id,path,kind, doc->>'title' as title,coalesce((doc->>'noindex')::boolean,false) as noindex,
        coalesce(nullif(doc->>'seoDescription',''),nullif(doc->>'summary','')) is null as generic from live
      where doc is not null and (doc->>'noindex'='true' or coalesce(nullif(doc->>'seoDescription',''),nullif(doc->>'summary','')) is null)
      order by path limit 20`,
  ]);
  return <><PageHeading title="SEO 中心" description="查看公开版本的搜索设置和已巡检样本。" />
    <div className="ops-grid">
      <Panel title="Google URL 巡检" action={<Status tone={consoleState.connected ? "ok" : "muted"}>{consoleState.connected ? "可查询" : "未连接"}</Status>}>
        <p>已查 {samples.checked} 个 URL · 索引样本 {samples.indexed} 个 · 最近请求失败 {samples.failed} 个</p>
        <p className="ops-muted">样本索引率 {samples.checked ? `${(samples.indexed / samples.checked * 100).toFixed(1)}%` : "—"}。仅包含实际巡检的 URL。</p>
        {consoleState.connected && can(site.role, "integrations") && <SaveForm endpoint={`/api/v1/google/inspect?site=${site.slug}`}>
          <label>官网 URL<input name="url" required maxLength={500} placeholder="https://www.119pumps.com/products" /></label>
          <div><button className="ops-button">查询 Google 已知版本</button></div>
        </SaveForm>}
      </Panel>
      <Panel title="站点地图">
        <p>已发布且允许索引的内容会进入站点地图。已有归档按原索引规则处理。</p>
        <Link href="/sitemap.xml" prefetch={false}>打开 XML 站点地图</Link>
        <Link href="https://search.google.com/search-console">打开 Google Search Console</Link>
      </Panel>
    </div>
    <Panel title="公开版本需核对的设置">
      {pages.length ? <div className="ops-table-wrap"><table><thead><tr><th>页面</th><th>设置</th><th>操作</th></tr></thead>
        <tbody>{pages.map((page) => <tr key={page.id}><td>{page.title}<p className="ops-muted">{page.path}</p></td>
          <td>{page.noindex && <Status tone="warn">已设 noindex</Status>} {page.generic && <Status>缺独立摘要</Status>}</td>
          <td><Link href={opsLink(page.kind === "product" ? "products" : page.kind === "category" ? "categories" : "content", site.slug, { edit: page.id })}>编辑</Link></td></tr>)}</tbody>
      </table></div> : <Empty>当前没有需要显示的内容设置。</Empty>}
    </Panel>
    <Panel title="最近 20 条巡检">
      {samples.recent.length ? <div className="ops-table-wrap"><table><thead><tr><th>URL</th><th>Google 状态</th><th>检查时间</th></tr></thead>
        <tbody>{samples.recent.map((row) => <tr key={row.report_key}><td>{row.data.inspection?.url ?? row.report_key.slice(8)}</td>
          <td>{row.error_code ? errors[row.error_code] ?? "请求失败" : row.data.inspection?.coverage || "未提供"}</td>
          <td>{atTime(row.attempted_at, site.timezone)}</td></tr>)}</tbody>
      </table></div> : <Empty>暂无巡检样本。</Empty>}
    </Panel>
  </>;
}
