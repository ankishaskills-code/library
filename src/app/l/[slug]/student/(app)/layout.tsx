import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { studentPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Toaster } from "@/components/ui/client";
import { BottomNav, TopActions, PwaRegister } from "./student-chrome";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return { manifest: `/l/${slug}/student/manifest.webmanifest`, appleWebApp: { capable: true, statusBarStyle: "default" } };
}
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function StudentLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const notes = await s.db.select().from(t.notifications).where(and(eq(t.notifications.recipientType, "student"), eq(t.notifications.recipientId, s.student.id))).orderBy(desc(t.notifications.createdAt)).limit(30);
  const showNews = hasFeature(s, "current_affairs") && s.settings.studentPortal.showCurrentAffairs;
  return (
    <div className="min-h-dvh bg-surface-2 pb-24" style={{ "--brand": s.settings.branding.primaryColor } as React.CSSProperties}>
      <header className="no-print sticky top-0 z-30 border-b border-line bg-surface/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 px-4">
          <Link href={`/l/${slug}/student`} className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.tenant.logoUrl ? <img src={s.tenant.logoUrl} alt="" className="h-8 w-8 rounded-lg object-cover" /> : <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand font-bold text-white">{s.tenant.name[0]}</span>}
            <span className="truncate font-semibold">{s.tenant.name}</span>
          </Link>
          <div className="ml-auto"><TopActions slug={slug} items={notes.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() }))} /></div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-5">{children}</main>
      <BottomNav slug={slug} showNews={showNews} />
      <Toaster />
      <PwaRegister />
    </div>
  );
}
