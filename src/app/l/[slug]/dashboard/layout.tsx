import { and, desc, eq, gt } from "drizzle-orm";
import { AppShell, NavItem } from "@/components/shell";
import { staffPage, hasFeature, type StaffContext } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import type { Permission } from "@/lib/permissions";
import type { Feature } from "@/lib/features";
import { Alert } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
type Item = NavItem & { perm?: Permission[]; feature?: Feature; ownerOnly?: boolean };

function libraryNav(s: StaffContext): NavItem[] {
  const b = `/l/${s.tenant.slug}/dashboard`;
  const items: Item[] = [
    { href: b, label: "Dashboard", icon: "LayoutDashboard", exact: true, perm: ["dashboard.view"] },
    { href: `${b}/attendance/scan`, label: "Scan QR", icon: "ScanLine", section: "Daily", perm: ["attendance.scan"] },
    { href: `${b}/attendance`, label: "Attendance", icon: "CalendarCheck", section: "Daily", perm: ["attendance.view", "attendance.scan"], exact: true },
    { href: `${b}/students`, label: "Students", icon: "Users", section: "Daily", perm: ["students.view", "students.basic"] },
    { href: `${b}/fees`, label: "Fees & payments", icon: "CreditCard", section: "Daily", perm: ["fees.view", "fees.collect"] },
    { href: `${b}/seats`, label: "Seats", icon: "Armchair", section: "Daily", perm: ["seats.view", "seats.manage"], feature: "seats" },
    { href: `${b}/plans`, label: "Membership plans", icon: "Layers", section: "Manage", perm: ["plans.manage", "memberships.manage"] },
    { href: `${b}/books`, label: "Books & resources", icon: "BookOpen", section: "Manage", perm: ["books.view", "books.manage", "books.issue"], feature: "books" },
    { href: `${b}/r/notices`, label: "Notice board", icon: "Megaphone", section: "Manage", perm: ["notices.manage"] },
    { href: `${b}/notifications`, label: "Notifications", icon: "Bell", section: "Manage", perm: ["notifications.manage"] },
    { href: `${b}/engagement`, label: "Student engagement", icon: "MessageSquare", section: "Manage", perm: ["engagement.manage"] },
    { href: `${b}/operations`, label: "Operations", icon: "Wallet", section: "Manage", perm: ["operations.manage"] },
    { href: `${b}/current-affairs`, label: "Current affairs", icon: "Newspaper", section: "Manage", feature: "current_affairs" },
    { href: `${b}/reports`, label: "Reports", icon: "BarChart3", section: "Insights", perm: ["reports.view", "reports.finance", "attendance.view"] },
    { href: `${b}/audit`, label: "Audit log", icon: "ScrollText", section: "Insights", perm: ["audit.view"] },
    { href: `${b}/staff`, label: "Staff & roles", icon: "UserCog", section: "Admin", perm: ["staff.manage"] },
    { href: `${b}/settings`, label: "Settings", icon: "Settings", section: "Admin", perm: ["settings.manage"] },
    { href: `${b}/billing`, label: "Subscription & support", icon: "LifeBuoy", section: "Admin", perm: ["settings.manage"] },
  ];
  return items.filter((i) => (!i.perm || i.perm.some((p) => s.permissions.has(p))) && (!i.feature || hasFeature(s, i.feature))).map(({ perm: _p, feature: _f, ownerOnly: _o, ...n }) => n);
}

export default async function LibraryLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug);
  const announcements = await controlDb().select().from(c.platformAnnouncements).where(eq(c.platformAnnouncements.isActive, true)).orderBy(desc(c.platformAnnouncements.createdAt)).limit(2);
  const subWarn = s.sub.status === "expired" || s.sub.status === "none" ? "expired" : s.sub.endsAt && s.sub.endsAt.getTime() - Date.now() < 7 * 86400e3 ? "soon" : null;
  const pendingGrants = s.staff.isOwner ? await controlDb().select({ id: c.supportAccessGrants.id }).from(c.supportAccessGrants).where(and(eq(c.supportAccessGrants.tenantId, s.tenant.id), eq(c.supportAccessGrants.status, "requested"), gt(c.supportAccessGrants.createdAt, new Date(Date.now() - 7 * 86400e3)))) : [];
  const banner = (
    <div className="no-print space-y-2 px-4 pt-4 sm:px-6 empty:hidden">
      {s.supportGrantId && <Alert tone="violet" title="Platform support session">You are viewing this library through an owner-approved support grant. Destructive and financial actions are disabled. All actions are audited.</Alert>}
      {subWarn === "expired" && <Alert tone="red" title="Subscription expired">Your data is safe and viewable, but changes are disabled. <a className="underline" href={`/l/${slug}/dashboard/billing`}>Renew now</a>.</Alert>}
      {subWarn === "soon" && <Alert tone="amber" title={`${s.sub.status === "trial" ? "Free trial" : "Subscription"} ends ${fmtDate(s.sub.endsAt)}`}>Renew to avoid interruption. <a className="underline" href={`/l/${slug}/dashboard/billing`}>View plans</a></Alert>}
      {pendingGrants.length > 0 && <Alert tone="amber" title="Support access requested">Platform support has requested temporary access. <a className="underline" href={`/l/${slug}/dashboard/billing`}>Review request</a></Alert>}
      {announcements.map((a) => <Alert key={a.id} tone={a.level === "critical" ? "red" : a.level === "warning" ? "amber" : "blue"} title={a.title}>{a.body}</Alert>)}
    </div>
  );
  return (
    <AppShell brand={{ name: s.tenant.name, logo: s.tenant.logoUrl, color: s.settings.branding.primaryColor, subtitle: s.sub.planName ? `${s.sub.planName} plan` : s.tenant.libraryCode }}
      nav={libraryNav(s)} user={{ name: s.staff.name, role: s.staff.isOwner ? "Owner" : s.role.name }}
      searchUrl={s.permissions.has("students.basic") || s.permissions.has("students.view") ? `/api/t/${slug}/search` : undefined}
      notificationsUrl={`/api/t/${slug}/notifications`} logoutUrl={`/api/t/${slug}/auth/logout`} loginUrl={`/l/${slug}/login`} profileHref={`/l/${slug}/dashboard/account`} banner={banner}>
      {children}
    </AppShell>
  );
}
