import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import type { TransactionSql } from "postgres";
import { interiorPage } from "@/lib/interior";
import { AdminError, can, type AdminAccess } from "./access";
import { contentKinds, mediaPathFormat, publicContentTag, type ContentDocument, type ContentKind } from "./cms-fields";
import { adminDb } from "./db";
import { one, pageFilter, validDay, type Filters } from "./filters";
import { inputText, uuid } from "./http";

export type Entry = {
  id: string; path: string; kind: ContentKind; legacy: boolean; draft: ContentDocument;
  published: ContentDocument | null; scheduled: ContentDocument | null; schedule_at: Date | null;
  published_at: Date | null; archived_at: Date | null; updated_at: Date; version: number;
};

export function cmsKind(input: string): ContentKind {
  if ((contentKinds as readonly string[]).includes(input)) return input as ContentKind;
  throw new AdminError(404, "CONTENT_KIND_NOT_FOUND", "没有找到该内容类型。");
}

export const cmsPermission = (kind: ContentKind) => kind === "article" ? "content" : "catalog";

export function contentStatus(row: Pick<Entry, "archived_at" | "schedule_at" | "published" | "legacy">) {
  if (row.schedule_at && row.schedule_at.valueOf() > Date.now()) return "scheduled";
  if (row.schedule_at) return "published";
  if (row.archived_at) return "archived";
  if (row.published) return "published";
  return row.legacy ? "archive" : "draft";
}

export async function listContent(access: AdminAccess, kind: ContentKind, params: Filters) {
  const db = adminDb();
  const filter = pageFilter(params);
  const q = "%" + filter.q + "%";
  const status = one(params, "status");
  const statusScope = status === "draft" ? db`and not legacy and published is null and scheduled is null and archived_at is null`
    : status === "published" ? db`and archived_at is null and (published is not null or (kind <> 'article' and schedule_at <= now()) or legacy)`
    : status === "scheduled" ? db`and archived_at is null and kind <> 'article' and schedule_at > now()`
    : status === "archived" ? db`and archived_at is not null` : db``;
  const where = db`site_id=${access.site.id} and kind=${kind} and (path ilike ${q} or draft->>'title' ilike ${q} or draft->>'sku' ilike ${q}) ${statusScope}`;
  const [rows, [total]] = await Promise.all([
    db<(Pick<Entry, "id" | "path" | "legacy" | "schedule_at" | "archived_at" | "updated_at"> & { published: boolean; title: string; sku: string })[]>`
      select id,path,legacy,(published is not null) as published,
        case when kind <> 'article' then schedule_at end as schedule_at,archived_at,updated_at,
        draft->>'title' as title,draft->>'sku' as sku from admin_content where ${where}
      order by updated_at desc,id limit ${filter.size} offset ${filter.offset}`,
    db<{ count: number }[]>`select count(*)::int as count from admin_content where ${where}`,
  ]);
  return { rows, ...filter, total: total.count };
}

export async function getEntry(site: string, kind: ContentKind, id: string) {
  if (!uuid.test(id)) return;
  const [row] = await adminDb()<Entry[]>`select * from admin_content where site_id=${site} and kind=${kind} and id=${id}`;
  return row;
}

export async function getEditorData(site: string, id?: string) {
  const db = adminDb();
  const [categories, versions] = await Promise.all([
    db<{ path: string; title: string }[]>`select path,draft->>'title' as title from admin_content
      where site_id=${site} and kind='category' and archived_at is null order by path limit 250`,
    id && uuid.test(id) ? db<{ version: number; created_at: Date; action: string }[]>`
      select version,created_at,action from admin_content_versions where site_id=${site} and content_id=${id}
      order by version desc limit 20` : [],
  ]);
  return { categories, versions };
}

function localImage(value: unknown) {
  const src = inputText(value, 180);
  if (src && !/^\/(?:assets|hero|interior)\/[a-z0-9_-]+\.(?:jpe?g|png|webp|avif)$/i.test(src) && !mediaPathFormat.test(src)) {
    throw new AdminError(400, "INVALID_MEDIA", "请选择本站归档图片或素材库中的图片。");
  }
  return src;
}

function contentDocument(body: Record<string, unknown>): ContentDocument {
  const category = inputText(body.category, 350);
  const gallery = inputText(body.gallery, 1500).split(/\r?\n/).map(localImage).filter(Boolean);
  const specifications = inputText(body.specs, 5000).split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const separator = line.indexOf(":");
    if (separator < 1) throw new AdminError(400, "INVALID_SPECIFICATIONS", "每项参数单独一行，使用“名称: 数值”。");
    return [inputText(line.slice(0, separator), 60, true), inputText(line.slice(separator + 1), 125, true)] as [string, string];
  });
  if (gallery.length > 8 || specifications.length > 24) throw new AdminError(400, "TOO_MANY_ITEMS", "最多 8 张附图和 24 项参数。");
  const sourceUrl = inputText(body.sourceUrl, 1000);
  if (sourceUrl) {
    try {
      const link = new URL(sourceUrl);
      if (link.protocol !== "https:" || link.username || link.password) throw new Error();
    } catch { throw new AdminError(400, "INVALID_SOURCE", "来源链接需要是有效的 HTTPS 地址。"); }
  }
  return {
    title: inputText(body.title, 180, true),
    summary: inputText(body.summary, 500), body: inputText(body.body, 16000), sku: inputText(body.sku, 80), category,
    image: localImage(body.image), alt: inputText(body.alt, 150), gallery, specs: specifications, sourceUrl,
    seoTitle: inputText(body.seoTitle, 120), seoDescription: inputText(body.seoDescription, 200), noindex: body.noindex === "on" || body.noindex === true,
  };
}

function entryPath(kind: ContentKind, slug: string, category: string) {
  const name = inputText(slug, 90, true).toLowerCase();
  if (!/^[a-z\d]+(?:-[a-z\d]+)*$/.test(name)) throw new AdminError(400, "INVALID_SLUG", "网址名称只用小写英文字母、数字和短横线。");
  if (kind === "product") return `${category}/${name}.html`;
  if (kind === "article") return `/industry-news/${name}.html`;
  return `${category || "/products"}/${name}`;
}

async function checkDocument(tx: TransactionSql, site: string, kind: ContentKind, path: string, document: ContentDocument, publishing: boolean) {
  if (kind === "product" && !document.category) throw new AdminError(400, "CATEGORY_REQUIRED", "请选择产品主分类。");
  if (document.category) {
    let parent = document.category;
    const seen = new Set([path]);
    for (let level = 0; parent; level++) {
      if (seen.has(parent) || level > 3) throw new AdminError(400, "INVALID_CATEGORY", "分类层级不可循环，最多允许三层子分类。");
      seen.add(parent);
      const [row] = await tx<{ draft: ContentDocument; visible: boolean }[]>`
        select draft,(legacy or published is not null or schedule_at<=now()) as visible
        from admin_content where site_id=${site} and path=${parent} and kind='category' and archived_at is null`;
      if (!row || (publishing && !row.visible)) throw new AdminError(400, "INVALID_CATEGORY", "发布前请选择已经上线的分类。");
      if (kind !== "category") break;
      parent = row.draft.category;
    }
  }
  const ids = [...new Set([document.image, ...document.gallery ?? []].flatMap((image) => mediaPathFormat.exec(image)?.[1] ?? []))];
  if (ids.length) {
    if (ids.some((id) => !uuid.test(id))) throw new AdminError(400, "INVALID_MEDIA", "素材编号无效。");
    const [{ count }] = await tx<{ count: number }[]>`select count(*)::int as count from admin_media where site_id=${site} and id=any(${ids}::uuid[])`;
    if (count !== ids.length) throw new AdminError(400, "INVALID_MEDIA", "部分图片不属于此站点或已失效。");
  }
}

export async function writeContent(access: AdminAccess, kind: ContentKind, body: Record<string, unknown>) {
  const id = inputText(body.id, 36);
  const operation = inputText(body.operation, 16) || "save";
  if (id && !uuid.test(id) || !["save", "publish", "schedule", "archive", "restore"].includes(operation)) {
    throw new AdminError(400, "INVALID_OPERATION", "内容操作无效。");
  }
  if (["publish", "schedule", "archive"].includes(operation) && !can(access.site.role, "publish")) {
    throw new AdminError(403, "PUBLISH_FORBIDDEN", "当前角色没有发布权限。");
  }
  if (kind === "article" && operation === "schedule") {
    throw new AdminError(400, "ARTICLE_SCHEDULE_DISABLED", "新闻排期已停用，请保存草稿或手动发布。");
  }
  const db = adminDb();
  let result: { id: string; path: string; version: number; category: string; previousCategory?: string };
  try {
    result = await db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(11921,hashtext(${access.site.id}))`;
      const [existing] = id ? await tx<Entry[]>`
        select * from admin_content where site_id=${access.site.id} and kind=${kind} and id=${id} for update` : [];
      if (id && !existing) throw new AdminError(404, "CONTENT_NOT_FOUND", "没有找到这条内容。");
      if (existing && Number(body.version) !== existing.version) throw new AdminError(409, "VERSION_CONFLICT", "内容版本已更新，请重新打开后再编辑。");
      let document: ContentDocument;
      if (operation === "archive") {
        if (!existing) throw new AdminError(400, "INVALID_OPERATION", "请先保存内容。");
        document = existing.draft;
      } else if (operation === "restore") {
        const version = Number(body.restore_version);
        if (!existing || !Number.isSafeInteger(version)) throw new AdminError(400, "INVALID_VERSION", "没有找到要恢复的版本。");
        const [old] = await tx<{ document: ContentDocument }[]>`select document from admin_content_versions
          where site_id=${access.site.id} and content_id=${id} and version=${version}`;
        if (!old) throw new AdminError(404, "VERSION_NOT_FOUND", "没有找到要恢复的版本。");
        document = old.document;
      } else {
        document = contentDocument(body);
      }
      const path = existing?.path ?? entryPath(kind, inputText(body.slug, 90), document.category);
      if (!existing && interiorPage(path)) throw new AdminError(409, "PATH_EXISTS", "该网址已被归档内容使用。");
      const publishing = operation === "publish" || operation === "schedule";
      if (operation !== "archive") await checkDocument(tx, access.site.id, kind, path, document, publishing);
      if (operation === "archive" && kind === "category") {
        const [dependent] = await tx`select id from admin_content where site_id=${access.site.id} and id<>${id}
          and archived_at is null and (legacy or published is not null or scheduled is not null)
          and (draft->>'category'=${path} or published->>'category'=${path} or scheduled->>'category'=${path}) limit 1`;
        if (dependent) throw new AdminError(409, "CATEGORY_IN_USE", "分类还有已上线或排期的产品或子分类，请先迁移。");
      }
      if (document.sku && kind === "product") {
        const [duplicate] = await tx`select id from admin_content where site_id=${access.site.id} and kind='product'
          and path<>${path} and lower(draft->>'sku')=lower(${document.sku}) limit 1`;
        if (duplicate) throw new AdminError(409, "SKU_EXISTS", "该 SKU 已存在。");
      }
      const now = new Date();
      let publishAt = existing?.published_at ?? null;
      let published = existing?.published ?? null;
      let scheduled = existing?.scheduled ?? null;
      let scheduleAt = existing?.schedule_at ?? null;
      let archiveAt = existing?.archived_at ?? null;
      if (kind !== "article" && scheduled && scheduleAt && scheduleAt <= now) {
        published = scheduled; publishAt = scheduleAt; scheduled = null; scheduleAt = null; archiveAt = null;
      }
      if (operation === "publish") {
        published = document; publishAt = now; scheduled = null; scheduleAt = null; archiveAt = null;
      }
      if (operation === "schedule") {
        const time = inputText(body.schedule_at, 16, true);
        if (!validDay(time.slice(0, 10)) || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
          throw new AdminError(400, "INVALID_SCHEDULE", "请选择有效的站点本地日期和时间。");
        }
        const [{ at }] = await tx<{ at: Date }[]>`select ${time}::text::timestamp at time zone ${access.site.timezone} as at`;
        if (at <= now) throw new AdminError(400, "INVALID_SCHEDULE", "排期时间须晚于现在。");
        scheduled = document; scheduleAt = at;
      }
      if (operation === "archive") {
        archiveAt = now; scheduled = null; scheduleAt = null;
      }
      const [row] = existing ? await tx<{ id: string; version: number }[]>`update admin_content
        set draft=${tx.json(document)}, published=${published ? tx.json(published) : null}, scheduled=${scheduled ? tx.json(scheduled) : null},
          schedule_at=${scheduleAt},published_at=${publishAt},archived_at=${archiveAt},version=version+1,updated_at=now()
        where site_id=${access.site.id} and id=${existing.id} returning id,version` :
        await tx<{ id: string; version: number }[]>`insert into admin_content (site_id,path,kind,draft,published,published_at,scheduled,schedule_at)
          values (${access.site.id},${path},${kind},${tx.json(document)},${published ? tx.json(published) : null},
            ${publishAt},${scheduled ? tx.json(scheduled) : null},${scheduleAt}) returning id,version`;
      await tx`insert into admin_content_versions (site_id,content_id,version,document,action,actor_id)
        values (${access.site.id},${row.id},${row.version},${tx.json(document)},${operation},${access.identity.user.id})`;
      await tx`insert into admin_audit (site_id,actor_id,action,target)
        values (${access.site.id},${access.identity.user.id},${kind + "." + operation},${path})`;
      return { ...row, path, category: document.category, previousCategory: existing?.published?.category };
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "23505") throw new AdminError(409, "PATH_EXISTS", "该网址已被使用。");
    throw error;
  }
  if (["publish", "schedule", "archive"].includes(operation)) {
    revalidateTag(publicContentTag, { expire: 0 });
    for (const path of new Set([result.path, result.category, result.previousCategory, "/products", "/industry-news", "/product-index.html", "/sitemap.xml"])) {
      if (path) revalidatePath(path);
    }
  }
  return result;
}
