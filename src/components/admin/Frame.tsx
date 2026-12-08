import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { can, roleNames, type AdminAccess, type Capability, type Membership } from "@/lib/admin/access";
import { one, rangeChoices, type DateRange, type Filters } from "@/lib/admin/filters";
import { AdminAccount } from "./AdminAccount";

export const navigation: { key: string; label: string; icon: string; requires?: Capability }[] = [
  { key: "dashboard", label: "总览", icon: "gauge" },
  { key: "live", label: "实时访客", icon: "monitor", requires: "analytics" },
  { key: "analytics/audience", label: "受众", icon: "map-pin", requires: "analytics" },
  { key: "analytics/channels", label: "渠道", icon: "compass", requires: "analytics" },
  { key: "analytics/pages", label: "页面表现", icon: "layers", requires: "analytics" },
  { key: "conversions", label: "转化行为", icon: "zap", requires: "analytics" },
  { key: "leads", label: "询盘", icon: "mail", requires: "leads" },
  { key: "products", label: "产品", icon: "boxes", requires: "catalog" },
  { key: "categories", label: "分类", icon: "list", requires: "catalog" },
  { key: "content", label: "新闻与内容", icon: "newspaper", requires: "content" },
  { key: "media", label: "素材库", icon: "image", requires: "catalog" },
  { key: "seo", label: "SEO", icon: "search", requires: "seo" },
  { key: "google", label: "Google 数据", icon: "files", requires: "analytics" },
  { key: "settings", label: "站点设置", icon: "settings", requires: "settings" },
  { key: "audit", label: "操作记录", icon: "clipboard-list", requires: "audit" },
  { key: "account", label: "我的账号", icon: "shield-check" },
];

export function opsLink(key: string, site: string, options: Record<string, string | number | undefined> = {}) {
  const params = new URLSearchParams({ site });
  for (const [name, value] of Object.entries(options)) if (name !== "site" && value !== undefined && value !== "") params.set(name, String(value));
  return `/admin/${key}?${params}`;
}

function OpsIcon({ name }: { name: string }) {
  return <Image src={`/interior/icons/${name}.svg`} width={17} height={17} alt="" unoptimized />;
}

function Nav({ current, site }: { current: string; site: Membership }) {
  return <nav className="ops-nav" aria-label="后台导航">{navigation.filter((item) => !item.requires || can(site.role, item.requires)).map((item) =>
    <Link key={item.key} href={opsLink(item.key, site.slug)} prefetch={false}
      aria-current={current === item.key ? "page" : undefined}><OpsIcon name={item.icon} />{item.label}</Link>)}</nav>;
}

export function Frame({ access, current, children, range }: { access: AdminAccess; current: string; children: ReactNode; range?: DateRange }) {
  const { identity, site } = access;
  const label = navigation.find((item) => item.key === current)?.label ?? "工作台";
  return <div className="ops-shell">
    <aside className="ops-sidebar"><Link href={opsLink("dashboard", site.slug)} className="ops-brand"><span>119</span>119PUMPS</Link>
      <p className="ops-side-label">官网运营</p><Nav current={current} site={site} /></aside>
    <div className="ops-workspace">
      <header className="ops-top">
        <details className="ops-mobile-nav"><summary>菜单</summary><Nav current={current} site={site} /></details>
        <div className="ops-breadcrumb"><Link href={opsLink("dashboard", site.slug)} prefetch={false}>{site.name}</Link><span aria-hidden="true">/</span><span>{label}</span></div>
        <div className="ops-top-actions">
          {range && <span className="ops-top-date">{range.start} — {range.end}</span>}
          {identity.sites.length > 1 && <details className="ops-sites"><summary>切换站点</summary>
            <div>{identity.sites.map((entry) => <Link key={entry.id} href={opsLink("dashboard", entry.slug)}>{entry.name}</Link>)}</div>
          </details>}
          <details className="ops-user"><summary><span className="ops-avatar">{identity.user.name.slice(0, 1).toUpperCase()}</span>
            <span className="ops-user-name">{identity.user.name}</span></summary>
            <div><p>{roleNames[site.role]}</p><Link href={opsLink("account", site.slug)}>我的账号</Link><AdminAccount /></div>
          </details>
        </div>
      </header>
      <main className="ops-main" id="ops-content">{children}</main>
    </div>
  </div>;
}

export function PageHeading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="ops-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}

export function Panel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="ops-panel"><div className="ops-panel-head"><h2>{title}</h2>{action}</div>{children}</section>;
}

export function Empty({ children = "当前没有符合条件的记录。" }: { children?: ReactNode }) {
  return <p className="ops-empty">{children}</p>;
}

export function Status({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "ok" | "warn" | "bad" }) {
  return <span className={`ops-status ops-status-${tone}`}>{children}</span>;
}

export function DateFilter({ site, range }: { site: string; range: DateRange }) {
  return <form className="ops-filter" method="get" aria-label="报表时间范围">
    <input type="hidden" name="site" value={site} />
    <label>时间范围<select name="range" defaultValue={range.preset}>{rangeChoices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
    <label>开始日<input type="date" name="from" defaultValue={range.start} /></label>
    <label>结束日<input type="date" name="to" defaultValue={range.end} /></label>
    <label className="ops-check"><input type="checkbox" name="compare" value="1" defaultChecked={range.compare} />比较上一周期</label>
    <button className="ops-button" type="submit">应用</button>
  </form>;
}

export function PageNav({ path, site, params, page, size, total }: {
  path: string; site: string; params: Filters; page: number; size: number; total: number;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const preserve = Object.fromEntries(Object.keys(params).filter((key) => !["page", "site"].includes(key)).map((key) => [key, one(params, key)]));
  return <nav className="ops-pages" aria-label="分页">
    <span>共 {total.toLocaleString("zh-CN")} 条 · 第 {page} / {pages} 页</span>
    <div>
      {page > 1 && <Link className="ops-button" href={opsLink(path, site, { ...preserve, size, page: page - 1 })} prefetch={false}>上一页</Link>}
      {page < pages && <Link className="ops-button" href={opsLink(path, site, { ...preserve, size, page: page + 1 })} prefetch={false}>下一页</Link>}
    </div>
  </nav>;
}

export function ListFilter({ site, q, size, children }: { site: string; q: string; size: number; children?: ReactNode }) {
  return <form className="ops-filter" method="get" aria-label="筛选记录"><input type="hidden" name="site" value={site} />
    <label>搜索<input name="q" type="search" defaultValue={q} maxLength={120} /></label>{children}
    <label>每页<select name="size" defaultValue={size}>{[10, 20, 50].map((n) => <option key={n}>{n}</option>)}</select></label>
    <button className="ops-button">筛选</button>
  </form>;
}
