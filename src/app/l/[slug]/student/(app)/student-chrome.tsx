"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Home, ScanLine, Newspaper, Wallet, Menu, Bell } from "lucide-react";
import { cn } from "@/components/ui";
import { api, ThemeToggle } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export function BottomNav({ slug, showNews }: { slug: string; showNews: boolean }) {
  const path = usePathname();
  const b = `/l/${slug}/student`;
  const items = [
    { href: b, label: "Home", icon: Home, exact: true },
    { href: `${b}/attendance`, label: "Attendance", icon: ScanLine },
    ...(showNews ? [{ href: `${b}/news`, label: "Current affairs", icon: Newspaper }] : []),
    { href: `${b}/fees`, label: "Fees", icon: Wallet },
    { href: `${b}/more`, label: "More", icon: Menu },
  ];
  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex max-w-2xl">
        {items.map((i) => {
          const active = i.exact ? path === i.href : path.startsWith(i.href);
          return (
            <Link key={i.href} href={i.href} className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", active ? "text-brand" : "text-muted")}>
              <i.icon className="h-5 w-5" />{i.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

type N = { id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string };
export function StudentBell({ slug, items }: { slug: string; items: N[] }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(items);
  const unread = list.filter((n) => !n.readAt).length;
  useEffect(() => setList(items), [items]);
  return (
    <div className="relative">
      <button aria-label="Notifications" className="relative rounded-lg p-2 text-muted hover:bg-surface-2" onClick={async () => {
        setOpen(!open);
        if (!open && unread) { await api(`/api/t/${slug}/student/notifications/read`, { body: {} }).catch(() => {}); setList((l) => l.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() }))); }
      }}>
        <Bell className="h-5 w-5" />{unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] text-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 max-h-[70vh] w-80 overflow-y-auto rounded-xl border border-line bg-surface shadow-xl">
          {list.length === 0 ? <p className="p-5 text-center text-sm text-muted">No notifications</p> : list.map((n) => (
            <Link key={n.id} href={n.link ?? "#"} onClick={() => setOpen(false)} className="block border-b border-line px-4 py-3 text-sm last:border-0 hover:bg-surface-2">
              <p className="font-medium">{n.title}</p><p className="text-muted">{n.body}</p><p className="mt-1 text-[11px] text-muted">{fmtDateTime(n.createdAt)}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopActions({ slug, items }: { slug: string; items: N[] }) {
  return <div className="flex items-center gap-1"><ThemeToggle /><StudentBell slug={slug} items={items} /></div>;
}

/** Registers the service worker (offline shell + installable PWA). */
export function PwaRegister() {
  useEffect(() => { if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  return null;
}
