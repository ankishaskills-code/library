import { AppShell, NavItem } from "@/components/shell";
import { adminPage } from "@/server/auth/context";

export const dynamic = "force-dynamic";
const NAV: (NavItem & { roles: string[] })[] = [
  { href: "/admin", label: "Overview", icon: "LayoutDashboard", exact: true, roles: ["super_admin", "support", "content_reviewer"] },
  { href: "/admin/libraries", label: "Libraries", icon: "Building2", section: "Tenants", roles: ["super_admin", "support"] },
  { href: "/admin/subscriptions", label: "Subscriptions", icon: "CreditCard", section: "Tenants", roles: ["super_admin"] },
  { href: "/admin/plans", label: "Plans", icon: "Layers", section: "Tenants", roles: ["super_admin"] },
  { href: "/admin/tickets", label: "Support tickets", icon: "LifeBuoy", section: "Tenants", roles: ["super_admin", "support"] },
  { href: "/admin/news", label: "News review", icon: "Newspaper", section: "Current affairs", roles: ["super_admin", "content_reviewer"] },
  { href: "/admin/quizzes", label: "Quizzes", icon: "Brain", section: "Current affairs", roles: ["super_admin", "content_reviewer"] },
  { href: "/admin/sources", label: "Sources", icon: "Rss", section: "Current affairs", roles: ["super_admin", "content_reviewer"] },
  { href: "/admin/announcements", label: "Announcements", icon: "Megaphone", section: "Platform", roles: ["super_admin"] },
  { href: "/admin/admins", label: "Admin users", icon: "Shield", section: "Platform", roles: ["super_admin"] },
  { href: "/admin/jobs", label: "Jobs & health", icon: "Server", section: "Platform", roles: ["super_admin"] },
  { href: "/admin/audit", label: "Activity logs", icon: "ScrollText", section: "Platform", roles: ["super_admin"] },
  { href: "/admin/settings", label: "Global settings", icon: "Settings", section: "Platform", roles: ["super_admin"] },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const a = await adminPage();
  return (
    <AppShell brand={{ name: "Granth Platform", subtitle: "Super Admin" }} nav={NAV.filter((n) => n.roles.includes(a.role)).map(({ roles: _r, ...n }) => n)}
      user={{ name: a.name, role: a.role.replace("_", " ") }} logoutUrl="/api/admin/auth/logout" loginUrl="/admin/login">
      {children}
    </AppShell>
  );
}
