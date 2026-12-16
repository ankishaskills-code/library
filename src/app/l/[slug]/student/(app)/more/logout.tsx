"use client";
import { LogOut } from "lucide-react";
import { api } from "@/components/ui/client";

export function StudentLogout({ slug }: { slug: string }) {
  return (
    <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-red-600" onClick={async () => {
      await api(`/api/t/${slug}/student/auth/logout`, { body: {} }).catch(() => {});
      // drop any pages the offline cache kept for this user (shared devices)
      if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
      window.location.href = `/l/${slug}/student/login`;
    }}><LogOut className="h-5 w-5" />Log out</button>
  );
}
