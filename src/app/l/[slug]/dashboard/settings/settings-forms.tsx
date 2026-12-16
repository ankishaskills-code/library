"use client";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { ApiForm, UploadField } from "@/components/ui/client";
import type { LibrarySettings } from "@/server/db/tenant-defaults";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const url = (slug: string, sec: string) => `/api/t/${slug}/settings/${sec}`;

export type Profile = { name: string; address: string; city: string; state: string; pinCode: string; mobile: string; email: string; logoUrl: string | null; coverUrl: string | null; gstNumber: string | null; openingTime: string; closingTime: string };

export function ProfileForm({ slug, p }: { slug: string; p: Profile }) {
  return (
    <ApiForm action={`/api/t/${slug}/profile`} method="PATCH" successMessage="Library profile saved">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Logo"><UploadField endpoint={`/api/t/${slug}/upload/logo`} name="logoUrl" defaultValue={p.logoUrl} /></Field>
        <Field label="Cover image (login page)"><UploadField endpoint={`/api/t/${slug}/upload/cover`} name="coverUrl" defaultValue={p.coverUrl} /></Field>
        <Field label="Library name" required className="sm:col-span-2"><Input name="name" required defaultValue={p.name} /></Field>
        <Field label="Address" required className="sm:col-span-2"><Input name="address" required defaultValue={p.address} /></Field>
        <Field label="City" required><Input name="city" required defaultValue={p.city} /></Field>
        <Field label="State" required><Input name="state" required defaultValue={p.state} /></Field>
        <Field label="PIN code" required><Input name="pinCode" required pattern="\d{6}" defaultValue={p.pinCode} /></Field>
        <Field label="GST number"><Input name="gstNumber" defaultValue={p.gstNumber ?? ""} data-nullable="" /></Field>
        <Field label="Mobile" required><Input name="mobile" required pattern="[6-9][0-9]{9}" defaultValue={p.mobile} /></Field>
        <Field label="Email" required><Input name="email" type="email" required defaultValue={p.email} /></Field>
        <Field label="Opens at"><Input name="openingTime" type="time" defaultValue={p.openingTime} /></Field>
        <Field label="Closes at"><Input name="closingTime" type="time" defaultValue={p.closingTime} /></Field>
      </div>
    </ApiForm>
  );
}

export function BrandingForm({ slug, v, allowed }: { slug: string; v: LibrarySettings["branding"]; allowed: boolean }) {
  return (
    <ApiForm action={url(slug, "branding")} method="PATCH">
      {!allowed && <p className="text-sm text-amber-700">Custom branding is not included in your plan.</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Primary colour"><Input name="primaryColor" type="color" defaultValue={v.primaryColor} className="h-10 p-1" /></Field>
        <Field label="Accent colour"><Input name="accentColor" type="color" defaultValue={v.accentColor} className="h-10 p-1" /></Field>
        <Field label="Tagline"><Input name="tagline" maxLength={120} defaultValue={v.tagline} /></Field>
      </div>
    </ApiForm>
  );
}

export function ContactForm({ slug, v }: { slug: string; v: LibrarySettings["contact"] }) {
  return (
    <ApiForm action={url(slug, "contact")} method="PATCH">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone shown to students"><Input name="phone" defaultValue={v.phone} /></Field>
        <Field label="WhatsApp"><Input name="whatsapp" defaultValue={v.whatsapp} /></Field>
        <Field label="Email"><Input name="email" defaultValue={v.email} /></Field>
        <Field label="Google Maps link"><Input name="mapUrl" defaultValue={v.mapUrl} /></Field>
        <Field label="Address" className="sm:col-span-2"><Input name="address" defaultValue={v.address} /></Field>
      </div>
    </ApiForm>
  );
}

export function HoursForm({ slug, v }: { slug: string; v: LibrarySettings["hours"] }) {
  return (
    <ApiForm action={url(slug, "hours")} method="PATCH" transform={(j) => ({ ...j, workingDays: j.workingDays ?? [] })}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Opens at"><Input name="opening" type="time" defaultValue={v.opening} /></Field>
        <Field label="Closes at"><Input name="closing" type="time" defaultValue={v.closing} /></Field>
        <Field label="Late after (minutes past opening / plan start)"><Input name="lateAfterMinutes" type="number" data-type="number" min={0} defaultValue={v.lateAfterMinutes} /></Field>
        <Field label="Early exit if leaving more than (minutes) before plan end"><Input name="earlyExitBeforeMinutes" type="number" data-type="number" min={0} defaultValue={v.earlyExitBeforeMinutes} /></Field>
        <Field label="Working days" className="sm:col-span-2"><div className="flex flex-wrap gap-4">{DAYS.map((d, i) => <Checkbox key={d} name="workingDays[]" value={String(i)} data-type="number" defaultChecked={v.workingDays.includes(i)} label={d} />)}</div></Field>
      </div>
    </ApiForm>
  );
}

export function AttendanceForm({ slug, v, gateAllowed }: { slug: string; v: LibrarySettings["attendance"]; gateAllowed: boolean }) {
  return (
    <ApiForm action={url(slug, "attendance")} method="PATCH">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ignore repeat scans within (seconds)" hint="Prevents accidental double entry/exit"><Input name="duplicateScanSeconds" type="number" data-type="number" min={10} max={3600} defaultValue={v.duplicateScanSeconds} /></Field>
        <Field label="Minimum session (minutes)"><Input name="minSessionMinutes" type="number" data-type="number" min={0} defaultValue={v.minSessionMinutes} /></Field>
        <Checkbox name="requireActiveMembership" defaultChecked={v.requireActiveMembership} label="Deny entry without an active membership" />
        <Checkbox name="autoCloseAtClosing" defaultChecked={v.autoCloseAtClosing} label="Auto check-out everyone at closing time" />
        <Checkbox name="gateQrEnabled" defaultChecked={v.gateQrEnabled} disabled={!gateAllowed} label={`Entrance QR self check-in${gateAllowed ? "" : " (not in plan)"}`} />
        <Field label="Entrance QR changes every (seconds)"><Input name="gateQrRotateSeconds" type="number" data-type="number" min={10} max={600} defaultValue={v.gateQrRotateSeconds} /></Field>
      </div>
    </ApiForm>
  );
}

export function FeesForm({ slug, v }: { slug: string; v: LibrarySettings["fees"] }) {
  return (
    <ApiForm action={url(slug, "fees")} method="PATCH">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="UPI ID" hint="Shown to students with a UPI QR for manual payment. Staff still confirm receipt."><Input name="upiId" placeholder="library@okaxis" defaultValue={v.upiId} /></Field>
        <Field label="UPI payee name"><Input name="upiPayeeName" defaultValue={v.upiPayeeName} /></Field>
        <Field label="Payment QR image (optional)" className="sm:col-span-2"><UploadField endpoint={`/api/t/${slug}/upload/payment_qr`} name="paymentQrUrl" defaultValue={v.paymentQrUrl || null} /></Field>
        <Field label="Late fee (₹)" hint="0 = disabled"><Input name="lateFeeAmount" type="number" data-type="number" min={0} defaultValue={v.lateFeeAmount} /></Field>
        <Field label="Grace days before late fee"><Input name="lateFeeGraceDays" type="number" data-type="number" min={0} defaultValue={v.lateFeeGraceDays} /></Field>
        <Field label="Receipt prefix"><Input name="receiptPrefix" maxLength={10} defaultValue={v.receiptPrefix} /></Field>
        <Field label="GSTIN on receipt"><Input name="gstNumber" maxLength={15} defaultValue={v.gstNumber} /></Field>
        <Field label="Receipt footer" className="sm:col-span-2"><Textarea name="receiptFooter" rows={2} maxLength={300} defaultValue={v.receiptFooter} /></Field>
        <Checkbox name="showGst" defaultChecked={v.showGst} label="Show GSTIN on receipts" />
      </div>
    </ApiForm>
  );
}

export function RemindersForm({ slug, v }: { slug: string; v: LibrarySettings["reminders"] }) {
  return (
    <ApiForm action={url(slug, "reminders")} method="PATCH" transform={(j) => ({ ...j, expiryDaysBefore: String(j.expiryDaysBefore ?? "").split(",").map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x >= 0).slice(0, 5), channels: j.channels ?? [] })}>
      <Field label="Expiry reminders (days before, comma separated)"><Input name="expiryDaysBefore" defaultValue={v.expiryDaysBefore.join(", ")} /></Field>
      <div className="flex flex-wrap gap-4">
        <Checkbox name="feeDueReminder" defaultChecked={v.feeDueReminder} label="Fee due tomorrow" />
        <Checkbox name="overdueReminder" defaultChecked={v.overdueReminder} label="Overdue fee (every 3 days)" />
        <Checkbox name="birthday" defaultChecked={v.birthday} label="Birthday wishes" />
      </div>
      <Field label="Channels for automatic reminders"><div className="flex flex-wrap gap-4">{["in_app", "email", "sms", "whatsapp"].map((c) => <Checkbox key={c} name="channels[]" value={c} defaultChecked={v.channels.includes(c as never)} label={c.replace("_", "-")} />)}</div></Field>
    </ApiForm>
  );
}

export function IdCardForm({ slug, v }: { slug: string; v: LibrarySettings["idCard"] }) {
  return (
    <ApiForm action={url(slug, "idCard")} method="PATCH">
      <div className="flex flex-wrap gap-4"><Checkbox name="showMobile" defaultChecked={v.showMobile} label="Show mobile" /><Checkbox name="showDob" defaultChecked={v.showDob} label="Show date of birth" /><Checkbox name="showAddress" defaultChecked={v.showAddress} label="Show address" /></div>
      <Field label="Footer text"><Input name="footerText" maxLength={200} defaultValue={v.footerText} /></Field>
    </ApiForm>
  );
}

export function PortalForm({ slug, v, categories }: { slug: string; v: LibrarySettings["studentPortal"]; categories: [string, string][] }) {
  return (
    <ApiForm action={url(slug, "studentPortal")} method="PATCH" transform={(j) => ({ ...j, currentAffairsCategories: j.currentAffairsCategories ?? [] })}>
      <div className="flex flex-wrap gap-4">
        <Checkbox name="allowOnlineRegistration" defaultChecked={v.allowOnlineRegistration} label="Allow online registration (needs staff approval)" />
        <Checkbox name="otpLogin" defaultChecked={v.otpLogin} label="Allow OTP login" />
        <Checkbox name="showCurrentAffairs" defaultChecked={v.showCurrentAffairs} label="Show current affairs" />
      </div>
      <Field label="Current affairs language"><Select name="currentAffairsLanguage" defaultValue={v.currentAffairsLanguage}><option value="both">Hindi + English</option><option value="en">English</option><option value="hi">Hindi</option></Select></Field>
      <Field label="Categories to show" hint="None selected = all categories"><div className="grid gap-2 sm:grid-cols-3">{categories.map(([k, l]) => <Checkbox key={k} name="currentAffairsCategories[]" value={k} defaultChecked={v.currentAffairsCategories.includes(k)} label={l} />)}</div></Field>
    </ApiForm>
  );
}

export function SupportForm({ slug, v }: { slug: string; v: LibrarySettings["support"] }) {
  return (
    <ApiForm action={url(slug, "support")} method="PATCH">
      <Checkbox name="allowSupportAccess" defaultChecked={v.allowSupportAccess} label="Allow platform support to REQUEST temporary access (you still approve each request)" />
      <p className="text-xs text-muted">Support sessions are time-limited, read-mostly, shown as a banner and fully recorded in your activity log.</p>
    </ApiForm>
  );
}

export function GatewayForm({ slug, v, allowed, webhookUrl }: { slug: string; v: { enabled: boolean; keyId: string; hasSecret: boolean; hasWebhookSecret: boolean } | null; allowed: boolean; webhookUrl: string }) {
  return (
    <ApiForm action={`/api/t/${slug}/settings/gateway`} successMessage="Gateway saved" transform={(j) => { if (!j.keySecret) delete j.keySecret; if (!j.webhookSecret) delete j.webhookSecret; return j; }}>
      {!allowed && <p className="text-sm text-amber-700">Online payments are not included in your plan.</p>}
      <p className="text-sm text-muted">Use your own Razorpay account — money goes directly to you. Payments are marked successful only after the signature is verified and the payment is confirmed with Razorpay&apos;s API.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Razorpay Key ID"><Input name="keyId" defaultValue={v?.keyId ?? ""} placeholder="rzp_live_…" /></Field>
        <Field label="Key secret" hint={v?.hasSecret ? "Saved (encrypted). Leave blank to keep." : undefined}><Input name="keySecret" type="password" autoComplete="off" /></Field>
        <Field label="Webhook secret" hint={v?.hasWebhookSecret ? "Saved. Leave blank to keep." : "Optional but recommended"}><Input name="webhookSecret" type="password" autoComplete="off" /></Field>
        <Field label="Webhook URL (add in Razorpay dashboard)"><Input readOnly value={webhookUrl} onFocus={(e) => e.target.select()} /></Field>
      </div>
      <Checkbox name="enabled" defaultChecked={v?.enabled} disabled={!allowed} label="Enable online payments in the student app" />
    </ApiForm>
  );
}
