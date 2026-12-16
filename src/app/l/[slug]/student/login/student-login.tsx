"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Field, Input, cn } from "@/components/ui";
import { api } from "@/components/ui/client";
import { LoginForm } from "@/components/login-form";

export function StudentLogin({ slug, otpEnabled, initialError }: { slug: string; otpEnabled: boolean; initialError?: string }) {
  const [mode, setMode] = useState<"otp" | "password">(otpEnabled ? "otp" : "password");
  const [mobile, setMobile] = useState("");
  const [sent, setSent] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [choose, setChoose] = useState<{ studentCode: string; fullName: string }[] | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const verify = async (studentCode?: string) => {
    setLoading(true); setError(null);
    try {
      const r = await api<{ ok: boolean; redirect?: string; choose?: typeof choose }>(`/api/t/${slug}/student/auth/verify`, { body: { mobile, code, studentCode } });
      if (r.choose) { setChoose(r.choose); setLoading(false); return; }
      router.push(r.redirect ?? `/l/${slug}/student`); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Failed"); setLoading(false); }
  };
  return (
    <div>
      {otpEnabled && (
        <div className="mb-5 grid grid-cols-2 rounded-lg bg-surface-2 p-1 text-sm">
          {(["otp", "password"] as const).map((m) => <button key={m} onClick={() => { setMode(m); setError(null); }} className={cn("rounded-md py-1.5 font-medium", mode === m ? "bg-surface shadow-sm" : "text-muted")}>{m === "otp" ? "Login with OTP" : "Password"}</button>)}
        </div>
      )}
      {mode === "password" ? <LoginForm action={`/api/t/${slug}/student/auth/login`} redirectTo={`/l/${slug}/student`} idLabel="Mobile, email or student ID" initialError={error ?? undefined} /> : choose ? (
        <div className="space-y-2">
          <p className="text-sm">This number is linked to more than one student. Who is logging in?</p>
          {choose.map((c) => <Button key={c.studentCode} variant="outline" className="w-full justify-between" onClick={() => verify(c.studentCode)} loading={loading}>{c.fullName}<span className="text-xs text-muted">{c.studentCode}</span></Button>)}
        </div>
      ) : (
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          if (sent) return verify();
          setLoading(true); setError(null);
          try {
            const r = await api<{ message: string; devOtp?: string }>(`/api/t/${slug}/student/auth/otp`, { body: { mobile } });
            setSent(true); setInfo(r.message); setDevOtp(r.devOtp ?? null);
          } catch (err) { setError(err instanceof Error ? err.message : "Failed"); } finally { setLoading(false); }
        }}>
          <Field label="Registered mobile number"><Input value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" autoComplete="tel" required pattern="[6-9][0-9]{9}" disabled={sent} /></Field>
          {sent && <Field label="6-digit OTP"><Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required autoFocus /></Field>}
          {info && <Alert tone="blue">{info}{devOtp && <><br /><b>Development mode OTP: {devOtp}</b></>}</Alert>}
          {error && <Alert tone="red">{error}</Alert>}
          <Button type="submit" size="lg" className="w-full" loading={loading}>{sent ? "Verify & sign in" : "Send OTP"}</Button>
          {sent && <button type="button" className="w-full text-center text-sm text-muted" onClick={() => { setSent(false); setCode(""); setInfo(null); }}>Change number / resend</button>}
        </form>
      )}
    </div>
  );
}
