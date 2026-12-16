import "server-only";
import { TenantDb, t } from "../db/tenant";
import { defaultSettings, LibrarySettings } from "../db/tenant-defaults";

const DEFAULTS = defaultSettings({ name: "", mobile: "", email: "", address: "", opening: "06:00", closing: "22:00", workingDays: [0, 1, 2, 3, 4, 5, 6] });

/** Loads all settings, deep-merging over defaults so newly-added keys always exist. */
export async function getSettings(db: TenantDb): Promise<LibrarySettings> {
  const rows = await db.select().from(t.settings);
  const out = structuredClone(DEFAULTS) as unknown as Record<string, Record<string, unknown>>;
  for (const r of rows) {
    if (r.key in out && typeof r.value === "object" && r.value) out[r.key] = { ...out[r.key], ...(r.value as Record<string, unknown>) };
  }
  return out as unknown as LibrarySettings;
}

export async function updateSettingsSection<K extends keyof LibrarySettings>(db: TenantDb, key: K, value: Partial<LibrarySettings[K]>) {
  const current = await getSettings(db);
  const merged = { ...current[key], ...value };
  await db.insert(t.settings).values({ key, value: merged }).onConflictDoUpdate({ target: t.settings.key, set: { value: merged, updatedAt: new Date() } });
  return merged;
}
