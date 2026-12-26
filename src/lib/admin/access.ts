import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { makeAdminAuth } from "./auth-config.mjs";
import { authSettings } from "./config.mjs";
import { adminDb } from "./db";

const capabilities = {
  super_admin: ["analytics", "leads", "leadAssign", "leadExport", "catalog", "content", "publish", "seo", "integrations", "settings", "audit"],
  site_admin: ["analytics", "leads", "leadAssign", "leadExport", "catalog", "content", "publish", "seo", "integrations", "settings", "audit"],
  marketing: ["analytics", "content"],
  seo_editor: ["analytics", "catalog", "content", "seo"],
  sales: ["leads"],
  viewer: ["analytics"],
} as const;
export type Role = keyof typeof capabilities;
export type Capability = (typeof capabilities)[Role][number];
export type Membership = { id: string; slug: string; name: string; domain: string; timezone: string; role: Role };
export const roleNames: Record<Role, string> = {
  super_admin: "超级管理员", site_admin: "站点管理员", marketing: "营销运营",
  seo_editor: "SEO 编辑", sales: "销售", viewer: "观察员",
};

let instance: ReturnType<typeof makeAdminAuth> | undefined;
export function getAdminAuth() {
  const settings = authSettings();
  if (!settings) return;
  instance ??= makeAdminAuth(settings);
  return instance.auth;
}

export function can(role: Role, permission: Capability) {
  return (capabilities[role] as readonly Capability[]).includes(permission);
}

export const identifyAdmin = cache(async () => {
  const auth = getAdminAuth();
  if (!auth) return null;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const sites = await adminDb()<Membership[]>`
    select s.id, s.slug, s.name, s.domain, s.timezone, m.role
    from admin_memberships m join admin_sites s on s.id = m.site_id
    where m.user_id = ${session.user.id}
    order by s.name, s.slug
  `;
  return { user: session.user, session: session.session, sites };
});

export type AdminIdentity = NonNullable<Awaited<ReturnType<typeof identifyAdmin>>>;
export type AdminAccess = { identity: AdminIdentity; site: Membership };

export class AdminError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function enforceSite(identity: AdminIdentity, slug: string | undefined, permission?: Capability): AdminAccess {
  const site = slug ? identity.sites.find((entry) => entry.slug === slug) : identity.sites[0];
  if (!site || (permission && !can(site.role, permission))) {
    throw new AdminError(403, "PERMISSION_DENIED", "当前账号没有访问此站点或功能的权限。");
  }
  if (["super_admin", "site_admin"].includes(site.role) &&
    !(identity.session as { mfaVerified?: boolean }).mfaVerified &&
    authSettings()?.localMfaExemptUserId !== identity.user.id) {
    throw new AdminError(403, "MFA_REQUIRED", "请先完成两步验证。");
  }
  return { identity, site };
}

export async function requireAdmin(site: string | undefined, permission?: Capability) {
  const identity = await identifyAdmin();
  if (!identity) throw new AdminError(401, "AUTH_REQUIRED", "请登录后继续。");
  return enforceSite(identity, site, permission);
}
