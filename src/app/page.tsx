import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { ScanLine, CreditCard, Armchair, Newspaper, Bell, Shield, BarChart3, Smartphone, Check } from "lucide-react";
import { controlDb, c } from "@/server/db/control";
import { getPlatformConfig } from "@/server/services/tenants";
import { LinkButton, Card } from "@/components/ui";
import { FEATURES } from "@/lib/features";
import { inr } from "@/lib/format";

export const dynamic = "force-dynamic";

const highlights = [
  { icon: ScanLine, title: "QR attendance", body: "Scan ID cards for entry & exit, automatic study-hour tracking, rotating entrance QR and tamper-proof logs." },
  { icon: CreditCard, title: "Fees & receipts", body: "Partial & advance payments, UPI/cash/online, refunds, late fees and printable receipts with unique transaction IDs." },
  { icon: Bell, title: "Automatic reminders", body: "Expiry, due & overdue reminders on WhatsApp, SMS, email and in-app — with consent and delivery logs." },
  { icon: Armchair, title: "Visual seat map", body: "Fixed & flexible seats, shifts, AC/non-AC, transfers and a guarantee against double allocation." },
  { icon: Newspaper, title: "AI current affairs", body: "Daily news from official sources, Hindi & English summaries, MCQ quizzes — reviewed before publishing." },
  { icon: Smartphone, title: "Student app (PWA)", body: "Students see attendance, dues, receipts, ID card, notices, quizzes and a Pomodoro timer on their phone." },
  { icon: BarChart3, title: "Reports", body: "Attendance, revenue, dues, occupancy, inventory and staff activity — export to PDF, Excel or CSV." },
  { icon: Shield, title: "Your data, isolated", body: "Every library runs on its own separate database. Role-based staff access and a full audit trail." },
];

export default async function Landing() {
  const cfg = await getPlatformConfig();
  const plans = await controlDb().select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.isActive, true)).orderBy(asc(c.subscriptionPlans.sortOrder));
  return (
    <div className="min-h-dvh bg-surface">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2 font-semibold"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-white">ग</span>{cfg.platformName}</div>
        <nav className="flex items-center gap-2">
          <a href="#pricing" className="hidden px-3 text-sm text-muted hover:text-ink sm:block">Pricing</a>
          <LinkButton href="/register" size="sm">Register your library</LinkButton>
        </nav>
      </header>
      <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 text-center sm:pt-20">
        <p className="mx-auto mb-4 inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-medium text-brand">Built for reading libraries & study rooms in India</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">Run your library on autopilot — attendance, fees, seats and current affairs in one place.</h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">Each library gets its own branded dashboard, its own student app and its own private database.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <LinkButton href="/register" size="lg">Start free trial</LinkButton>
          <LinkButton href="#features" size="lg" variant="outline">See features</LinkButton>
        </div>
      </section>
      <section id="features" className="bg-surface-2 py-16">
        <div className="mx-auto grid max-w-6xl gap-4 px-5 sm:grid-cols-2 lg:grid-cols-4">
          {highlights.map((h) => (
            <Card key={h.title} className="p-5">
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-brand"><h.icon className="h-5 w-5" /></span>
              <h3 className="font-semibold">{h.title}</h3><p className="mt-1.5 text-sm text-muted">{h.body}</p>
            </Card>
          ))}
        </div>
      </section>
      <section id="pricing" className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="text-center text-3xl font-bold">Simple pricing</h2>
        <p className="mt-2 text-center text-muted">Every plan starts with a free trial. No card required.</p>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {plans.map((p, i) => (
            <Card key={p.id} className={i === 1 ? "border-brand p-6 ring-2 ring-brand/20" : "p-6"}>
              <h3 className="text-lg font-semibold">{p.name}</h3><p className="mt-1 min-h-10 text-sm text-muted">{p.description}</p>
              <p className="mt-4"><span className="text-3xl font-bold">{inr(p.prices.monthly ?? 0)}</span><span className="text-muted">/month</span></p>
              <p className="text-xs text-muted">or {inr(p.prices.yearly ?? 0)}/year</p>
              <ul className="mt-5 space-y-2 text-sm">
                <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-600" />Up to {p.maxStudents} students</li>
                <li className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-600" />{p.maxStaff} staff accounts · {p.maxBranches} branch{p.maxBranches > 1 ? "es" : ""}</li>
                {p.features.slice(0, 9).map((f) => <li key={f} className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-600" />{FEATURES[f as keyof typeof FEATURES] ?? f}</li>)}
              </ul>
              <LinkButton href="/register" className="mt-6 w-full" variant={i === 1 ? "primary" : "outline"}>Start {p.trialDays}-day trial</LinkButton>
            </Card>
          ))}
        </div>
      </section>
      <footer className="border-t border-line py-8 text-center text-sm text-muted">
        © {new Date().getFullYear()} {cfg.platformName} · <Link href="/admin/login" className="hover:text-ink">Platform admin</Link>{cfg.supportEmail && <> · {cfg.supportEmail}</>}
      </footer>
    </div>
  );
}
