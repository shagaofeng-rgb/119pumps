import Link from "next/link";
import { can, type AdminAccess } from "@/lib/admin/access";
import { analyticsReport, liveAnalytics, overview, reportNames, type AnalyticsReport } from "@/lib/admin/analytics";
import { atTime, one, type DateRange, type Filters } from "@/lib/admin/filters";
import { DateFilter, Empty, opsLink, PageHeading, PageNav, Panel, Status } from "./Frame";
import { AutoRefresh } from "./AutoRefresh";

const labels: Record<string, string> = {
  whatsapp_click: "WhatsApp", email_click: "邮箱", phone_click: "电话", address_click: "地图地址",
  download_click: "文件下载", cta_click: "联系按钮", quote_request: "产品询价",
  page_view: "页面访问", navigation_click: "跳转点击", navigation_complete: "到达页面",
  page_engagement: "停留", page_exit: "离开页面", product_view: "查看产品", category_view: "查看分类",
  form_view: "打开询盘表单", form_start: "开始填写", form_submit_attempt: "尝试提交", form_submit_error: "提交失败",
  web_vital: "页面性能",
};

export function Bars({ values, unit }: { values: { name: string; total: number }[]; unit: string }) {
  if (!values.length) return <Empty>这个时间范围内暂无数据。</Empty>;
  const max = Math.max(1, ...values.map((item) => item.total));
  return <div className="ops-chart" role="list" aria-label={unit}>{values.map(({ name, total }) =>
    <div className="ops-bar-row" role="listitem" key={name} title={name + " · " + total + " " + unit}>
      <span>{labels[name] ?? name}</span><div className="ops-bar-track" aria-hidden="true"><span style={{ width: `${Math.round(total / max * 100)}%` }} /></div>
      <strong>{total.toLocaleString("zh-CN")}</strong>
    </div>)}</div>;
}

export async function Dashboard({ access, range }: { access: AdminAccess; range: DateRange }) {
  if (!can(access.site.role, "analytics")) return <><PageHeading title="总览" /><Panel title="销售工作台">
    <Link className="ops-primary" href={opsLink("leads", access.site.slug)}>查看分配给我的询盘</Link>
  </Panel></>;
  const analytics = await overview(access.site.id, range);
  const { sessions, events, leads, trend, countries } = analytics;
  const delta = range.compare && sessions.previous ? `${((sessions.sessions - sessions.previous) / sessions.previous * 100).toFixed(1)}% 环比`
    : range.compare ? "上一周期无可比较会话" : "经同意的访客会话";
  const cards = [
    ["估算在线", sessions.active, "最近 120 秒内有活动"],
    ["会话", sessions.sessions, delta], ["浏览量", events.views, "第一方页面访问"],
    ["有效询盘", leads.count, "数据库中未标记无效的提交"],
    ["WhatsApp 点击", events.whatsapp, "点击次数"], ["邮箱点击", events.email, "点击次数"],
  ] as const;
  return <><PageHeading title="总览工作台" description="查看官网访问、行为和询盘。">
    <Status tone={process.env.ADMIN_PUBLIC_ANALYTICS === "true" ? "ok" : "muted"}>
      {process.env.ADMIN_PUBLIC_ANALYTICS === "true" ? "第一方采集已启用" : "第一方采集未启用"}
    </Status>
  </PageHeading><DateFilter site={access.site.slug} range={range} />
    <div className="ops-stats">{cards.map(([name, value, description]) =>
      <div className="ops-stat" key={name}><span>{name}</span><strong>{value.toLocaleString("zh-CN")}</strong><small>{description}</small></div>)}</div>
    <div className="ops-grid">
      <Panel title={analytics.granularity === "day" ? "会话趋势 · 按日" : "会话趋势 · 按月"}>
        <Bars values={trend.map(({ bucket, total }) => ({ name: bucket, total }))} unit="会话" />
      </Panel><Panel title="来源国家和地区"><Bars values={countries} unit="会话" /></Panel>
    </div>
    <Panel title="高意向行为" action={<Link href={opsLink("conversions", access.site.slug)}>查看转化行为</Link>}>
      <Bars unit="发生行为的会话" values={[
        { name: "查看产品", total: events.product }, { name: "点击询价入口", total: events.quote },
        { name: "开始填写表单", total: events.starts }, { name: "关联了成功询盘", total: leads.attributed },
      ].filter((step) => step.total > 0)} />
      <p className="ops-muted">各项独立统计，已成功落库的询盘以数据库为准。报表时区为 {range.timezone}。</p>
    </Panel>
  </>;
}

export async function AnalyticsPage({ access, report, params, range }: { access: AdminAccess; report: AnalyticsReport; params: Filters; range: DateRange }) {
  const data = await analyticsReport(access.site.id, range, report, params);
  const path = report === "conversions" ? report : `analytics/${report}`;
  const pageReport = report === "pages";
  return <><PageHeading title={reportNames[report]} description={`第一方统计 · ${range.timezone} · 基于已同意的访客`} />
    <DateFilter site={access.site.slug} range={range} />
    <Panel title={report === "conversions" ? "点击次数排行" : "当前页排行"}><Bars values={data.rows.slice(0, 12)} unit={pageReport ? "浏览" : report === "conversions" ? "次点击" : "会话"} /></Panel>
    <Panel title="明细">
      {data.rows.length ? <div className="ops-table-wrap"><table><thead><tr><th>{reportNames[report]}</th><th>{pageReport ? "浏览量" : report === "conversions" ? "次数" : "会话数"}</th><th>{pageReport || report === "conversions" ? "去重会话" : "估算访客"}</th>
        {pageReport && <><th>有效停留</th><th>可见时长</th><th>跳转 P75</th><th>网页指标 P75</th></>}</tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.name}><td>{labels[row.name] ?? row.name}</td><td>{row.total}</td><td>{row.unique_count}</td>
          {pageReport && <><td>{row.total && row.engaged ? `${(Number(row.engaged) / row.total / 1000).toFixed(1)} 秒` : "—"}</td>
            <td>{row.total && row.visible ? `${(Number(row.visible) / row.total / 1000).toFixed(1)} 秒` : "—"}</td>
            <td>{row.navigation == null ? "—" : `${row.navigation} ms（${row.navigation_samples} 次）`}</td>
            <td>{row.vital_samples ? <><span>LCP {row.lcp == null ? "—" : `${row.lcp} ms`}</span><br />
              <span>INP {row.inp == null ? "—" : `${row.inp} ms`}</span><br />
              <span>CLS {row.cls == null ? "—" : (row.cls / 1000).toFixed(3)}</span><br /><small>{row.vital_samples} 项测量</small></> : "—"}</td></>}</tr>)}</tbody>
      </table></div> : <Empty />}
      <PageNav path={path} site={access.site.slug} params={params} {...data} />
    </Panel>
    {pageReport && <Panel title="常见站内跳转">
      {data.routes.length ? <div className="ops-table-wrap"><table><thead><tr><th>来源页</th><th>目标页</th><th>到达次数</th><th>耗时 P75</th></tr></thead>
        <tbody>{data.routes.map((row) => <tr key={row.from + " " + row.to}><td>{row.from}</td><td>{row.to}</td><td>{row.count}</td><td>{row.p75} ms</td></tr>)}</tbody></table></div> : <Empty>暂无成功到达的跳转样本。</Empty>}
    </Panel>}
  </>;
}

export async function LivePage({ access, params }: { access: AdminAccess; params: Filters }) {
  const visit = one(params, "visit");
  const data = await liveAnalytics(access.site.id, params, visit);
  return <><PageHeading title="实时访客" description="最近 60 分钟的匿名会话。在线人数按最近 120 秒活动估算。"><AutoRefresh /></PageHeading>
    <div className="ops-stats"><div className="ops-stat"><span>估算在线</span><strong>{data.active}</strong></div>
      <div className="ops-stat"><span>最近 60 分钟</span><strong>{data.total}</strong></div></div>
    <Panel title="访客会话">
      {data.rows.length ? <div className="ops-table-wrap"><table><thead><tr><th>匿名会话</th><th>国家与设备</th><th>渠道</th><th>着陆页</th><th>当前页面</th><th>最后活动</th></tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.id}><td><Link href={opsLink("live", access.site.slug, { visit: row.id })}>{row.id.slice(0, 8)}</Link></td>
          <td>{row.country} · {row.device}</td><td>{row.channel}{row.campaign && <small> · {row.campaign}</small>}</td><td>{row.landing_path}</td>
          <td>{row.current_path}</td><td>{atTime(row.last_seen_at, access.site.timezone)}</td></tr>)}</tbody></table></div> : <Empty>当前暂无活跃会话。</Empty>}
      <PageNav path="live" site={access.site.slug} params={params} {...data} />
    </Panel>
    {visit && <Panel title="会话活动">
      {data.timeline.length ? <ol className="ops-timeline">{data.timeline.map((row) => <li key={row.id}>{atTime(row.occurred_at, access.site.timezone)} · {labels[row.type] ?? row.type} · {row.path}
        {row.target_path ? ` → ${row.target_path}` : ""}{row.duration_ms ? ` · ${row.duration_ms} ms` : ""}</li>)}</ol> : <Empty>暂无可显示的会话活动。</Empty>}
    </Panel>}
  </>;
}
