import assert from "node:assert/strict";
import test from "node:test";
import { requiresAdminMfa } from "../src/lib/admin/config.mjs";

const user = { id: "test-id", twoFactorEnabled: false };
const site = { role: "site_admin", slug: "119pumps", domain: "www.119pumps.com" };

test("production sign-in policy", async (t) => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = {
    NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production",
    ADMIN_DATABASE_URL: "postgres://localhost/test", ADMIN_AUTH_SECRET: "x".repeat(32),
    ADMIN_AUTH_ORIGIN: "https://" + site.domain,
  };

  await t.test("defaults to MFA and ignores a local development setting", () => {
    assert.equal(requiresAdminMfa(user, site), true);
    process.env.ADMIN_LOCAL_MFA_EXEMPT_USER_ID = user.id;
    assert.equal(requiresAdminMfa(user, site), true);
  });

  process.env.ADMIN_PASSWORD_ONLY_USER_ID = user.id;
  await t.test("only the configured account and membership can use a password alone", () => {
    assert.equal(requiresAdminMfa(user, site), false);
    assert.equal(requiresAdminMfa({ ...user, id: "different-id" }, site), true);
    assert.equal(requiresAdminMfa({ ...user, twoFactorEnabled: true }, site), true);
    assert.equal(requiresAdminMfa(user, { ...site, slug: "another" }), true);
    assert.equal(requiresAdminMfa(user, { ...site, domain: "other.example" }), true);
    assert.equal(requiresAdminMfa(user, { ...site, role: "super_admin" }), true);
    assert.equal(requiresAdminMfa(user, { ...site, role: "sales" }), false);
  });

  await t.test("production settings never carry over to preview or a standalone process", () => {
    process.env.VERCEL_ENV = "preview";
    assert.equal(requiresAdminMfa(user, site), true);
    delete process.env.VERCEL;
    process.env.VERCEL_ENV = "production";
    assert.equal(requiresAdminMfa(user, site), true);
  });

  await t.test("development sign-in stays restricted to a local server and database", () => {
    delete process.env.ADMIN_PASSWORD_ONLY_USER_ID;
    process.env.NODE_ENV = "development";
    process.env.ADMIN_AUTH_ORIGIN = "http://127.0.0.1:3000";
    assert.equal(requiresAdminMfa(user, site), false);
    process.env.ADMIN_DATABASE_URL = "postgres://other.example/test";
    assert.equal(requiresAdminMfa(user, site), true);
  });
});
