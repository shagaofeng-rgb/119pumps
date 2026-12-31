import { requireAdmin } from "@/lib/admin/access";
import { publicSiteSlug } from "@/lib/admin/config.mjs";
import { adminDb } from "@/lib/admin/db";
import { uuid } from "@/lib/admin/http";

export async function GET(request: Request, { params }: RouteContext<"/managed-media/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) return new Response(null, { status: 404 });
  const preview = new URL(request.url).searchParams.get("preview_site");
  try {
    const db = adminDb();
    const destination = "/managed-media/" + id;
    let file: { bytes: Buffer } | undefined;
    if (preview) {
      const { site } = await requireAdmin(preview, "catalog");
      [file] = await db<{ bytes: Buffer }[]>`select bytes from admin_media where id=${id} and site_id=${site.id}`;
    } else if (process.env.ADMIN_PUBLIC_CMS === "true") {
      [file] = await db<{ bytes: Buffer }[]>`
        select m.bytes from admin_media m join admin_sites s on s.id=m.site_id
        where m.id=${id} and s.slug=${publicSiteSlug} and exists (
          select 1 from admin_content c cross join lateral (select case when c.kind <> 'article' and c.schedule_at<=now() then c.scheduled
            when c.archived_at is null then c.published end as payload) live
          where c.site_id=m.site_id and (live.payload->>'image'=${destination} or live.payload->'gallery' ? ${destination})
        )`;
    }
    if (!file) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(file.bytes), { headers: {
      "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff",
      "Cache-Control": preview ? "private, no-store" : "public, max-age=60",
    } });
  } catch { return new Response(null, { status: 404 }); }
}
