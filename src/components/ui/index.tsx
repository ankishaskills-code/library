import Link from "next/link";
import clsx from "clsx";
import { forwardRef } from "react";
import type { LucideIcon } from "lucide-react";

export const cn = clsx;

// ---------------------------------------------------------------- Button
type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "outline";
const btnBase = "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";
const btnVariants: Record<BtnVariant, string> = {
  primary: "bg-brand text-brand-fg hover:brightness-110 shadow-sm",
  secondary: "bg-brand-soft text-brand hover:bg-brand/15",
  outline: "border border-line bg-surface hover:bg-surface-2 text-ink",
  ghost: "hover:bg-surface-2 text-ink",
  danger: "bg-red-600 text-white hover:bg-red-700",
};
const btnSizes = { sm: "h-8 px-3 text-sm", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-base", icon: "h-9 w-9" };
export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: keyof typeof btnSizes; loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...p }, ref) {
  return (
    <button ref={ref} className={cn(btnBase, btnVariants[variant], btnSizes[size], className)} disabled={disabled || loading} {...p}>
      {loading && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
});
export function LinkButton({ href, variant = "primary", size = "md", className, children, ...p }: { href: string; variant?: BtnVariant; size?: keyof typeof btnSizes; className?: string; children: React.ReactNode; target?: string; prefetch?: boolean }) {
  return <Link href={href} className={cn(btnBase, btnVariants[variant], btnSizes[size], className)} {...p}>{children}</Link>;
}

// ---------------------------------------------------------------- Form controls
const control = "w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:opacity-60";
export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(control, "h-10", p.type === "checkbox" && "h-4 w-4 accent-[var(--brand)]", className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(control, "min-h-24 py-2", className)} {...p} />;
});
export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return <select ref={ref} className={cn(control, "h-10 pr-8", className)} {...p}>{children}</select>;
});
export function Field({ label, hint, error, children, className, required }: { label?: string; hint?: string; error?: string; children: React.ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      {label && <span className="text-sm font-medium text-ink">{label}{required && <span className="text-red-500"> *</span>}</span>}
      {children}
      {hint && !error && <span className="block text-xs text-muted">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}
export function Checkbox({ label, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 rounded accent-[var(--brand)]" {...p} />
      <span>{label}</span>
    </label>
  );
}

// ---------------------------------------------------------------- Layout primitives
export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)]", className)} {...p}>{children}</div>;
}
export function CardHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 border-b border-line px-5 py-4", className)}>
      <div className="min-w-0"><h3 className="font-semibold text-ink">{title}</h3>{description && <p className="mt-0.5 text-sm text-muted">{description}</p>}</div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}
export function CardBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("p-5", className)}>{children}</div>;
}

export function PageHeader({ title, description, actions, back }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; back?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && <Link href={back} className="mb-1 inline-block text-sm text-muted hover:text-ink">← Back</Link>}
        <h1 className="truncate text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const tones = {
  gray: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  red: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300",
  amber: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  blue: "bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  brand: "bg-brand-soft text-brand",
  violet: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
};
export type Tone = keyof typeof tones;
export function Badge({ tone = "gray", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}
const STATUS_TONES: Record<string, Tone> = {
  active: "green", paid: "green", success: "green", closed: "gray", approved: "green", sent: "green", resolved: "green", ready: "green", done: "green", available: "green", entry: "green", published: "green",
  pending: "amber", partial: "amber", trial: "blue", open: "blue", upcoming: "blue", in_progress: "blue", reserved: "amber", draft: "amber", queued: "amber",
  expired: "red", unpaid: "red", failed: "red", suspended: "red", rejected: "red", overdue: "red", occupied: "brand", left: "gray", inactive: "gray", cancelled: "gray",
  refunded: "violet", partially_refunded: "violet", waived: "gray", skipped: "gray", auto_closed: "amber", corrected: "violet", maintenance: "amber", disabled: "gray", exit: "blue", duplicate: "amber",
};
export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  return <Badge tone={STATUS_TONES[status] ?? "gray"}>{status.replace(/_/g, " ")}</Badge>;
}

export function Stat({ label, value, sub, icon: Icon, tone = "brand", href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: LucideIcon; tone?: Tone; href?: string }) {
  const body = (
    <Card className={cn("p-4 transition", href && "hover:border-brand/40")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
          <p className="mt-1.5 truncate text-2xl font-semibold text-ink tabular-nums">{value}</p>
          {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
        </div>
        {Icon && <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", tones[tone])}><Icon className="h-5 w-5" /></span>}
      </div>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function EmptyState({ icon: Icon, title, description, action }: { icon?: LucideIcon; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {Icon && <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-brand"><Icon className="h-7 w-7" /></span>}
      <p className="font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <svg className={cn("animate-spin", className ?? "h-5 w-5")} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity=".25" strokeWidth="4" /><path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /></svg>;
}

// ---------------------------------------------------------------- Table
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("overflow-x-auto", className)}><table className="w-full min-w-[640px] text-left text-sm">{children}</table></div>;
}
export function THead({ children }: { children: React.ReactNode }) {
  return <thead className="border-b border-line bg-surface-2/60 text-xs uppercase tracking-wide text-muted">{children}</thead>;
}
export const Th = ({ children, className }: { children?: React.ReactNode; className?: string }) => <th className={cn("px-4 py-2.5 font-medium", className)}>{children}</th>;
export const Td = ({ children, className, colSpan }: { children?: React.ReactNode; className?: string; colSpan?: number }) => <td colSpan={colSpan} className={cn("px-4 py-3 align-middle", className)}>{children}</td>;
export const Tr = ({ children, className }: { children: React.ReactNode; className?: string }) => <tr className={cn("border-b border-line last:border-0 hover:bg-surface-2/50", className)}>{children}</tr>;

export function Avatar({ src, name, size = 40, className }: { src?: string | null; name: string; size?: number; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
  return src
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={src} alt={name} width={size} height={size} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />
    : <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-brand-soft font-semibold text-brand", className)} style={{ width: size, height: size, fontSize: size / 2.8 }}>{initials}</span>;
}

export function Alert({ tone = "blue", title, children }: { tone?: Tone; title?: string; children?: React.ReactNode }) {
  return (
    <div className={cn("rounded-lg px-4 py-3 text-sm", tones[tone])}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cn(title && "mt-0.5", "opacity-90")}>{children}</div>}
    </div>
  );
}

export function Tabs({ tabs, active }: { tabs: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", t.key === active ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink")}>{t.label}</Link>
      ))}
    </div>
  );
}
