"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Alert } from "./ui";
import { api } from "./ui/client";

export function LoginForm({ action, redirectTo, idLabel = "Mobile or email", idType = "text", initialError }: { action: string; redirectTo: string; idLabel?: string; idType?: string; initialError?: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const router = useRouter();
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setLoading(true); setError(null);
      try {
        const r = await api<{ redirect?: string }>(action, { body: { identifier: f.get("identifier"), password: f.get("password") } });
        router.push(r.redirect ?? redirectTo);
        router.refresh();
      } catch (err) { setError(err instanceof Error ? err.message : "Login failed"); setLoading(false); }
    }}>
      <Field label={idLabel}><Input name="identifier" type={idType} required autoComplete="username" autoFocus /></Field>
      <Field label="Password"><Input name="password" type="password" required autoComplete="current-password" /></Field>
      {error && <Alert tone="red">{error}</Alert>}
      <Button type="submit" className="w-full" size="lg" loading={loading}>Sign in</Button>
    </form>
  );
}
