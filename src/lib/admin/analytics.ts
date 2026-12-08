import "server-only";
import { adminDb } from "./db";
import { pageFilter, type DateRange, type Filters } from "./filters";
import { trackedClicks } from "./analytics-fields";
import { uuid } from "./http";

export type AnalyticsReport = "audience" | "channels" | "pages" | "conversions";
export const reportNames: Record<AnalyticsReport, string> = {
  audience: "受众", channels: "渠道", pages: "页面表现", conversions: "转化行为",
};

export async function analyticsReport(site: string, date: DateRange, report: AnalyticsReport, params: Filters) {
  const db = adminDb();
  const filter = pageFilter(params);
  const names = "%" + filter.q + "%";
  const time = (field: "started_at" | "occurred_at") => db`
    ${db(field)} >= (${date.start}::text::date::timestamp at time zone ${date.timezone})
    and ${db(field)} < (${date.next}::text::date::timestamp at time zone ${date.timezone})`;
  const field = report === "audience" ? db("country") : db("channel");
  const grouped = report === "audience" || report === "channels" ? db`
    select ${field} as name, count(*)::int as total, count(distinct visitor_id)::int as unique_count
    from admin_visits where site_id=${site} and ${time("started_at")} and ${field} ilike ${names} group by 1
  ` : report === "pages" ? db`
    select path as name, count(*) filter (where type='page_view')::int as total,
      count(distinct session_id)::int as unique_count,
      sum(duration_ms) filter (where type='page_engagement')::bigint as engaged,
      sum(visible_ms) filter (where type='page_engagement')::bigint as visible,
      percentile_cont(0.75) within group (order by duration_ms) filter (where type='navigation_complete')::int as navigation,
      count(*) filter (where type='navigation_complete')::int as navigation_samples,
      percentile_cont(0.75) within group (order by duration_ms) filter (where type='web_vital' and placement='lcp')::int as lcp,
      percentile_cont(0.75) within group (order by duration_ms) filter (where type='web_vital' and placement='inp')::int as inp,
      percentile_cont(0.75) within group (order by duration_ms) filter (where type='web_vital' and placement='cls')::int as cls,
      count(*) filter (where type='web_vital' and placement in ('lcp','inp','cls'))::int as vital_samples
    from admin_events where site_id=${site} and ${time("occurred_at")} and path ilike ${names} group by path
  ` : db`
    select type as name, count(*)::int as total, count(distinct session_id)::int as unique_count
    from admin_events where site_id=${site} and ${time("occurred_at")} and type=any(${trackedClicks}) and type ilike ${names} group by type
  `;
  const [rows, [summary], routes] = await Promise.all([
    db<{ name: string; total: number; unique_count: number; engaged?: string; visible?: string; navigation?: number | null;
      navigation_samples?: number; lcp?: number | null; inp?: number | null; cls?: number | null; vital_samples?: number }[]>`
      select * from (${grouped}) as metrics order by total desc,name limit ${filter.size} offset ${filter.offset}`,
    db<{ total: number }[]>`select count(*)::int as total from (${grouped}) as metrics`,
    report === "pages" ? db<{ from: string; to: string; count: number; p75: number }[]>`
      select target_path as "from",path as "to",count(*)::int as count,
        percentile_cont(.75) within group(order by duration_ms)::int as p75
      from admin_events where site_id=${site} and ${time("occurred_at")} and type='navigation_complete' and target_path is not null
        and (path ilike ${names} or target_path ilike ${names}) group by target_path,path order by count desc,path,target_path limit 12` : [],
  ]);
  return { rows, routes, total: summary.total, ...filter,
    meta: { source: "first_party", timezone: date.timezone, start: date.start, end: date.end, updated_at: new Date().toISOString(), estimated: true } };
}

export async function overview(site: string, date: DateRange) {
  const db = adminDb();
  const start = db`(${date.start}::text::date::timestamp at time zone ${date.timezone})`;
  const end = db`(${date.next}::text::date::timestamp at time zone ${date.timezone})`;
  const before = db`(${date.previous}::text::date::timestamp at time zone ${date.timezone})`;
  const granularity = date.next.slice(0, 7) === date.start.slice(0, 7) ||
    new Date(date.next).valueOf() - new Date(date.start).valueOf() <= 40 * 86400000 ? "day" : "month";
  const [[sessions], [events], [leads], trend, countries] = await Promise.all([
    db<{ sessions: number; visitors: number; active: number; previous: number }[]>`
      select count(*) filter(where started_at>=${start} and started_at<${end})::int as sessions,
        count(distinct visitor_id) filter(where started_at>=${start} and started_at<${end})::int as visitors,
        count(*) filter(where last_seen_at > now()-interval '2 minutes')::int as active,
        count(*) filter(where started_at>=${before} and started_at<${start})::int as previous
      from admin_visits where site_id=${site} and (started_at >= ${before} or last_seen_at > now()-interval '2 minutes')`,
    db<{ views: number; whatsapp: number; email: number; product: number; quote: number; starts: number }[]>`
      select count(*) filter(where type='page_view')::int as views, count(*) filter(where type='whatsapp_click')::int as whatsapp,
        count(*) filter(where type='email_click')::int as email, count(distinct session_id) filter(where type='product_view')::int as product,
        count(distinct session_id) filter(where type in ('quote_request','cta_click'))::int as quote,
        count(distinct session_id) filter(where type='form_start')::int as starts
      from admin_events where site_id=${site} and occurred_at>=${start} and occurred_at<${end}`,
    db<{ count: number; attributed: number }[]>`
      select count(*)::int as count, count(distinct analytics_session)::int as attributed
      from pump_inquiries where site_id=${site} and status!='invalid' and created_at>=${start} and created_at<${end}`,
    db<{ bucket: string; total: number }[]>`
      select date_trunc(${granularity},started_at at time zone ${date.timezone})::date::text as bucket,count(*)::int as total
      from admin_visits where site_id=${site} and started_at>=${start} and started_at<${end} group by 1 order by 1`,
    db<{ name: string; total: number }[]>`
      select country as name,count(*)::int as total from admin_visits
      where site_id=${site} and started_at>=${start} and started_at<${end} group by 1 order by total desc,name limit 10`,
  ]);
  return { sessions, events, leads, trend, countries, granularity };
}

export async function liveAnalytics(site: string, params: Filters, visit?: string) {
  const db = adminDb();
  const filter = pageFilter(params);
  const results = await Promise.all([
    db<{ id: string; country: string; device: string; channel: string; campaign: string; landing_path: string; current_path: string; started_at: Date; last_seen_at: Date; active: boolean }[]>`
      select id,country,device,channel,campaign,landing_path,current_path,started_at,last_seen_at,
        last_seen_at>now()-interval '2 minutes' as active
      from admin_visits where site_id=${site} and last_seen_at>now()-interval '60 minutes'
      order by last_seen_at desc,id limit ${filter.size} offset ${filter.offset}`,
    db<{ total: number; active: number }[]>`
      select count(*)::int as total,count(*) filter(where last_seen_at>now()-interval '2 minutes')::int as active
      from admin_visits where site_id=${site} and last_seen_at>now()-interval '60 minutes'`,
    visit && uuid.test(visit) ? db<{ id: string; type: string; path: string; target_path: string | null; duration_ms: number; occurred_at: Date }[]>`
      select id,type,path,target_path,duration_ms,occurred_at from admin_events
      where site_id=${site} and session_id=${visit} order by occurred_at desc,id limit 70` : [],
  ]);
  return { rows: results[0], ...filter, ...results[1][0], timeline: results[2] };
}
