import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import postgres from "postgres";
import sharp from "sharp";

const base = process.env.ADMIN_AUTH_ORIGIN;
const connection = process.env.ADMIN_DATABASE_URL;
const mailLog = process.env.ADMIN_TEST_MAIL_LOG;
if (process.env.ADMIN_TEST_RUN !== "1" || !base || !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(base) ||
    !connection || !["127.0.0.1", "localhost"].includes(new URL(connection).hostname) || !mailLog) {
  throw new Error("Use a disposable loopback app and database with the QA email stub.");
}
const { chromium } = await import(process.env.ADMIN_TEST_PLAYWRIGHT || "playwright");
const artifacts = process.env.ADMIN_TEST_ARTIFACTS || ".migration/admin-qa";
await mkdir(artifacts, { recursive: true });
const db = postgres(connection, { max: 1, prepare: false });
const mark = randomBytes(4).toString("hex");
const password = randomBytes(20).toString("hex");
const operator = "qaops" + mark;
const seller = "qasales" + mark;
const email = operator + "@example.test";

function provision(username, role) {
  const child = spawnSync(process.execPath, ["scripts/admin.mjs", "user", username, username + "@example.test", role],
    { input: password, encoding: "utf8", timeout: 20000 });
  assert.equal(child.status, 0, child.stderr);
}

function otp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  const raw = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const sum = createHmac("sha1", raw).update(count).digest();
  return String((sum.readUInt32BE(sum.at(-1) & 15) & 0x7fffffff) % 1000000).padStart(6, "0");
}

function api(context, path, method = "GET", data) {
  return context.request.fetch(base + path, { method, data, headers: { Origin: base }, timeout: 40000 });
}

async function waitFor(check, message, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    const value = await check();
    if (value) return value;
    await pause(400);
  }
  throw new Error(message);
}

async function enter(page, identifier, secret) {
  await page.getByLabel("用户名或邮箱").fill(identifier);
  await page.getByLabel("密码", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "登录", exact: true }).click();
}

async function expectStatus(response, status) {
  const body = await response.text();
  assert.equal(response.status(), status, body.slice(0, 600));
  return body;
}

const browser = await chromium.launch({ headless: true, ...(process.env.ADMIN_TEST_CHROME ? { executablePath: process.env.ADMIN_TEST_CHROME } : {}) });
const evidence = [];
function pass(name) { evidence.push(name); console.log(name); }
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const admin = await desktop.newPage();
admin.setDefaultTimeout(18000);
const ordinary = await browser.newContext({
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
});
const guest = await ordinary.newPage();
guest.setDefaultTimeout(18000);
const sales = await browser.newContext();
const category = "/products/test-category-" + mark;
const product = category + "/test-pump-" + mark + ".html";

try {
  provision(operator, "site_admin");
  provision(seller, "sales");
  const outside = "qa-outside-" + mark;
  await db`insert into admin_sites (slug,name,domain) values (${outside},'Isolated QA site',${outside + '.example.test'})`;

  await admin.goto(base + "/admin", { waitUntil: "domcontentloaded" });
  await admin.waitForURL("**/login");
  assert.equal(await admin.getByRole("navigation", { name: "后台导航" }).count(), 0);
  await admin.getByRole("button", { name: "显示", exact: true }).click();
  assert.equal(await admin.locator('input[name="password"]').getAttribute("type"), "text");
  await admin.getByRole("button", { name: "隐藏", exact: true }).click();
  await enter(admin, operator, "invalid-test-password");
  await admin.getByText("用户名、邮箱或密码有误。").waitFor();
  await enter(admin, operator, password);
  await admin.getByRole("heading", { name: "设置两步验证" }).waitFor();
  assert.equal((await api(desktop, "/api/v1/me")).status(), 403);
  await admin.getByLabel("密码", { exact: true }).fill(password);
  await admin.getByRole("button", { name: "下一步" }).click();
  const totpSecret = await admin.getByLabel("验证器设置密钥").inputValue();
  await admin.getByLabel("验证码", { exact: true }).fill(otp(totpSecret));
  await admin.getByRole("button", { name: "验证", exact: true }).click();
  await admin.getByRole("heading", { name: "保存恢复码" }).waitFor();
  await admin.getByRole("button", { name: "重新登录" }).click();
  await admin.getByRole("heading", { name: "登录工作台" }).waitFor();
  await enter(admin, email, password);
  await admin.getByRole("heading", { name: "两步验证", exact: true }).waitFor();
  await admin.getByLabel("验证码", { exact: true }).fill(otp(totpSecret));
  await admin.getByRole("button", { name: "验证", exact: true }).click();
  await admin.getByRole("heading", { name: "总览工作台" }).waitFor();
  assert.equal((await api(desktop, "/api/v1/me?site=" + outside)).status(), 403);
  assert.equal((await api(desktop, "/api/v1/leads?site=" + outside)).status(), 403);
  assert.equal((await api(desktop, "/api/v1/analytics/overview?site=" + outside)).status(), 403);
  await expectStatus(await api(sales, "/api/v1/auth/sign-in/username", "POST", { username: seller, password }), 200);
  assert.equal((await api(sales, "/api/v1/content/product")).status(), 403);
  assert.equal((await api(sales, "/api/v1/leads?format=csv")).status(), 403);
  pass("浏览器登录、邮箱与用户名、两步验证、API 跨站和角色隔离");

  const marker = "QA category " + mark;
  await admin.goto(base + "/admin/categories?edit=new", { waitUntil: "domcontentloaded" });
  await admin.getByLabel("网址名称").fill("test-category-" + mark);
  await admin.getByLabel("英文标题").fill(marker);
  const publishCategory = admin.waitForResponse((response) => response.url().includes("/api/v1/content/category") && response.request().method() === "POST");
  admin.once("dialog", (dialog) => dialog.accept());
  await admin.getByRole("button", { name: "发布", exact: true }).click();
  await expectStatus(await publishCategory, 200);
  await admin.waitForURL(/\/admin\/categories\?site=119pumps$/);

  const png = await sharp({ create: { width: 60, height: 40, channels: 3, background: "#" + mark.slice(0, 6) } }).png().toBuffer();
  await admin.goto(base + "/admin/media", { waitUntil: "domcontentloaded" });
  await admin.getByLabel("图片文件").setInputFiles({ name: "fixture-" + mark + ".png", mimeType: "image/png", buffer: png });
  await admin.getByLabel("替代文字").fill("Isolated QA illustration");
  const upload = admin.waitForResponse((response) => response.url().includes("/api/v1/media") && response.request().method() === "POST");
  await admin.getByRole("button", { name: "上传图片" }).click();
  const media = JSON.parse(await expectStatus(await upload, 201)).data.path;
  assert.equal((await api(ordinary, media)).status(), 404);
  assert.equal((await api(desktop, media + "?preview_site=119pumps")).status(), 200);

  const title = "Isolated QA pump " + mark;
  await admin.goto(base + "/admin/products?edit=new", { waitUntil: "domcontentloaded" });
  await admin.getByLabel("网址名称").fill("test-pump-" + mark);
  await admin.getByLabel("英文标题").fill(title);
  await admin.getByLabel("主分类").selectOption(category);
  await admin.getByLabel("正文").fill("Local draft fixture.");
  await admin.getByText("主图和附图", { exact: true }).click();
  await admin.getByLabel("主图路径").fill(media);
  const saving = admin.waitForResponse((response) => response.url().includes("/api/v1/content/product") && response.request().method() === "POST");
  await admin.getByRole("button", { name: "保存草稿" }).click();
  const draft = JSON.parse(await expectStatus(await saving, 200)).data;
  assert.equal((await api(ordinary, product)).status(), 404);
  await admin.goto(base + "/admin/products?edit=" + draft.id, { waitUntil: "domcontentloaded" });
  await admin.getByText("搜索引擎显示", { exact: true }).click();
  await admin.getByLabel("SEO 标题").fill("QA verified title " + mark);
  await admin.getByLabel("SEO 摘要").fill("Local publication fixture " + mark);
  const publishing = admin.waitForResponse((response) => response.url().includes("/api/v1/content/product") && response.request().method() === "POST");
  admin.once("dialog", (dialog) => dialog.accept());
  await admin.getByRole("button", { name: "发布", exact: true }).click();
  const published = JSON.parse(await expectStatus(await publishing, 200)).data;
  assert.equal(published.path, product);
  const productHtml = await expectStatus(await api(ordinary, product), 200);
  assert.ok(productHtml.includes(title) && productHtml.includes("QA verified title " + mark));
  assert.match(await expectStatus(await api(ordinary, category), 200), new RegExp(title));
  assert.match(await expectStatus(await api(ordinary, "/sitemap.xml"), 200), new RegExp(product));
  assert.match((await api(ordinary, media)).headers()["content-type"], /image\/webp/);
  pass("后台浏览器上传、分类发布、产品草稿隐私、官网发布和 Sitemap");

  const future = new Date(Date.now() + 85000);
  const localTime = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short" }).format(future).replace(" ", "T");
  const article = "/industry-news/qa-schedule-" + mark + ".html";
  const manualTitle = "QA manual article " + mark;
  await expectStatus(await api(desktop, "/api/v1/content/article", "POST", {
    slug: "qa-schedule-" + mark, title: manualTitle, body: "Testing disabled scheduling on loopback.",
    schedule_at: localTime, operation: "schedule", noindex: true,
  }), 400);
  assert.equal((await api(ordinary, article)).status(), 404);
  await expectStatus(await api(desktop, "/api/v1/content/article", "POST", {
    slug: "qa-schedule-" + mark, title: manualTitle, body: "Testing manual publication on loopback.",
    operation: "publish", noindex: true,
  }), 200);

  await guest.goto(base + product + "?utm_source=facebook&utm_medium=paid_social", { waitUntil: "domcontentloaded" });
  await guest.getByRole("button", { name: "Decline", exact: true }).click();
  assert.equal((await ordinary.cookies()).some((cookie) => cookie.name === "pumps_analytics_visit"), false);
  await guest.getByRole("button", { name: "Analytics preferences", exact: true }).click();
  await guest.getByRole("button", { name: "Allow analytics", exact: true }).click();
  const visitor = await waitFor(async () => (await ordinary.cookies()).find((cookie) => cookie.name === "pumps_analytics_visit"), "No consented visitor cookie");
  await waitFor(async () => (await db`select id from admin_visits where id=${visitor.value} and channel='Facebook Paid'`).length, "No attributed visit");
  await guest.locator(".product-summary").getByRole("link", { name: "Request a quote" }).click();
  await guest.waitForURL(/contact\.html\?product=/);
  assert.equal(await guest.locator('.rfq-fields select[name="product"]').inputValue(), product);
  await waitFor(async () => (await db`select id from admin_events where session_id=${visitor.value} and type='navigation_complete'`).length, "No route completion");
  const patron = "qa-buyer-" + mark + "@example.test";
  const requirements = "Local enquiry acceptance " + mark;
  await guest.getByLabel("Work email").fill(patron);
  await guest.getByLabel("Project requirements").fill(requirements);
  await guest.getByRole("button", { name: "Submit enquiry" }).click();
  await guest.getByText("Enquiry received", { exact: true }).waitFor();
  const reference = await guest.locator(".inquiry-receipt strong").textContent();
  assert.match(reference, /^INQ-[A-F0-9]{20}$/);
  const duplicate = JSON.parse(await expectStatus(await api(ordinary, "/api/inquiries", "POST", { email: patron, product, requirements }), 200));
  assert.equal(duplicate.reference, reference);
  await waitFor(async () => (await db`select reference from pump_inquiries where reference=${reference} and analytics_session=${visitor.value}`).length, "No inquiry attribution");
  assert.equal((await api(sales, "/api/v1/leads/" + reference)).status(), 404);
  const [owner] = await db`select id from admin_auth_users where username=${seller}`;
  await admin.goto(base + "/admin/leads?lead=" + reference, { waitUntil: "domcontentloaded" });
  await admin.getByRole("heading", { name: reference }).waitFor();
  await admin.getByLabel("负责人").selectOption(owner.id);
  await admin.locator('.ops-form select[name="status"]').selectOption("contacted");
  await admin.getByLabel("跟进备注").fill("Local callback planned.");
  const change = admin.waitForResponse((response) => response.url().includes("/api/v1/leads/" + reference) && response.request().method() === "PATCH");
  await admin.getByRole("button", { name: "保存跟进" }).click();
  await expectStatus(await change, 200);
  await expectStatus(await api(sales, "/api/v1/leads/" + reference), 200);
  assert.match(await expectStatus(await api(desktop, "/api/v1/leads?format=csv&q=" + encodeURIComponent(patron)), 200), new RegExp(reference));
  await waitFor(async () => (await readFile(mailLog, "utf8").catch(() => "")).includes(reference), "No simulated notification");
  pass("访客同意、渠道和跳转归因、真实询盘、去重、分配、跟进、CSV、模拟通知");

  for (const report of ["overview", "audience", "channels", "pages", "conversions", "live"]) {
    await expectStatus(await api(desktop, "/api/v1/analytics/" + report + "?range=today"), 200);
  }
  await admin.goto(base + "/admin/dashboard?range=today&compare=1", { waitUntil: "domcontentloaded" });
  await admin.getByRole("heading", { name: "总览工作台" }).waitFor();
  await admin.getByText("来源国家和地区", { exact: true }).waitFor();
  assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await admin.screenshot({ path: artifacts + "/dashboard-desktop.png" });
  for (const width of [1280, 768]) {
    await admin.setViewportSize({ width, height: 900 });
    assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.locator(".ops-mobile-nav summary").click();
  await admin.locator(".ops-mobile-nav").getByRole("link", { name: "实时访客" }).click();
  await admin.getByRole("heading", { name: "实时访客", exact: true }).waitFor();
  assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await admin.screenshot({ path: artifacts + "/live-mobile.png" });
  await admin.goto(base + "/admin/google", { waitUntil: "domcontentloaded" });
  await admin.getByText("未连接", { exact: true }).first().waitFor();
  pass("桌面和手机工作台、真实报表、Google 未连接状态");

  await expectStatus(await api(ordinary, "/api/v1/auth/request-password-reset", "POST", { email, redirectTo: base + "/login?view=reset" }), 200);
  const message = await waitFor(async () => {
    const lines = (await readFile(mailLog, "utf8").catch(() => "")).trim().split("\n").filter(Boolean);
    return lines.map(JSON.parse).findLast((line) => line.to.includes(email));
  }, "Reset email missing in the local stub");
  const url = message.text.match(/http:\/\/[^\s]+/)[0];
  assert.equal(new URL(url).origin, base);
  await guest.goto(url, { waitUntil: "domcontentloaded" });
  await guest.getByRole("heading", { name: "设置新密码" }).waitFor();
  await guest.getByLabel("新密码", { exact: true }).fill(randomBytes(18).toString("hex"));
  await guest.getByRole("button", { name: "更新密码" }).click();
  await guest.getByText("密码已更新，请重新登录。").waitFor();
  assert.equal((await api(desktop, "/api/v1/me")).status(), 401);
  assert.equal((await api(ordinary, "/.env")).status(), 404);
  assert.equal((await api(ordinary, "/.git/config")).status(), 404);
  pass("密码重置和会话清除、配置文件不可公开读取");
  await waitFor(async () => (await api(ordinary, article)).status() === 200, "Manually published article did not become public", 30);
  const articleHtml = await expectStatus(await api(ordinary, article), 200);
  assert.ok(articleHtml.includes(manualTitle) && articleHtml.includes("noindex"));
  assert.ok(!(await expectStatus(await api(ordinary, "/sitemap.xml"), 200)).includes(article));
  pass("拒绝新闻排期、保留手动发布，noindex 内容不进入 Sitemap");
  await writeFile(artifacts + "/verification.json", JSON.stringify({ passed: evidence, mode: "isolated-local-qa", run: randomUUID() }, null, 2));
} catch (error) {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(message.replace(/([?&](?:password|token|code)=)[^&"\s]+/g, "$1[redacted]"));
  process.exitCode = 1;
} finally {
  await browser.close();
  await db.end({ timeout: 5 });
}
