"use client";
import { useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { api, toast } from "@/components/ui/client";

export function SaveButton({ slug, id, saved: s0 }: { slug: string; id: string; saved: boolean }) {
  const [saved, setSaved] = useState(s0);
  return (
    <button aria-label={saved ? "Remove from saved" : "Save"} className="text-brand" onClick={async () => {
      try { const r = await api<{ saved: boolean }>(`/api/t/${slug}/student/articles/${id}/save`, { body: {} }); setSaved(r.saved); toast.success(r.saved ? "Saved" : "Removed"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    }}>{saved ? <BookmarkCheck className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />}</button>
  );
}
