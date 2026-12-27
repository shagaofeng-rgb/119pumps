import { readFile } from "node:fs/promises";
import { getMigrations } from "better-auth/db/migration";
import postgres from "postgres";
import { authSettings, publicSiteSlug } from "../src/lib/admin/config.mjs";
import { makeAdminAuth } from "../src/lib/admin/auth-config.mjs";

const roles = ["super_admin", "site_admin", "marketing", "seo_editor", "sales", "viewer"];
const [command, ...args] = process.argv.slice(2);
const settings = authSettings();
if (!settings) {
  console.error("Configure ADMIN_DATABASE_URL, ADMIN_AUTH_ORIGIN and ADMIN_AUTH_SECRET.");
  process.exit(1);
}

const sql = postgres(settings.connection, { max: 1, prepare: false, onnotice: () => {}, ...(settings.local ? {} : { ssl: "verify-full" }) });
const { auth, pool } = makeAdminAuth(settings, command === "user");
const root = new URL("../", import.meta.url);

async function activeSite(slug = publicSiteSlug) {
  const [site] = await sql`select id from admin_sites where slug = ${slug}`;
  if (!site) throw new Error("Unknown site");
  return site.id;
}

async function migrate() {
  const migration = await getMigrations(auth.options);
  await migration.runMigrations();
  for (const name of ["inquiries.sql", "admin.sql"]) {
    await sql.unsafe(await readFile(new URL("db/" + name, root), "utf8")).simple();
  }
  console.log("Admin and inquiry database migration complete.");
}

async function importArchive() {
  const site = await activeSite();
  const original = JSON.parse(await readFile(new URL("src/data/interior.json", root), "utf8"));
  const taxonomy = { product: "product", "product-list": "category", article: "article" };
  const rows = Object.values(original).flatMap((page) => {
    const kind = taxonomy[page.t];
    if (!kind || page.pending || page.hidden || page.base || (kind === "article" && !page.p.startsWith("/industry-news/"))) return [];
    const pieces = page.p.split("/");
    const category = kind === "product" ? (pieces[1] === "fire-pump-system" ? "/fire-pump-system" : pieces.slice(0, 3).join("/")) : "";
    const draft = {
      title: page.name.trim(), summary: page.excerpt ?? "", body: "", sku: "", category,
      image: page.photos?.[0] ?? "", alt: "", seoTitle: "", seoDescription: "", noindex: false,
    };
    return [{ site_id: site, path: page.p, kind, legacy: true, draft: sql.json(draft) }];
  });
  let inserted = 0;
  for (let start = 0; start < rows.length; start += 100) {
    const batch = rows.slice(start, start + 100);
    const write = await sql`insert into admin_content ${sql(batch)} on conflict (site_id,path) do nothing`;
    inserted += write.count;
  }
  console.log(`Archive imported. ${inserted} new records, ${rows.length} eligible entries.`);
}

async function createUser() {
  const [username, email, role = "site_admin", slug = publicSiteSlug] = args;
  if (!username || !email || !roles.includes(role)) throw new Error("Usage: pnpm admin:user <username> <email> [role] [site]");
  const site = await activeSite(slug);
  const [existing] = await sql`select id from admin_auth_users where email = ${email.toLowerCase()} and username = ${username.toLowerCase()}`;
  let id = existing?.id;
  if (!id) {
    const stdin = [];
    for await (const value of process.stdin) stdin.push(value);
    const password = Buffer.concat(stdin).toString("utf8").replace(/\r?\n$/, "");
    if (password.length < 12 || password.length > 128) throw new Error("Provide an initial password of 12–128 characters through standard input.");
    const result = await auth.api.signUpEmail({ body: { name: username, username, email, password } });
    id = result.user.id;
  }
  await sql.begin(async (tx) => {
    await tx`
      insert into admin_memberships (site_id,user_id,role) values (${site},${id},${role})
      on conflict (site_id,user_id) do update set role = excluded.role
    `;
    await tx`delete from admin_auth_sessions where "userId" = ${id}`;
    await tx`insert into admin_audit (site_id,action,target) values (${site},'member.provisioned',${id})`;
  });
  console.log("The account is assigned to the requested site. Administrator accounts require two-step verification by default.");
}

async function cleanAnalytics() {
  const retention = Number(process.env.ADMIN_ANALYTICS_RETENTION_DAYS);
  if (!Number.isInteger(retention) || retention < 1 || retention > 365) throw new Error("Set ADMIN_ANALYTICS_RETENTION_DAYS to the approved number of days.");
  const site = await activeSite(args[0]);
  const removed = await sql`delete from admin_visits where site_id = ${site} and last_seen_at < now() - ${retention} * interval '1 day'`;
  await sql`delete from admin_limits where expires_at <= now()`;
  console.log(`Removed ${removed.count} sessions and their events.`);
}

const commands = { migrate, import: importArchive, user: createUser, retention: cleanAnalytics };
try {
  if (!Object.hasOwn(commands, command)) throw new Error("Available commands: migrate, import, user, retention.");
  await commands[command]();
} catch (error) {
  const code = error && typeof error.code === "string" ? error.code : undefined;
  console.error("Admin command could not complete.", code ?? (error instanceof Error && /^(Usage:|Unknown site|Provide an initial|Available commands|Set ADMIN_)/.test(error.message) ? error.message : "Check the configuration and database privileges."));
  process.exitCode = 1;
} finally {
  await Promise.allSettled([sql.end({ timeout: 5 }), pool.end()]);
}
