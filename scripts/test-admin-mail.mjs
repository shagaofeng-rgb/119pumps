import { appendFileSync } from "node:fs";

const path = process.env.ADMIN_TEST_MAIL_LOG;
const base = process.env.ADMIN_AUTH_ORIGIN ?? "";
if (!path || !/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(base)) {
  throw new Error("The email stub is restricted to loopback QA.");
}

const upstream = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, options) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url !== "https://api.resend.com/emails") return upstream(input, options);
  const message = JSON.parse(String(options?.body ?? "{}"));
  if (!Array.isArray(message.to) || message.to.some((recipient) => typeof recipient !== "string" || !recipient.endsWith("@example.test"))) {
    return Response.json({ error: "QA addresses only" }, { status: 400 });
  }
  appendFileSync(path, JSON.stringify(message) + "\n", { mode: 0o600 });
  return Response.json({ id: "local-qa-" + crypto.randomUUID() });
};
