import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { LoginForm } from "@/components/login-form";
import { loadAdminFromCookie } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export default async function AdminLogin() {
  if (await loadAdminFromCookie()) redirect("/admin");
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2 p-4">
      <Card className="w-full max-w-sm p-7">
        <div className="mb-6 text-center">
          <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-xl font-bold text-white">ग</span>
          <h1 className="text-xl font-semibold">Platform Administration</h1>
          <p className="text-sm text-muted">Authorised personnel only. All actions are logged.</p>
        </div>
        <LoginForm action="/api/admin/auth/login" redirectTo="/admin" idLabel="Email" idType="email" />
      </Card>
    </div>
  );
}
