import Link from "next/link";
import Image from "next/image";
import { can, type AdminAccess } from "@/lib/admin/access";
import { contentStatus, getEditorData, getEntry, listContent, type Entry } from "@/lib/admin/cms";
import { emptyContent, mediaPathFormat, nameByKind, sectionByKind, type ContentKind } from "@/lib/admin/cms-fields";
import { adminDb } from "@/lib/admin/db";
import { atTime, one, pageFilter, type Filters } from "@/lib/admin/filters";
import { Empty, ListFilter, opsLink, PageHeading, PageNav, Panel, Status } from "./Frame";
import { SaveForm } from "./SaveForm";
import { CopyPath } from "./CopyPath";

const states: Record<string, string> = { archive: "归档内容", published: "已发布", draft: "草稿", scheduled: "已排期", archived: "已下架" };

export async function CatalogPage({ access, params, kind }: { access: AdminAccess; params: Filters; kind: ContentKind }) {
  const { site } = access;
  const section = sectionByKind[kind];
  const edit = one(params, "edit");
  if (edit) {
    const entry = edit === "new" ? undefined : await getEntry(site.id, kind, edit);
    return <><PageHeading title={(entry ? "编辑" : "新建") + nameByKind[kind]}>
      <Link className="ops-button" href={opsLink(section, site.slug)}>返回列表</Link></PageHeading>
      {edit === "new" || entry ? <Editor access={access} kind={kind} entry={entry} preview={one(params, "preview") === "1"} /> : <Empty>没有找到该内容。</Empty>}</>;
  }
  const data = await listContent(access, kind, params);
  return <><PageHeading title={kind === "article" ? "新闻与内容" : nameByKind[kind] + "管理"} description={kind === "article" ? "管理新闻草稿和已发布内容。" : "管理草稿、公开版本和发布排期。"}>
    <Link className="ops-primary" href={opsLink(section, site.slug, { edit: "new" })}>新建{nameByKind[kind]}</Link></PageHeading>
    <ListFilter site={site.slug} {...data}><label>状态<select name="status" defaultValue={one(params, "status") ?? ""}>
      <option value="">全部状态</option>{Object.entries(states).filter(([state]) => state !== "archive" && (kind !== "article" || state !== "scheduled")).map(([state, label]) =>
        <option key={state} value={state}>{label}</option>)}
    </select></label></ListFilter>
    <Panel title={nameByKind[kind] + "列表"}>
      {data.rows.length ? <div className="ops-table-wrap"><table><thead><tr><th>标题</th><th>公开路径</th><th>状态</th><th>更新时间</th></tr></thead>
        <tbody>{data.rows.map((row) => {
          const state = contentStatus({ ...row, published: row.published ? emptyContent : null });
          return <tr key={row.id}><td><Link href={opsLink(section, site.slug, { edit: row.id })} prefetch={false}>{row.title}</Link>
            {row.sku && <p className="ops-muted">{row.sku}</p>}</td><td><code>{row.path}</code></td>
            <td><Status tone={state === "published" ? "ok" : state === "scheduled" ? "warn" : "muted"}>{states[state]}</Status></td>
            <td>{atTime(row.updated_at, site.timezone)}</td></tr>;
        })}</tbody></table></div> : <Empty />}
      <PageNav path={section} site={site.slug} params={params} {...data} />
    </Panel></>;
}

async function Editor({ access, kind, entry, preview }: { access: AdminAccess; kind: ContentKind; entry?: Entry; preview: boolean }) {
  const { site } = access;
  const section = sectionByKind[kind];
  const { categories, versions } = await getEditorData(site.id, entry?.id);
  const doc = entry?.draft ?? emptyContent;
  const endpoint = `/api/v1/content/${kind}?site=${site.slug}`;
  const image = mediaPathFormat.test(doc.image) ? `${doc.image}?preview_site=${site.slug}` : doc.image;
  if (preview && entry) return <Panel title="草稿预览" action={<Link href={opsLink(section, site.slug, { edit: entry.id })}>返回编辑</Link>}>
    <h3>{doc.title}</h3><p>{doc.summary}</p>
    {image && <Image className="ops-preview-media" src={image} width={300} height={140} alt={doc.alt} unoptimized />}
    <p className="ops-pre">{doc.body || (entry.legacy ? "保留原官网正文。" : "")}</p>
    <p className="ops-muted">搜索标题 {doc.seoTitle || doc.title} · {doc.noindex ? "禁止编入索引" : "允许编入索引"}</p>
  </Panel>;
  return <div className="ops-grid">
    <Panel title="内容编辑" action={entry && <Link href={opsLink(section, site.slug, { edit: entry.id, preview: 1 })}>预览已保存草稿</Link>}>
      <SaveForm key={entry?.version ?? "new"} endpoint={endpoint} next={entry ? undefined : opsLink(section, site.slug)}>
        {entry ? <><input type="hidden" name="id" value={entry.id} /><input type="hidden" name="version" value={entry.version} /></> :
          <label>网址名称<input name="slug" required maxLength={90} placeholder="diesel-fire-pump" /></label>}
        <label>英文标题<input name="title" required maxLength={180} defaultValue={doc.title} /></label>
        {kind !== "article" && <div className="ops-form-grid">
          <label>{kind === "product" ? "主分类" : "父分类"}<select name="category" required={kind === "product"} defaultValue={doc.category}>
            <option value="">{kind === "product" ? "选择分类" : "顶层"}</option>
            {categories.filter((category) => category.path !== entry?.path).map(({ path, title }) => <option key={path} value={path}>{title} · {path}</option>)}
          </select></label>
          {kind === "product" && <label>SKU<input name="sku" maxLength={80} defaultValue={doc.sku} /></label>}
        </div>}
        <label>简介<textarea name="summary" maxLength={500} rows={2} defaultValue={doc.summary} /></label>
        <label>正文<textarea name="body" maxLength={16000} rows={6} defaultValue={doc.body}
          placeholder={entry?.legacy ? "留空保留原官网正文。" : undefined} /></label>
        {kind === "product" && <label>技术参数<textarea name="specs" maxLength={5000} rows={3}
          defaultValue={doc.specs?.map(([label, value]) => `${label}: ${value}`).join("\n")} placeholder="Flow: 500 GPM" /></label>}
        {kind === "article" && <label>核验来源链接<input name="sourceUrl" type="url" maxLength={1000} defaultValue={doc.sourceUrl} /></label>}
        <details><summary>主图和附图</summary>
          <label>主图路径<input name="image" maxLength={180} defaultValue={doc.image} /></label>
          <label>主图替代文字<input name="alt" maxLength={150} defaultValue={doc.alt} /></label>
          {kind === "product" && <label>附图路径（每行一张）<textarea name="gallery" maxLength={1500} rows={3} defaultValue={doc.gallery?.join("\n")} /></label>}
        </details>
        <details><summary>搜索引擎显示</summary>
          <label>SEO 标题<input name="seoTitle" maxLength={120} defaultValue={doc.seoTitle} /></label>
          <label>SEO 摘要<textarea name="seoDescription" maxLength={200} rows={2} defaultValue={doc.seoDescription} /></label>
          <label className="ops-check"><input name="noindex" type="checkbox" defaultChecked={doc.noindex} />禁止编入索引</label>
        </details>
        {kind !== "article" && can(site.role, "publish") && <label>排期时间（{site.timezone}）<input type="datetime-local" name="schedule_at" /></label>}
        <div className="ops-actions"><button className="ops-primary" name="operation" value="save">保存草稿</button>
          {can(site.role, "publish") && <><button className="ops-button" name="operation" value="publish" data-confirm="确认发布此版本到官网？">发布</button>
            {kind !== "article" && <button className="ops-button" name="operation" value="schedule" data-confirm="确认按所选时间发布？">排期</button>}
            {entry && <button className="ops-button" name="operation" value="archive" data-confirm="确认从官网下架这条内容？">下架</button>}</>}
        </div>
      </SaveForm>
    </Panel>
    <div className="ops-stack">
      <Panel title="发布状态" action={<Status>{entry ? states[contentStatus(kind === "article" ? { ...entry, schedule_at: null } : entry)] : "新草稿"}</Status>}>
        {entry && <><code>{entry.path}</code><p className="ops-muted">已保存版本 {entry.version}</p>{kind !== "article" && entry.schedule_at && <p>排期 {atTime(entry.schedule_at, site.timezone)}</p>}</>}
        {image && <Image className="ops-preview-media" src={image} width={300} height={140} alt={doc.alt} unoptimized />}
        {can(site.role, "catalog") && <Link href={opsLink("media", site.slug)}>打开素材库</Link>}
      </Panel>
      {entry && <Panel title="版本记录">
        {versions.length ? <ol className="ops-timeline">{versions.map((version) => <li key={version.version}>版本 {version.version} · {version.action} · {atTime(version.created_at, site.timezone)}</li>)}</ol> : <Empty>暂无编辑记录。</Empty>}
        {versions.length > 0 && <SaveForm endpoint={endpoint} key={entry.version}>
          <input type="hidden" name="id" value={entry.id} /><input type="hidden" name="version" value={entry.version} />
          <label>历史版本<select name="restore_version">{versions.map((version) => <option key={version.version}>{version.version}</option>)}</select></label>
          <div><button className="ops-button" name="operation" value="restore" data-confirm="将所选版本恢复为草稿？">恢复为草稿</button></div>
        </SaveForm>}
      </Panel>}
    </div>
  </div>;
}

export async function MediaPage({ access, params }: { access: AdminAccess; params: Filters }) {
  const { site } = access;
  const filter = pageFilter(params);
  const q = "%" + filter.q + "%";
  const db = adminDb();
  const [rows, [total]] = await Promise.all([
    db<{ id: string; name: string; alt: string; width: number; height: number }[]>`select id,name,alt,width,height from admin_media
      where site_id=${site.id} and name ilike ${q} order by created_at desc,id limit ${filter.size} offset ${filter.offset}`,
    db<{ count: number }[]>`select count(*)::int as count from admin_media where site_id=${site.id} and name ilike ${q}`,
  ]);
  return <><PageHeading title="素材库" description="上传后可将图片路径用于产品或文章。" />
    <Panel title="上传图片"><SaveForm endpoint={`/api/v1/media?site=${site.slug}`} multipart>
      <label>图片文件<input name="file" type="file" accept="image/jpeg,image/png,image/webp" required /></label>
      <label>替代文字<input name="alt" maxLength={150} /></label>
      <div><button className="ops-primary">上传图片</button></div>
    </SaveForm><p className="ops-muted">支持 JPEG、PNG 和 WebP。单张最多 2 MB。</p></Panel>
    <ListFilter site={site.slug} {...filter} />
    <Panel title="本站图片">{rows.length ? <div className="ops-table-wrap"><table><thead><tr><th>预览</th><th>文件名</th><th>尺寸</th><th>引用路径</th></tr></thead>
      <tbody>{rows.map((row) => { const path = "/managed-media/" + row.id; return <tr key={row.id}>
        <td><Image unoptimized alt={row.alt} src={path + "?preview_site=" + site.slug} width={100} height={65} style={{ objectFit: "contain" }} /></td>
        <td>{row.name}</td><td>{row.width} × {row.height}</td><td><CopyPath path={path} /></td>
      </tr>; })}</tbody></table></div> : <Empty>本站暂未上传素材。</Empty>}
      <PageNav path="media" site={site.slug} params={params} {...filter} total={total.count} />
    </Panel></>;
}
