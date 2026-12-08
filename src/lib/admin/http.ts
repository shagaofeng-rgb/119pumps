import "server-only";
import { AdminError, requireAdmin, type AdminAccess, type Capability } from "./access";
import { authSettings } from "./config.mjs";
import { apiData, apiError } from "./db";

export async function boundedJson(request: Request, limit = 32768): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json" ||
    !request.body || Number(request.headers.get("content-length")) > limit) {
    throw new AdminError(400, "INVALID_REQUEST", "请求格式或大小不符合要求。");
  }
  const reader = request.body.getReader();
  const data = new Uint8Array(limit);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > limit) {
        void reader.cancel().catch(() => {});
        throw new AdminError(413, "BODY_TOO_LARGE", "请求内容过长。");
      }
      data.set(value, offset);
      offset += value.byteLength;
    }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(0, offset)));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AdminError) throw error;
    throw new AdminError(400, "INVALID_JSON", "请求内容格式错误。");
  }
}

export function inputText(value: unknown, max: number, required = false) {
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max || text.includes("\0")) {
    throw new AdminError(400, "VALIDATION_FAILED", "请核对必填字段和字数限制。");
  }
  return text;
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function denyForeignOrigin(request: Request) {
  const origin = authSettings()?.origin;
  if (!origin || request.headers.get("origin") !== origin) {
    throw new AdminError(403, "ORIGIN_DENIED", "请从当前网站发起请求。");
  }
}

export function failureResponse(error: unknown) {
  if (error instanceof AdminError) return apiError(error.code, error.message, error.status);
  console.error("Admin request could not complete");
  return apiError("BACKEND_UNAVAILABLE", "数据服务暂不可用，请重试。", 503);
}

export async function adminMutation(request: Request, permission: Capability,
  action: (access: AdminAccess, body: Record<string, unknown>) => Promise<unknown>, limit?: number) {
  try {
    denyForeignOrigin(request);
    const access = await requireAdmin(new URL(request.url).searchParams.get("site") ?? undefined, permission);
    return apiData(await action(access, await boundedJson(request, limit)));
  } catch (error) { return failureResponse(error); }
}
