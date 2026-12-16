import Link from "next/link";
import { ChevronRight, IdCard, User, Megaphone, BookOpen, Timer, MessageSquare, ListChecks, Phone, MapPin } from "lucide-react";
import { studentPage, hasFeature } from "@/server/auth/context";
import { privUrl } from "@/server/storage";
import { Avatar, Card } from "@/components/ui";
import { StudentLogout } from "./logout";

export const dynamic = "force-dynamic";

export default async function More({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const b = `/l/${slug}/student`;
  const items = [
    { href: `${b}/profile`, icon: User, label: "Profile & notification settings" },
    { href: `${b}/id-card`, icon: IdCard, label: "Digital ID card" },
    { href: `${b}/notices`, icon: Megaphone, label: "Notices, exams & holidays" },
    { href: `${b}/library`, icon: BookOpen, label: "Books, newspapers & study material" },
    ...(hasFeature(s, "current_affairs") ? [{ href: `${b}/quiz`, icon: ListChecks, label: "Quizzes" }] : []),
    { href: `${b}/timer`, icon: Timer, label: "Focus timer (Pomodoro)" },
    { href: `${b}/feedback`, icon: MessageSquare, label: "Feedback & complaints" },
  ];
  const c = s.settings.contact;
  return (
    <div className="space-y-4">
      <Card className="flex items-center gap-3 p-4"><Avatar src={privUrl(slug, s.student.photoUrl)} name={s.student.fullName} size={52} /><div><p className="font-semibold">{s.student.fullName}</p><p className="text-sm text-muted">{s.student.studentCode} · {s.student.mobile}</p></div></Card>
      <Card className="divide-y divide-line">
        {items.map((i) => <Link key={i.href} href={i.href} className="flex items-center gap-3 px-4 py-3"><i.icon className="h-5 w-5 text-brand" /><span className="flex-1">{i.label}</span><ChevronRight className="h-4 w-4 text-muted" /></Link>)}
      </Card>
      <Card className="divide-y divide-line text-sm">
        {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-3 px-4 py-3"><Phone className="h-4 w-4 text-muted" />Call library · {c.phone}</a>}
        {c.whatsapp && <a href={`https://wa.me/91${c.whatsapp.replace(/\D/g, "").slice(-10)}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-4 py-3"><MessageSquare className="h-4 w-4 text-muted" />WhatsApp the library</a>}
        {c.mapUrl && <a href={c.mapUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-4 py-3"><MapPin className="h-4 w-4 text-muted" />Directions</a>}
      </Card>
      <Card><StudentLogout slug={slug} /></Card>
      <p className="text-center text-xs text-muted">Tip: use your browser&apos;s “Add to Home screen” to install this app.</p>
    </div>
  );
}
