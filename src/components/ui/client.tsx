"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Moon, Sun, X, CheckCircle2, AlertCircle } from "lucide-react";
import { Button, ButtonProps, cn } from "./index";

// ---------------------------------------------------------------- API client
export class ClientApiError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }

export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
    headers: opts.form ? undefined : { "content-type": "application/json" },
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    credentials: "same-origin",
  });
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return { error: text }; } })() : {};
  if (!res.ok) throw new ClientApiError(res.status, data.error ?? `Request failed (${res.status})`, data.code);
  return data as T;
}

// ---------------------------------------------------------------- Toasts
type Toast = { id: number; tone: "success" | "error"; message: string };
const listeners = new Set<(t: Toast) => void>();
let seq = 0;
export const toast = {
  success: (message: string) => listeners.forEach((l) => l({ id: ++seq, tone: "success", message })),
  error: (message: string) => listeners.forEach((l) => l({ id: ++seq, tone: "error", message })),
};
export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const l = (t: Toast) => { setItems((x) => [...x, t]); setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), 4500); };
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end">
      {items.map((t) => (
        <div key={t.id} role="status" className={cn("pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-4 py-3 text-sm text-white shadow-lg", t.tone === "success" ? "bg-emerald-600" : "bg-red-600")}>
          {t.tone === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Modal
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal className={cn("max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface shadow-xl sm:rounded-2xl", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-surface-2" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** Lets any form rendered inside a ModalButton close it (ApiForm does this automatically on success). */
const ModalCloseContext = createContext<() => void>(() => {});
export const useModalClose = () => useContext(ModalCloseContext);

/**
 * Button + modal. `children` may be plain JSX (works from Server Components, which cannot pass functions
 * to Client Components) or, from client code, a render function receiving `close`.
 */
export function ModalButton({ label, title, children, variant = "primary", size, wide, icon }: { label: React.ReactNode; title: string; children: React.ReactNode | ((close: () => void) => React.ReactNode); variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; wide?: boolean; icon?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>{icon}{label}</Button>
      <Modal open={open} onClose={close} title={title} wide={wide}>
        <ModalCloseContext.Provider value={close}>{open && (typeof children === "function" ? children(close) : children)}</ModalCloseContext.Provider>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- Generic JSON form
/**
 * Collects named inputs into JSON (numbers via data-type="number", checkboxes as booleans, multi-checkbox
 * groups via name="x[]") and POSTs/PATCHes it. On success: toast + router.refresh() or redirect.
 */
export function formToJson(form: HTMLFormElement) {
  const out: Record<string, unknown> = {};
  for (const el of Array.from(form.elements) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[]) {
    if (!el.name || el.disabled) continue;
    const type = (el as HTMLInputElement).type;
    if (el.name.endsWith("[]")) {
      const k = el.name.slice(0, -2);
      out[k] ??= [];
      if (type === "checkbox" ? (el as HTMLInputElement).checked : el.value) (out[k] as unknown[]).push(el.dataset.type === "number" ? Number(el.value) : el.value);
      continue;
    }
    if (type === "checkbox") { out[el.name] = (el as HTMLInputElement).checked; continue; }
    if (type === "radio") { if ((el as HTMLInputElement).checked) out[el.name] = el.value; continue; }
    if (type === "file") continue;
    let v: unknown = el.value;
    if (el.dataset.type === "number") v = el.value === "" ? null : Number(el.value);
    if (el.dataset.nullable !== undefined && el.value === "") v = null;
    if (el.name.includes(".")) {
      const [a, b] = el.name.split(".");
      out[a] = { ...(out[a] as object), [b]: v };
    } else out[el.name] = v;
  }
  return out;
}

export function ApiForm({ action, method = "POST", children, onSuccess, redirectTo, successMessage = "Saved", className, transform, extra, lines, submitLabel = "Save", submitClassName, resetOnSuccess, hideSubmit }: {
  action: string; method?: string; children: React.ReactNode; onSuccess?: (data: unknown) => void; redirectTo?: string | ((data: unknown) => string);
  successMessage?: string | null; className?: string; transform?: (d: Record<string, unknown>) => unknown;
  /** Server-Component-safe alternatives to callbacks: fixed fields merged into the body, and textarea names split into string arrays (one per line). `redirectTo` may contain ":id" (replaced with the response id). */
  extra?: Record<string, unknown>; lines?: string[]; submitLabel?: string; submitClassName?: string; resetOnSuccess?: boolean; hideSubmit?: boolean;
}) {
  const router = useRouter();
  const closeModal = useModalClose();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} className={cn("space-y-4", className)} onSubmit={async (e) => {
      e.preventDefault();
      setError(null);
      setLoading(true);
      try {
        const json: Record<string, unknown> = { ...formToJson(e.currentTarget), ...(extra ?? {}) };
        for (const k of lines ?? []) json[k] = String(json[k] ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
        const data = await api(action, { method, body: transform ? transform(json) : json });
        if (successMessage) toast.success(successMessage);
        if (resetOnSuccess) ref.current?.reset();
        onSuccess?.(data);
        closeModal();
        if (redirectTo) router.push(typeof redirectTo === "function" ? redirectTo(data) : redirectTo.replace(":id", String((data as { id?: unknown } | null)?.id ?? "")));
        else router.refresh();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed";
        setError(msg);
        toast.error(msg);
      } finally { setLoading(false); }
    }}>
      {children}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {!hideSubmit && <Button type="submit" loading={loading} className={submitClassName}>{submitLabel}</Button>}
    </form>
  );
}

/** Button that calls an API endpoint (optionally with confirmation) and refreshes. */
export function ActionButton({ url, method = "POST", body, confirm: confirmText, children, variant = "outline", size = "sm", successMessage = "Done", redirectTo, onDone, prompt: promptText, promptKey = "reason" }: {
  url: string; method?: string; body?: unknown; confirm?: string; children: React.ReactNode; variant?: ButtonProps["variant"]; size?: ButtonProps["size"];
  successMessage?: string; redirectTo?: string; onDone?: (d: unknown) => void; prompt?: string; promptKey?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  return (
    <Button variant={variant} size={size} loading={loading} onClick={async () => {
      if (confirmText && !window.confirm(confirmText)) return;
      let payload = body;
      if (promptText) {
        const v = window.prompt(promptText);
        if (v === null) return;
        payload = { ...(body as object), [promptKey]: v };
      }
      setLoading(true);
      try {
        const d = await api(url, { method, body: payload ?? {} });
        toast.success(successMessage);
        onDone?.(d);
        if (redirectTo) router.push(redirectTo); else router.refresh();
      } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } finally { setLoading(false); }
    }}>{children}</Button>
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  return (
    <button aria-label="Toggle dark mode" className={cn("rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-ink", className)} onClick={() => {
      const next = !dark;
      document.documentElement.classList.toggle("dark", next);
      localStorage.setItem("theme", next ? "dark" : "light");
      setDark(next);
    }}>{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
  );
}

/** Upload a file to an endpoint and put the resulting URL into a hidden input (name). */
export function UploadField({ endpoint, name, defaultValue, defaultDisplayUrl, accept = "image/*", label = "Upload", preview = true, onUploaded }: { endpoint: string; name: string; defaultValue?: string | null; defaultDisplayUrl?: string | null; accept?: string; label?: string; preview?: boolean; onUploaded?: (r: { url: string; fileName?: string }) => void }) {
  const [url, setUrl] = useState(defaultValue ?? "");
  const [displayUrl, setDisplayUrl] = useState(defaultDisplayUrl ?? defaultValue ?? "");
  const [loading, setLoading] = useState(false);
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {preview && displayUrl && accept.startsWith("image") && <img src={displayUrl} alt="" className="h-14 w-14 rounded-lg border border-line object-cover" />}
      <input type="hidden" name={name} value={url} data-nullable="" readOnly />
      <label className="inline-flex h-9 cursor-pointer items-center rounded-lg border border-line px-3 text-sm hover:bg-surface-2">
        {loading ? "Uploading…" : url ? "Replace" : label}
        <input type="file" accept={accept} className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const fd = new FormData();
          fd.append("file", f);
          setLoading(true);
          try {
            const r = await api<{ url: string; displayUrl?: string; fileName?: string }>(endpoint, { form: fd });
            setUrl(r.url);
            onUploaded?.(r);
            setDisplayUrl(r.displayUrl ?? r.url);
            toast.success("Uploaded");
          } catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed"); } finally { setLoading(false); }
        }} />
      </label>
      {url && <button type="button" className="text-xs text-muted hover:text-red-600" onClick={() => { setUrl(""); setDisplayUrl(""); }}>Remove</button>}
    </div>
  );
}

export function PrintButton({ label = "Print" }: { label?: string }) {
  return <Button variant="outline" onClick={() => window.print()} className="print:hidden">{label}</Button>;
}
