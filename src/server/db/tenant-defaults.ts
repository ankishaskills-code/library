import { DEFAULT_ROLES } from "@/lib/permissions";

export const DEFAULT_MEMBERSHIP_PLANS = [
  { name: "4 Hours (Monthly)", durationDays: 30, fee: "500", dailyHours: "4", shift: "custom", sortOrder: 1, description: "Any 4 hours a day for 30 days" },
  { name: "8 Hours (Monthly)", durationDays: 30, fee: "800", dailyHours: "8", shift: "custom", sortOrder: 2, description: "Any 8 hours a day for 30 days" },
  { name: "Full Day (Monthly)", durationDays: 30, fee: "1200", dailyHours: null, shift: "full", sortOrder: 3, description: "Unlimited hours during opening time" },
  { name: "Morning Shift", durationDays: 30, fee: "600", dailyHours: null, shift: "morning", entryStart: "06:00", entryEnd: "14:00", sortOrder: 4 },
  { name: "Evening Shift", durationDays: 30, fee: "600", dailyHours: null, shift: "evening", entryStart: "14:00", entryEnd: "22:00", sortOrder: 5 },
  { name: "Weekly", durationDays: 7, fee: "300", dailyHours: null, shift: "full", sortOrder: 6 },
  { name: "15 Days", durationDays: 15, fee: "650", dailyHours: null, shift: "full", sortOrder: 7 },
  { name: "Monthly", durationDays: 30, fee: "1000", dailyHours: null, shift: "full", sortOrder: 8 },
  { name: "Quarterly", durationDays: 90, fee: "2800", dailyHours: null, shift: "full", sortOrder: 9 },
  { name: "Half Yearly", durationDays: 182, fee: "5400", dailyHours: null, shift: "full", sortOrder: 10 },
  { name: "Yearly", durationDays: 365, fee: "10000", dailyHours: null, shift: "full", sortOrder: 11 },
  { name: "Full Day AC – Fixed Seat", durationDays: 30, fee: "1500", dailyHours: null, shift: "full", seatCategory: "ac", seatMode: "fixed", sortOrder: 12 },
];

export const NOTIFICATION_EVENTS = {
  admission_confirmation: "Admission confirmation",
  payment_received: "Payment received",
  membership_expiring: "Membership expiry approaching",
  membership_expired: "Membership expired",
  fee_due_tomorrow: "Fee due tomorrow",
  fee_overdue: "Fee overdue",
  attendance_entry: "Attendance confirmation",
  announcement: "Library announcement",
  birthday: "Birthday wishes",
  otp: "Login OTP",
} as const;
export type NotificationEvent = keyof typeof NOTIFICATION_EVENTS;

const T: Record<NotificationEvent, { subject: string; body: string }> = {
  admission_confirmation: { subject: "Welcome to {{library_name}}", body: "Hi {{student_name}}, your admission at {{library_name}} is confirmed. Student ID: {{student_code}}. Plan: {{plan_name}} valid till {{expiry_date}}." },
  payment_received: { subject: "Payment received – {{txn_id}}", body: "Hi {{student_name}}, we received ₹{{amount}} via {{mode}} (Txn {{txn_id}}). Thank you! – {{library_name}}" },
  membership_expiring: { subject: "Membership expiring on {{expiry_date}}", body: "Hi {{student_name}}, your {{plan_name}} membership at {{library_name}} expires on {{expiry_date}}. Please renew to keep your seat." },
  membership_expired: { subject: "Membership expired", body: "Hi {{student_name}}, your membership at {{library_name}} expired on {{expiry_date}}. Renew at the front desk or in the student app." },
  fee_due_tomorrow: { subject: "Fee due tomorrow", body: "Hi {{student_name}}, ₹{{amount}} is due on {{due_date}} at {{library_name}}." },
  fee_overdue: { subject: "Fee overdue", body: "Hi {{student_name}}, ₹{{amount}} was due on {{due_date}} and is now overdue. Please clear it at {{library_name}}." },
  attendance_entry: { subject: "Check-in recorded", body: "{{student_name}} checked in at {{library_name}} at {{time}}." },
  announcement: { subject: "{{title}}", body: "{{body}} – {{library_name}}" },
  birthday: { subject: "Happy Birthday!", body: "Happy Birthday {{student_name}}! Wishing you success in your studies. – Team {{library_name}}" },
  otp: { subject: "Your login OTP", body: "{{otp}} is your OTP to log in to {{library_name}}. Valid for 10 minutes. Do not share it." },
};

export function defaultTemplates() {
  const out: { event: string; channel: string; subject: string | null; body: string; isEnabled: boolean }[] = [];
  for (const [event, tpl] of Object.entries(T)) {
    for (const channel of ["in_app", "email", "sms", "whatsapp"]) {
      if (event === "otp" && channel === "in_app") continue;
      out.push({
        event, channel, subject: channel === "email" || channel === "in_app" ? tpl.subject : null, body: tpl.body,
        // attendance confirmations are opt-in (noisy); everything else enabled by default
        isEnabled: event !== "attendance_entry",
      });
    }
  }
  return out;
}

export const DEFAULT_QUOTES = [
  { text: "Success is the sum of small efforts, repeated day in and day out.", author: "Robert Collier" },
  { text: "उठो, जागो और तब तक मत रुको जब तक लक्ष्य प्राप्त न हो जाए।", author: "स्वामी विवेकानंद" },
  { text: "The secret of getting ahead is getting started.", author: "Mark Twain" },
  { text: "Discipline is the bridge between goals and accomplishment.", author: "Jim Rohn" },
  { text: "कर्म करो, फल की चिंता मत करो।", author: "भगवद गीता" },
  { text: "Dream is not that which you see while sleeping, it is something that does not let you sleep.", author: "A. P. J. Abdul Kalam" },
];

export interface LibrarySettings {
  branding: { primaryColor: string; accentColor: string; tagline: string };
  contact: { phone: string; email: string; whatsapp: string; address: string; mapUrl: string };
  hours: { opening: string; closing: string; workingDays: number[]; lateAfterMinutes: number; earlyExitBeforeMinutes: number };
  attendance: {
    duplicateScanSeconds: number; requireActiveMembership: boolean; gateQrEnabled: boolean; gateQrRotateSeconds: number;
    autoCloseAtClosing: boolean; minSessionMinutes: number;
  };
  fees: { lateFeeAmount: number; lateFeeGraceDays: number; receiptPrefix: string; receiptFooter: string; showGst: boolean; gstNumber: string; upiId: string; upiPayeeName: string; paymentQrUrl: string };
  reminders: { expiryDaysBefore: number[]; feeDueReminder: boolean; overdueReminder: boolean; birthday: boolean; channels: string[] };
  idCard: { showDob: boolean; showMobile: boolean; showAddress: boolean; footerText: string };
  studentPortal: { allowOnlineRegistration: boolean; otpLogin: boolean; showCurrentAffairs: boolean; currentAffairsCategories: string[]; currentAffairsLanguage: "en" | "hi" | "both" };
  support: { allowSupportAccess: boolean };
}

export function defaultSettings(input: { name: string; mobile: string; email: string; address: string; opening: string; closing: string; workingDays: number[]; gst?: string | null }): LibrarySettings {
  return {
    branding: { primaryColor: "#4f46e5", accentColor: "#f59e0b", tagline: "A calm place to study" },
    contact: { phone: input.mobile, email: input.email, whatsapp: input.mobile, address: input.address, mapUrl: "" },
    hours: { opening: input.opening, closing: input.closing, workingDays: input.workingDays, lateAfterMinutes: 30, earlyExitBeforeMinutes: 30 },
    attendance: { duplicateScanSeconds: 120, requireActiveMembership: true, gateQrEnabled: false, gateQrRotateSeconds: 30, autoCloseAtClosing: true, minSessionMinutes: 1 },
    fees: { lateFeeAmount: 0, lateFeeGraceDays: 3, receiptPrefix: "RCPT", receiptFooter: "Fees once paid are non-refundable except security deposit.", showGst: !!input.gst, gstNumber: input.gst ?? "", upiId: "", upiPayeeName: input.name, paymentQrUrl: "" },
    reminders: { expiryDaysBefore: [3, 1], feeDueReminder: true, overdueReminder: true, birthday: true, channels: ["in_app", "email", "whatsapp", "sms"] },
    idCard: { showDob: false, showMobile: true, showAddress: false, footerText: "This card is the property of the library. If found, please return." },
    studentPortal: { allowOnlineRegistration: true, otpLogin: true, showCurrentAffairs: true, currentAffairsCategories: [], currentAffairsLanguage: "both" },
    support: { allowSupportAccess: false },
  };
}

export { DEFAULT_ROLES };
