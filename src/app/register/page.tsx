"use client";
import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { Button, Card, Field, Input, Alert, LinkButton } from "@/components/ui";
import { api, formToJson, Toaster, toast, UploadField } from "@/components/ui/client";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STATES = ["Uttar Pradesh", "Bihar", "Delhi", "Madhya Pradesh", "Rajasthan", "Haryana", "Uttarakhand", "Punjab", "Maharashtra", "Gujarat", "Jharkhand", "West Bengal", "Odisha", "Chhattisgarh", "Karnataka", "Tamil Nadu", "Telangana", "Andhra Pradesh", "Kerala", "Assam", "Himachal Pradesh", "Jammu and Kashmir", "Goa", "Other"];

export default function RegisterLibrary() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ slug: string; libraryCode: string; status: string; loginUrl: string } | null>(null);

  if (done) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <Card className="max-w-md p-8 text-center">
          <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
          <h1 className="mt-4 text-2xl font-semibold">Your library is ready!</h1>
          <p className="mt-2 text-muted">A private database has been created for your library.</p>
          <div className="mt-5 space-y-1 rounded-lg bg-surface-2 p-4 text-left text-sm">
            <p><span className="text-muted">Library ID:</span> <b>{done.libraryCode}</b></p>
            <p><span className="text-muted">Staff login:</span> <b>{typeof window !== "undefined" ? window.location.origin : ""}{done.loginUrl}</b></p>
            <p><span className="text-muted">Student app:</span> <b>{typeof window !== "undefined" ? window.location.origin : ""}/l/{done.slug}/student</b></p>
          </div>
          {done.status === "pending"
            ? <Alert tone="amber" title="Awaiting approval">You will be able to log in once the platform team approves your registration.</Alert>
            : <LinkButton href={`${done.loginUrl}?welcome=1`} className="mt-6 w-full">Go to my dashboard</LinkButton>}
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Link href="/" className="text-sm text-muted hover:text-ink">← Home</Link>
      <h1 className="mt-3 text-3xl font-bold">Register your library</h1>
      <p className="mt-1 text-muted">Takes 2 minutes. Your free trial starts immediately.</p>
      <form className="mt-8 space-y-6" onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const d = formToJson(e.currentTarget) as Record<string, unknown>;
        if (d.password !== d.confirm) { setError("Passwords do not match"); return; }
        delete d.confirm;
        setLoading(true);
        try { setDone(await api("/api/register", { body: d })); } catch (err) { const m = err instanceof Error ? err.message : "Failed"; setError(m); toast.error(m); } finally { setLoading(false); }
      }}>
        <Card className="space-y-4 p-6">
          <h2 className="font-semibold">Library details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Library name" required className="sm:col-span-2"><Input name="libraryName" required minLength={3} placeholder="e.g. Saraswati Reading Library" /></Field>
            <Field label="Preferred URL (optional)" hint="Your login will be /l/your-url" className="sm:col-span-2"><Input name="slug" pattern="[a-z0-9][a-z0-9-]{2,38}" placeholder="saraswati-library" /></Field>
            <Field label="Complete address" required className="sm:col-span-2"><Input name="address" required /></Field>
            <Field label="City" required><Input name="city" required /></Field>
            <Field label="State" required><select name="state" required className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm" defaultValue="Uttar Pradesh">{STATES.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="PIN code" required><Input name="pinCode" required pattern="\d{6}" inputMode="numeric" maxLength={6} /></Field>
            <Field label="Number of seats" required><Input name="seatCount" type="number" data-type="number" min={1} max={2000} required defaultValue={50} /></Field>
            <Field label="Opening time" required><Input name="openingTime" type="time" required defaultValue="06:00" /></Field>
            <Field label="Closing time" required><Input name="closingTime" type="time" required defaultValue="22:00" /></Field>
            <Field label="GSTIN (optional)" className="sm:col-span-2"><Input name="gstNumber" maxLength={15} /></Field>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Working days</p>
            <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => (
              <label key={d} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand-soft">
                <input type="checkbox" name="workingDays[]" value={i} data-type="number" defaultChecked className="accent-[var(--brand)]" />{d}
              </label>))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Logo"><UploadField endpoint="/api/register/upload?kind=logo" name="logoUrl" /></Field>
            <Field label="Cover image"><UploadField endpoint="/api/register/upload?kind=cover" name="coverUrl" /></Field>
          </div>
        </Card>
        <Card className="space-y-4 p-6">
          <h2 className="font-semibold">Owner account</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner name" required><Input name="ownerName" required /></Field>
            <Field label="Mobile number" required hint="Used to log in"><Input name="mobile" required pattern="[6-9]\d{9}" inputMode="numeric" maxLength={10} /></Field>
            <Field label="Email" required className="sm:col-span-2"><Input name="email" type="email" required /></Field>
            <Field label="Password" required hint="Min 8 characters with letters and numbers"><Input name="password" type="password" required minLength={8} autoComplete="new-password" /></Field>
            <Field label="Confirm password" required><Input name="confirm" type="password" required minLength={8} autoComplete="new-password" /></Field>
          </div>
        </Card>
        {error && <Alert tone="red">{error}</Alert>}
        <Button type="submit" size="lg" loading={loading} className="w-full">{loading ? "Creating your library database…" : "Create my library"}</Button>
      </form>
      <Toaster />
    </div>
  );
}
