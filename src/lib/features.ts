/** Subscription feature flags. Plans (configured by Super Admin) list which features they include. */
export const FEATURES = {
  qr_attendance: "QR code attendance",
  gate_qr: "Rotating entrance QR (self check-in)",
  reminders: "Automated fee & expiry reminders",
  seats: "Seat management",
  books: "Books, newspapers & magazines",
  current_affairs: "Current affairs & quizzes",
  ai: "AI summaries & MCQs",
  staff_roles: "Staff accounts & custom roles",
  multi_branch: "Multiple branches",
  advanced_reports: "Advanced analytics & exports",
  online_payments: "Online payment gateway",
  whatsapp: "WhatsApp notifications",
  sms: "SMS notifications",
  custom_branding: "Custom branding",
  student_portal: "Student portal / PWA",
} as const;
export type Feature = keyof typeof FEATURES;
export const ALL_FEATURES = Object.keys(FEATURES) as Feature[];

export const BILLING_CYCLES = { monthly: 30, quarterly: 90, half_yearly: 182, yearly: 365 } as const;
export type BillingCycle = keyof typeof BILLING_CYCLES;
