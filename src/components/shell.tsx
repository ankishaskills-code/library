"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ICONS, IconName } from "./icons";
import { Bell, LogOut, Menu, Search, X, KeyRound } from "lucide-react";
import { Avatar, cn } from "./ui";
import { api, ThemeToggle, Toaster, toast } from "./ui/client";

export interface NavItem { href: string; label: string; icon: IconName; section?: string; exact?: boolean }

function Icon({ name, className }: { name: IconName; className?: string }) {
  const C = ICONS[name];
  return C ? <C className={className} /> : null;
}

export function AppShell({ brand, nav, user, children, searchUrl, notificationsUrl, logoutUrl, loginUrl, profileHref, banner }: {
  brand: { name: string; logo?: string | null; color?: string; subtitle?: string };
  nav: NavItem[]; user: { name: string; role: string }; children: React.ReactNode;
  searchUrl?: string; notificationsUrl?: string; logoutUrl: string; loginUrl: string; profileHref?: string; banner?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  const sections = [...new Set(nav.map((n) => n.section ?? ""))];
  const isActive = (n: NavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(n.href + "/"));
  const sidebar = (
    <nav className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-3 border-b border-line px-4">
        {brand.logo ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={brand.logo} alt="" className="h-9 w-9 rounded-lg object-cover" />
          : <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand font-bold text-brand-fg">{brand.name[0]}</span>}
        <div className="min-w-0"><p className="truncate text-sm font-semibold">{brand.name}</p>{brand.subtitle && <p className="truncate text-xs text-muted">{brand.subtitle}</p>}</div>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {sections.map((s) => (
          <div key={s}>
            {s && <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted/80">{s}</p>}
            <div className="space-y-0.5">
              {nav.filter((n) => (n.section ?? "") === s).map((n) => (
                <Link key={n.href} href={n.href} className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors", isActive(n) ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                  <Icon name={n.icon} className="h-[18px] w-[18px] shrink-0" />{n.label}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </nav>
  );
  return (
    <div className="min-h-dvh" style={brand.color ? ({ "--brand": brand.color } as React.CSSProperties) : undefined}>
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-line bg-surface lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-surface shadow-xl">
            <button className="absolute right-3 top-4 rounded p-1 text-muted" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="lg:pl-64 print:pl-0">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-lg p-2 text-muted hover:bg-surface-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          {searchUrl ? <GlobalSearch url={searchUrl} /> : <div className="flex-1" />}
          <ThemeToggle />
          {notificationsUrl && <NotificationBell url={notificationsUrl} />}
          <ProfileMenu user={user} logoutUrl={logoutUrl} loginUrl={loginUrl} profileHref={profileHref} />
        </header>
        <div className="no-print">{banner}</div>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
      <Toaster />
    </div>
  );
}

function GlobalSearch({ url }: { url: string }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; fullName: string; studentCode: string; mobile: string; status: string; photoUrl: string | null }[]>([]);
  const [focus, setFocus] = useState(false);
  const router = useRouter();
  const base = url.replace(/\/api\/t\/([^/]+)\/search$/, "/l/$1/dashboard/students");
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const h = setTimeout(() => api<{ students: typeof results }>(`${url}?q=${encodeURIComponent(q)}`).then((r) => setResults(r.students)).catch(() => {}), 200);
    return () => clearTimeout(h);
  }, [q, url]);
  return (
    <div className="relative flex-1 max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) router.push(`${base}?q=${encodeURIComponent(q)}`); }}
        placeholder="Search students by name, mobile or ID…" className="h-10 w-full rounded-lg border border-line bg-surface-2 pl-9 pr-3 text-sm focus:border-brand focus:outline-none" />
      {focus && results.length > 0 && (
        <div className="absolute inset-x-0 top-12 z-50 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          {results.map((s) => (
            <Link key={s.id} href={`${base}/${s.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-surface-2">
              <Avatar src={s.photoUrl} name={s.fullName} size={32} />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{s.fullName}</p><p className="text-xs text-muted">{s.studentCode} · {s.mobile}</p></div>
              <span className="text-xs text-muted">{s.status}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function NotificationBell({ url }: { url: string }) {
  const [items, setItems] = useState<{ id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { api<typeof items>(url).then(setItems).catch(() => {}); }, [url]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const unread = items.filter((i) => !i.readAt).length;
  return (
    <div className="relative" ref={ref}>
      <button aria-label="Notifications" className="relative rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink" onClick={() => {
        setOpen(!open);
        if (!open && unread) api(`${url}/read`, { method: "POST", body: {} }).then(() => setItems((x) => x.map((i) => ({ ...i, readAt: i.readAt ?? new Date().toISOString() })))).catch(() => {});
      }}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-80 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          <p className="border-b border-line px-4 py-2.5 text-sm font-semibold">Notifications</p>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted">You&apos;re all caught up</p>}
            {items.map((n) => (
              <Link key={n.id} href={n.link ?? "#"} className="block border-b border-line px-4 py-3 last:border-0 hover:bg-surface-2">
                <p className="text-sm font-medium">{n.title}</p><p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>
                <p className="mt-1 text-[11px] text-muted/80">{new Date(n.createdAt).toLocaleString("en-IN")}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileMenu({ user, logoutUrl, loginUrl, profileHref }: { user: { name: string; role: string }; logoutUrl: string; loginUrl: string; profileHref?: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <div className="relative">
      <button className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-surface-2" onClick={() => setOpen(!open)} onBlur={() => setTimeout(() => setOpen(false), 150)}>
        <Avatar name={user.name} size={32} />
        <span className="hidden text-left sm:block"><span className="block text-sm font-medium leading-tight">{user.name}</span><span className="block text-xs text-muted">{user.role}</span></span>
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-52 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg">
          {profileHref && <Link href={profileHref} className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-surface-2"><KeyRound className="h-4 w-4" />Change password</Link>}
          <button className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-red-600 hover:bg-surface-2" onMouseDown={async () => {
            try { await api(logoutUrl, { method: "POST", body: {} }); } catch { toast.error("Logout failed"); }
            router.push(loginUrl);
            router.refresh();
          }}><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}
