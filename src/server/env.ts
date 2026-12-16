import "server-only";
import { z } from "zod";

/**
 * Centralised, validated server configuration. Secrets are read ONLY here and never
 * imported into client components (the "server-only" import enforces that at build time).
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_URL: z.string().default("http://localhost:3000"),
  CONTROL_DATABASE_URL: z.string().min(1),
  /** Superuser/CREATEDB+CREATEROLE connection used ONLY for provisioning tenant databases. */
  PROVISION_DATABASE_URL: z.string().min(1),
  /** Host/port tenant apps connect to (defaults to the provisioning host). */
  TENANT_DB_HOST: z.string().optional(),
  TENANT_DB_PORT: z.coerce.number().optional(),
  TENANT_DB_PREFIX: z.string().default("granth_t_"),
  TENANT_POOL_MAX: z.coerce.number().default(5),
  TENANT_POOL_CACHE: z.coerce.number().default(200),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 chars"),
  MASTER_ENCRYPTION_KEY: z.string().min(32, "MASTER_ENCRYPTION_KEY must be at least 32 chars"),
  STORAGE_DIR: z.string().default("./storage"),
  BACKUP_DIR: z.string().default("./backups"),
  ENABLE_DEMO_SEED: z.string().optional(),
  // ---- optional integrations (adapters fall back to clearly-labelled "disabled" behaviour) ----
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMS_PROVIDER: z.enum(["none", "console", "msg91", "twilio"]).default("console"),
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_SENDER_ID: z.string().optional(),
  MSG91_OTP_TEMPLATE_ID: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM: z.string().optional(),
  WHATSAPP_PROVIDER: z.enum(["none", "console", "meta_cloud"]).default("console"),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  AI_PROVIDER: z.enum(["none", "openai_compatible", "gemini"]).default("none"),
  AI_BASE_URL: z.string().optional(), // e.g. https://api.groq.com/openai/v1 or http://localhost:11434/v1
  AI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.0-flash"),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  cached = parsed.data;
  return cached;
}

export const isProd = () => env().NODE_ENV === "production";
