# External integrations

Every external service sits behind an adapter and is **off or in console mode until configured**. Nothing
pretends to work.

- **Configured:** the Super Admin → Settings page and each library's Notifications page show the live status of every channel.
- **Not configured:** the feature is visibly disabled, or the message is logged as `skipped` with the reason.

## Summary: what needs a paid account or keys

| Integration | Needed for | Cost model | Env / where | Without it |
|---|---|---|---|---|
| **SMTP email** (Amazon SES, Zoho Mail, Brevo, Postmark…) | email reminders, receipts, notices | free tier, then per email | `SMTP_*` | email channel skipped; in-app still works |
| **SMS: MSG91** (India) or **Twilio** | OTP login, SMS reminders | per SMS + **DLT registration** (India) | `SMS_PROVIDER`, `MSG91_*` / `TWILIO_*` | OTP printed to server log (dev); password login still works |
| **WhatsApp Business Cloud API** (Meta) | WhatsApp reminders | per conversation (Meta pricing) + verified business | `WHATSAPP_*` | WhatsApp channel skipped |
| **Razorpay** (each library's own account) | online fee payment | ~2% per transaction, set by Razorpay | Library → Settings → Gateway | students pay via UPI QR or cash; staff record it |
| **AI provider**: Groq, OpenAI, OpenRouter, Together, Gemini, or self-hosted Ollama (free) | Hindi/English summaries, MCQs | per token (Ollama: your hardware) | `AI_*` / `GEMINI_*` | headlines and links only; no AI text |
| **Object storage** (B2/S3/R2/Wasabi) | off-site backups | per GB | rclone config (BACKUP.md) | backups only on the VPS disk |
| **Sentry** (optional) | error monitoring | free tier | `SENTRY_DSN` | errors in server logs only |

The free and self-hosted pieces are the in-app notification center, the UPI QR/deep link (no gateway, manual
confirmation), RSS news, PDF/Excel/CSV exports, QR attendance, backups and the PWA.

## Email (SMTP)

```ini
SMTP_HOST=email-smtp.ap-south-1.amazonaws.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM="Granth <no-reply@yourdomain.in>"
```

Set SPF, DKIM and DMARC on your sending domain, or messages will land in spam.

## SMS (India)

Commercial SMS in India requires **TRAI DLT** registration:
- the principal entity, a 6-character sender ID (header), and each message **template**;
- registration through Jio/Airtel/Vi/BSNL DLT portals, usually done with the SMS provider's help.

**MSG91:**
1. Register the templates on DLT, then create matching *Flows* in MSG91.
2. Set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_SENDER_ID` and `MSG91_OTP_TEMPLATE_ID` (the OTP flow; the "otp" notification template's Provider template ID overrides it).
3. For reminders, put the MSG91 template/flow ID into each notification template's
   **Provider template ID** (Library → Notifications → Templates).

   Messages without a template ID are **not** sent over MSG91; DLT would reject them.

**Twilio:** `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`. DLT still applies for
Indian numbers.

**Development:** `SMS_PROVIDER=console` logs messages instead of sending them.

## WhatsApp (Meta WhatsApp Business Cloud API)

1. Create a Meta Business account and an app with the WhatsApp product, verify the business, and add a phone number.
2. Create a **permanent system-user token**: `WHATSAPP_TOKEN`. Copy the phone number ID: `WHATSAPP_PHONE_NUMBER_ID`.
   Set `WHATSAPP_PROVIDER=meta_cloud`.
3. Business-initiated messages (reminders) **must use pre-approved templates**. Create them in WhatsApp
   Manager, then set the template's **Provider template ID** to `<template_name>:<language>`
   (e.g. `fee_reminder:en`).

   The template's `{{1}}, {{2}}…` parameters are filled in the order of the variables used in the Granth template.

Only students who gave **messaging consent** in the portal receive SMS or WhatsApp.

## Razorpay (online fee payments)

The money goes to the **library's own** Razorpay account, so each library configures its own keys:

1. The library owner creates or activates a Razorpay account (KYC). In the dashboard, go to **Settings → API Keys** and
   generate a Key ID and Key Secret.
2. In the library panel: **Settings → Gateway**. Enable it and paste the Key ID and Key Secret. The secret is
   encrypted and never shown again.
3. **Webhook (recommended):** in the Razorpay dashboard, go to **Webhooks** and add
   `https://<your-domain>/api/webhooks/razorpay/<library-slug>`. Choose the events `payment.captured` and
   `payment.failed`, and set a webhook secret. Paste the same secret into Settings → Gateway.

   The webhook confirms payments even if the student closes the browser before the redirect.

Requires the `online_payments` feature in the library's subscription plan.

**Test mode:** use Razorpay test keys (`rzp_test_…`) and the test cards and UPI IDs from the Razorpay docs.

The platform-level `RAZORPAY_*` variables are reserved for collecting SaaS subscription fees online. Today
the Super Admin records subscription payments manually.

## AI (current-affairs summaries & MCQs)

| Provider | Settings |
|---|---|
| Groq (fast, cheap) | `AI_PROVIDER=openai_compatible`, `AI_BASE_URL=https://api.groq.com/openai/v1`, `AI_API_KEY=…`, `AI_MODEL=llama-3.3-70b-versatile` |
| OpenAI / OpenRouter / Together | `AI_PROVIDER=openai_compatible` with their base URL, key and model |
| Google Gemini | `AI_PROVIDER=gemini`, `GEMINI_API_KEY=…`, `GEMINI_MODEL=gemini-2.0-flash` |
| Ollama (self-hosted, free) | `AI_PROVIDER=openai_compatible`, `AI_BASE_URL=http://localhost:11434/v1`, `AI_API_KEY=ollama`, `AI_MODEL=llama3.1` |
| Off | `AI_PROVIDER=none` |

- **Rules:** AI output is always `pending_review`; nothing is published without an editor.
  The prompt restricts the model to the article text.
- **Changing provider:** edit the environment only; no code changes.

## News sources

Admin → **News sources** lists the RSS feeds.
- **Defaults:** PIB (Press Information Bureau) English and Hindi are active by default (Government of India press releases).
- **Other feeds:** further feeds (e.g. newspaper RSS) are seeded **inactive**. Enable a feed only after confirming its terms
  permit your use (many publishers allow RSS headlines and links for personal or non-commercial use only;
  commercial redistribution may need a licence).
- **What is stored:** headline, short description, link and source. Students always see the source and a link to the original.
