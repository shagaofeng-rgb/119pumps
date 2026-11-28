import "server-only";

const maxJsonBytes = 24 * 1024;

export async function readInquiryJson(request: Request): Promise<
  { data: unknown } | { error: string; status: number }
> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json" || !request.body) {
    return { error: "Use the enquiry form to submit your details.", status: 415 };
  }
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxJsonBytes);
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        return { error: "The enquiry is too large. Shorten the project details and try again.", status: 413 };
      }
      bytes.set(value, total);
      total += value.byteLength;
    }
    const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, total)));
    return { data };
  } catch {
    return { error: "The enquiry could not be read. Check the form and try again.", status: 400 };
  }
}
