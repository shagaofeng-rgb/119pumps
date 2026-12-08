import { createHash } from "node:crypto";
import sharp, { type OutputInfo } from "sharp";
import { AdminError, requireAdmin } from "@/lib/admin/access";
import { adminDb, apiData } from "@/lib/admin/db";
import { denyForeignOrigin, failureResponse, inputText } from "@/lib/admin/http";

const maxBytes = 2 * 1024 * 1024;

async function readUpload(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!request.body || !contentType.startsWith("multipart/form-data;")) {
    throw new AdminError(400, "INVALID_UPLOAD", "请选择一张图片上传。");
  }
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes + 16000) {
      void reader.cancel().catch(() => {});
      throw new AdminError(413, "FILE_TOO_LARGE", "图片大小不能超过 2 MB。");
    }
    parts.push(value);
  }
  return new Response(new Uint8Array(Buffer.concat(parts, length)), { headers: { "Content-Type": contentType } }).formData();
}

export async function POST(request: Request) {
  try {
    denyForeignOrigin(request);
    const { identity, site } = await requireAdmin(new URL(request.url).searchParams.get("site") ?? undefined, "catalog");
    const form = await readUpload(request);
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > maxBytes) {
      throw new AdminError(400, "INVALID_FILE", "请选择小于 2 MB 的 JPEG、PNG 或 WebP 图片。");
    }
    const alt = inputText(form.get("alt"), 150);
    let checked: { data: Buffer; info: OutputInfo };
    try {
      const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 24000000, failOn: "warning" });
      const meta = await image.metadata();
      if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format) || (meta.pages ?? 1) > 1) throw new Error();
      checked = await image.rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true }).webp({ quality: 84 })
        .toBuffer({ resolveWithObject: true });
      if (checked.data.length > maxBytes) throw new Error();
    } catch {
      throw new AdminError(400, "INVALID_IMAGE", "图片无法安全解析，请使用单张 JPEG、PNG 或 WebP 图片。");
    }
    const sha = createHash("sha256").update(checked.data).digest("hex");
    const name = file.name.trim().slice(0, 160).replace(/[\r\n\0]/g, "") || "image";
    const row = await adminDb().begin(async (tx) => {
      const [asset] = await tx<{ id: string }[]>`insert into admin_media (site_id,bytes,checksum,name,alt,width,height)
        values (${site.id},${checked.data},${sha},${name},${alt},${checked.info.width},${checked.info.height})
        on conflict (site_id,checksum) do update set checksum=excluded.checksum returning id`;
      await tx`insert into admin_audit (site_id,actor_id,action,target) values (${site.id},${identity.user.id},'media.uploaded',${asset.id})`;
      return asset;
    });
    return apiData({ path: "/managed-media/" + row.id }, 201);
  } catch (error) { return failureResponse(error); }
}
