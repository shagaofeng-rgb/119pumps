import { AdminError, requireAdmin } from "@/lib/admin/access";
import { apiData } from "@/lib/admin/db";
import { googleState, syncGoogle } from "@/lib/admin/google";
import { adminMutation, failureResponse, inputText } from "@/lib/admin/http";

function googleProvider(input: string) {
  if (input === "ga4" || input === "gsc" || input === "inspect") return input;
  throw new AdminError(404, "NOT_FOUND", "没有找到该 Google 数据源。");
}

export async function GET(request: Request, { params }: RouteContext<"/api/v1/google/[provider]">) {
  try {
    const provider = googleProvider((await params).provider);
    if (provider === "inspect") return new Response(null, { status: 405 });
    const { site } = await requireAdmin(new URL(request.url).searchParams.get("site") ?? undefined, provider === "gsc" ? "seo" : "analytics");
    return apiData(await googleState(site, provider));
  } catch (error) { return failureResponse(error); }
}

export async function POST(request: Request, { params }: RouteContext<"/api/v1/google/[provider]">) {
  try {
    const provider = googleProvider((await params).provider);
    const filters = Object.fromEntries(new URL(request.url).searchParams);
    return adminMutation(request, "integrations", (access, body) => syncGoogle(access, provider === "inspect" ? "gsc" : provider,
      filters, provider === "inspect" ? inputText(body.url, 500, true) : undefined));
  } catch (error) { return failureResponse(error); }
}
